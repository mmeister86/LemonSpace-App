/**
 * Onboarding note:
 * Agent run preparation: collects connected context, resolves agent definition/model/tier and reserves credits before a run is scheduled.
 * Split out of agents.ts; keep Convex-registered functions in agents.ts so API paths stay stable.
 */

import type { ActionCtx } from "./_generated/server";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { getNodeDataRecord } from "./ai_node_data";
import { assertNodeBelongsToCanvasOrThrow } from "./authz_helpers";
import {
  decrementConcurrencyIfNeeded,
  releasePublicReservationBestEffort,
  startPublicJobCreditFlow,
} from "./job_credit_flow";
import type { PromptContextNode } from "../lib/agent-prompting";
import {
  getAgentModel,
  isAgentModelAvailableForTier,
  type AgentModel,
} from "../lib/agent-models";
import { getAgentDefinition } from "../lib/agent-definitions";
import { normalizePublicTier } from "../lib/tier-credits";
import type { InstagramConnectedContextResult } from "./agent_instagram_harness";
import { internalApi } from "./agent_internal_api";
import { trimText } from "./agent_run_data";

export function collectIncomingContextNodes(
  graph: { nodes: Doc<"nodes">[]; edges: Doc<"edges">[] },
  agentNodeId: Id<"nodes">,
): PromptContextNode[] {
  const nodeById = new Map(graph.nodes.map((node) => [node._id, node] as const));
  const incomingEdges = graph.edges.filter((edge) => edge.targetNodeId === agentNodeId);

  const nodes: PromptContextNode[] = [];
  for (const edge of incomingEdges) {
    const source = nodeById.get(edge.sourceNodeId);
    if (!source) {
      continue;
    }

    nodes.push({
      nodeId: source._id,
      type: source.type,
      status: source.status,
      data: source.data,
    });
  }

  return nodes;
}

const INSTAGRAM_CONTEXT_FIELD_WHITELIST: Record<string, readonly string[]> = {
  image: ["url", "storageId", "mimeType", "width", "height", "prompt"],
  asset: ["url", "storageId", "mimeType", "width", "height", "title"],
  text: ["content"],
  "ai-text-output": ["instruction", "inputText", "outputText", "modelId"],
  note: ["content", "color"],
  render: ["url", "storageId", "format", "width", "height"],
  "ai-image": ["url", "storageId", "prompt", "model", "modelTier", "width", "height"],
  "agent-output": ["title", "channel", "artifactType", "previewText", "body"],
};

function summarizeValueForInstagramContext(value: unknown): unknown {
  if (typeof value === "string") {
    return value.trim().replace(/\s+/g, " ").slice(0, 500);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  return undefined;
}

export async function collectInstagramConnectedContext(
  ctx: { storage: { getUrl: (storageId: Id<"_storage">) => Promise<string | null> } },
  graph: { nodes: Doc<"nodes">[]; edges: Doc<"edges">[] },
  agentNodeId: Id<"nodes">,
): Promise<InstagramConnectedContextResult> {
  const nodeById = new Map(graph.nodes.map((node) => [node._id, node] as const));
  const incomingEdges = graph.edges.filter((edge) => edge.targetNodeId === agentNodeId);
  const nodes: InstagramConnectedContextResult["nodes"] = [];

  for (const edge of incomingEdges) {
    const source = nodeById.get(edge.sourceNodeId);
    if (!source) {
      continue;
    }
    const data = getNodeDataRecord(source.data);
    const fields: Record<string, unknown> = {};
    for (const key of INSTAGRAM_CONTEXT_FIELD_WHITELIST[source.type] ?? []) {
      const value = summarizeValueForInstagramContext(data[key]);
      if (value !== undefined && value !== "") {
        fields[key] = value;
      }
    }

    const storageId = trimText(data.storageId);
    if (!trimText(fields.url) && storageId) {
      const url = await ctx.storage.getUrl(storageId as Id<"_storage">);
      if (url) {
        fields.url = url;
      }
    }
    if (storageId) {
      fields.storageId = storageId;
    }

    nodes.push({
      nodeId: source._id,
      type: source.type,
      fields,
    });
  }

  return { nodes };
}

export function getAgentNodeFromGraph(
  graph: { nodes: Doc<"nodes">[] },
  nodeId: Id<"nodes">,
): Doc<"nodes"> {
  const agentNode = graph.nodes.find((node) => node._id === nodeId);
  if (!agentNode) {
    throw new Error("Agent node not found");
  }
  if (agentNode.type !== "agent") {
    throw new Error("Node must be an agent node");
  }
  return agentNode;
}

export function getSelectedModelOrThrow(modelId: string): AgentModel {
  const selectedModel = getAgentModel(modelId);
  if (!selectedModel) {
    throw new Error(`Unknown agent model: ${modelId}`);
  }
  return selectedModel;
}

export type PreparedAgentRun = {
  canvas: Doc<"canvases">;
  node: Doc<"nodes">;
  definition: ReturnType<typeof getAgentDefinitionOrThrow>;
  selectedModel: AgentModel;
  reservationId?: Id<"creditTransactions">;
  shouldDecrementConcurrency: boolean;
};

export function getAgentDefinitionOrThrow(templateId: unknown) {
  const resolvedId = trimText(templateId) || "instagram-post-agent";
  const definition = getAgentDefinition(resolvedId);
  if (!definition) {
    throw new Error(`Unknown agent definition: ${resolvedId}`);
  }
  return definition;
}

export function assertAgentModelTier(model: AgentModel, tier: string | undefined): void {
  const normalizedTier = normalizePublicTier(tier);
  if (!isAgentModelAvailableForTier(normalizedTier, model.id)) {
    throw new Error(`Model ${model.id} requires ${model.minTier} tier`);
  }
}

export async function prepareAgentRunOrThrow(
  ctx: ActionCtx,
  args: {
    canvasId: Id<"canvases">;
    nodeId: Id<"nodes">;
    modelId: string;
  },
): Promise<PreparedAgentRun> {
  const canvas = await ctx.runQuery(api.canvases.get, {
    canvasId: args.canvasId,
  });
  if (!canvas) {
    throw new Error("Canvas not found");
  }

  const node = await ctx.runQuery(api.nodes.get, {
    nodeId: args.nodeId,
    includeStorageUrl: false,
  });
  if (!node) {
    throw new Error("Node not found");
  }
  assertNodeBelongsToCanvasOrThrow(node, args.canvasId);
  if (node.type !== "agent") {
    throw new Error("Node must be an agent node");
  }

  const nodeData = getNodeDataRecord(node.data);
  const definition = getAgentDefinitionOrThrow(nodeData.templateId);
  const selectedModel = getSelectedModelOrThrow(args.modelId);
  const subscription = await ctx.runQuery(api.credits.getSubscription, {});
  assertAgentModelTier(selectedModel, subscription?.tier);

  const {
    reservationId,
    shouldDecrementConcurrency,
  } = await startPublicJobCreditFlow(ctx, {
    estimatedCost: selectedModel.creditCost,
    description: `Agent-Lauf - ${selectedModel.label}`,
    nodeId: args.nodeId,
    canvasId: args.canvasId,
    model: selectedModel.id,
    provider: "openrouter",
  });

  try {
    await ctx.runMutation(internalApi.agents.setAgentAnalyzing, {
      nodeId: args.nodeId,
      modelId: selectedModel.id,
      reservationId: reservationId ?? undefined,
      shouldDecrementConcurrency,
    });
  } catch (error) {
    await releasePublicReservationBestEffort(ctx, reservationId, "agents");
    await decrementConcurrencyIfNeeded(ctx, shouldDecrementConcurrency, canvas.ownerId);
    throw error;
  }

  return {
    canvas,
    node,
    definition,
    selectedModel,
    reservationId: reservationId ?? undefined,
    shouldDecrementConcurrency,
  };
}
