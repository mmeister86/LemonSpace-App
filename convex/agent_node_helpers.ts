/**
 * Onboarding note:
 * Helpers for nodes and edges that agent harness mutations create (agent node lookup, provenance edges, mockup visual readiness).
 * Split out of agents.ts; keep Convex-registered functions in agents.ts so API paths stay stable.
 */

import type { Doc, Id } from "./_generated/dataModel";
import { getNodeDataRecord } from "./ai_node_data";
import { assertNodeBelongsToCanvasOrThrow } from "./authz_helpers";
import { trimText, normalizeStringList } from "./agent_run_data";

export function stringFromRecord(record: Record<string, unknown>, key: string): string {
  return trimText(record[key]);
}

export function stringListFromRecord(record: Record<string, unknown>, key: string): string[] {
  return normalizeStringList(record[key]);
}

export function numberFromRecord(record: Record<string, unknown>, key: string, fallback: number): number {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function isMockupVisualSourceReady(node: { type?: string; data?: unknown } | null): boolean {
  if (!node?.type || !["image", "asset", "render", "ai-image"].includes(node.type)) {
    return false;
  }
  if (node.type === "render") {
    return true;
  }

  const data = getNodeDataRecord(node.data);
  return Boolean(
    stringFromRecord(data, "url") ||
      stringFromRecord(data, "imageUrl") ||
      stringFromRecord(data, "previewUrl") ||
      stringFromRecord(data, "lastUploadUrl") ||
      stringFromRecord(data, "storageId") ||
      stringFromRecord(data, "previewStorageId") ||
      stringFromRecord(data, "lastUploadStorageId"),
  );
}

export async function getAgentNodeForCanvasOrThrow(
  ctx: { db: { get: (id: Id<"nodes">) => Promise<Doc<"nodes"> | null> } },
  nodeId: Id<"nodes">,
  canvasId: Id<"canvases">,
): Promise<Doc<"nodes">> {
  const node = await ctx.db.get(nodeId);
  if (!node) {
    throw new Error("Node not found");
  }
  if (node.type !== "agent") {
    throw new Error("Node must be an agent node");
  }
  assertNodeBelongsToCanvasOrThrow(node, canvasId);
  return node;
}

export function buildAgentCreatedNodeEdge<
  TCanvasId extends string,
  TAgentNodeId extends string,
  TTargetNodeId extends string,
>(args: {
  canvasId: TCanvasId;
  agentNodeId: TAgentNodeId;
  targetNodeId: TTargetNodeId;
  targetHandle?: string;
  kind?: "data" | "provenance";
}) {
  return {
    canvasId: args.canvasId,
    sourceNodeId: args.agentNodeId,
    targetNodeId: args.targetNodeId,
    sourceHandle: undefined,
    targetHandle: args.targetHandle,
    ...(args.kind ? { kind: args.kind } : {}),
  };
}
