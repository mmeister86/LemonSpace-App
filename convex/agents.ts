/**
 * Onboarding note:
 * Convex entry points for agent runs: public run/resume/stream actions, the tool-harness runtime (active,
 * Instagram Post Agent), the legacy analyze/execute runtime, and the internal mutations they schedule.
 * Pure helpers live in agent_run_data.ts, agent_run_preparation.ts, agent_node_helpers.ts,
 * agent_schemas.ts, agent_internal_api.ts and agent_instagram_harness_messages.ts. Keep every
 * Convex-registered function here so api.agents.* / internal.agents.* paths stay stable.
 */

import { v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
} from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  generateStructuredObjectViaOpenRouter,
  generateToolChatCompletionViaOpenRouter,
} from "./openrouter";
import { getNodeDataRecord } from "./ai_node_data";
import {
  buildNodeDonePatch,
  buildNodeErrorPatch,
  buildNodeExecutingPatch,
  mergeNodeData,
} from "./node_status_helpers";
import { assertNodeBelongsToCanvasOrThrow } from "./authz_helpers";
import {
  commitInternalReservationIfNeeded,
  decrementConcurrencyIfNeeded,
  releaseInternalReservationBestEffort,
  releasePublicReservationBestEffort,
} from "./job_credit_flow";
import { errorMessage, formatTerminalStatusMessage } from "./ai_errors";
import {
  areClarificationAnswersComplete,
  buildPreflightClarificationQuestions,
  normalizeAgentBriefConstraints,
  normalizeAgentExecutionPlan,
  normalizeAgentLocale,
  normalizeAgentStructuredOutput,
  type AgentClarificationAnswerMap,
  type AgentClarificationQuestion,
  type AgentStructuredOutputDraft,
} from "../lib/agent-run-contract";
import {
  buildAnalyzeMessages,
  buildExecuteMessages,
  summarizeIncomingContext,
} from "../lib/agent-prompting";
import { DEFAULT_AGENT_MODEL_ID } from "../lib/agent-models";
import { runAgentHarnessLoop } from "../lib/agent-harness";
import {
  appendAiRunEvent,
  normalizeToolCallTraces,
  upsertToolCallTrace,
} from "../lib/ai-run-history";
import {
  createInstagramHarnessToolState,
  executeInstagramHarnessTool,
  INSTAGRAM_AGENT_TOOLS,
  resolveInstagramPostPackageArgs,
} from "./agent_instagram_harness";
import { ANALYZE_SCHEMA, buildExecuteSchema } from "./agent_schemas";
import { internalApi } from "./agent_internal_api";
import {
  trimText,
  normalizeRunEventsFromData,
  logAgentFailure,
  normalizeAnswerMap,
  normalizeClarificationQuestions,
  resolveExecutionPlanSummary,
  resolveFinalExecutionSummary,
  getAnalyzeExecutionStepRequiredFields,
  buildSkeletonOutputData,
  buildCompletedOutputData,
  normalizeExecutionSteps,
  completeSuccessfulAgentRun,
} from "./agent_run_data";
import {
  collectIncomingContextNodes,
  collectInstagramConnectedContext,
  getAgentNodeFromGraph,
  getSelectedModelOrThrow,
  getAgentDefinitionOrThrow,
  assertAgentModelTier,
  prepareAgentRunOrThrow,
} from "./agent_run_preparation";
import {
  stringFromRecord,
  stringListFromRecord,
  numberFromRecord,
  isMockupVisualSourceReady,
  getAgentNodeForCanvasOrThrow,
  buildAgentCreatedNodeEdge,
} from "./agent_node_helpers";
import { createInstagramPostPackageNodes } from "./agent_instagram_package";
import {
  type InstagramHarnessFinal,
  parseInstagramHarnessFinal,
  buildInstagramHarnessMessages,
} from "./agent_instagram_harness_messages";

export const setAgentAnalyzing = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    modelId: v.string(),
    reservationId: v.optional(v.id("creditTransactions")),
    shouldDecrementConcurrency: v.boolean(),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    if (node.type !== "agent") {
      throw new Error("Node must be an agent node");
    }

    const prev = getNodeDataRecord(node.data);

    await ctx.db.patch(args.nodeId, {
      ...buildNodeExecutingPatch({
        statusMessage: "Step 1/2 - analyzing inputs",
      }),
      status: "analyzing",
      statusMessage: "Step 1/2 - analyzing inputs",
      data: mergeNodeData(prev, {
        modelId: args.modelId,
        reservationId: args.reservationId,
        shouldDecrementConcurrency: args.shouldDecrementConcurrency,
        analysisSummary: undefined,
        executionPlanSummary: undefined,
        executionSummary: undefined,
        executionSteps: [],
      }),
    });
  },
});

export const setAgentClarifying = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    clarificationQuestions: v.array(
      v.object({
        id: v.string(),
        prompt: v.string(),
        required: v.boolean(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }

    const prev = getNodeDataRecord(node.data);
    const answers = normalizeAnswerMap(prev.clarificationAnswers);

    await ctx.db.patch(args.nodeId, {
      status: "clarifying",
      statusMessage: "Clarification required before execution",
      data: mergeNodeData(prev, {
        clarificationQuestions: args.clarificationQuestions,
        clarificationAnswers: answers,
      }),
    });
  },
});

export const setAgentExecuting = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    statusMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    const prev = getNodeDataRecord(node.data);

    await ctx.db.patch(args.nodeId, {
      ...buildNodeExecutingPatch({
        retryCount: undefined,
        statusMessage: args.statusMessage ?? "Step 2/2 - generating outputs",
      }),
      retryCount: undefined,
      data: mergeNodeData(prev, {
        clarificationQuestions: [],
      }),
    });
  },
});

export const appendAgentRunToolTrace = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    outputNodeId: v.optional(v.id("nodes")),
    trace: v.any(),
  },
  handler: async (ctx, args) => {
    const normalized = normalizeToolCallTraces([args.trace]);
    const trace = normalized[0];
    if (!trace) {
      return;
    }

    const now = Date.now();
    const agentNode = await ctx.db.get(args.nodeId);
    if (agentNode) {
      const prev = getNodeDataRecord(agentNode.data);
      const nextToolCalls = upsertToolCallTrace(
        normalizeToolCallTraces(prev.toolCalls),
        trace,
      );
      await ctx.db.patch(args.nodeId, {
        data: mergeNodeData(prev, {
          runStartedAt: typeof prev.runStartedAt === "number" ? prev.runStartedAt : trace.startedAt,
          runFinishedAt: trace.status === "running" ? undefined : now,
          toolCalls: nextToolCalls,
          runEvents: appendAiRunEvent(normalizeRunEventsFromData(prev.runEvents), {
            phase: trace.status === "running" ? "calling-tools" : "finalizing",
            message: trace.status === "running"
              ? `Calling ${trace.message}`
              : `${trace.message} ${trace.status === "success" ? "finished" : "failed"}`,
            createdAt: trace.finishedAt ?? now,
            status: trace.status === "success" ? "success" : trace.status,
          }),
        }),
      });
    }

    if (!args.outputNodeId) {
      return;
    }
    const outputNode = await ctx.db.get(args.outputNodeId);
    if (!outputNode) {
      return;
    }
    const prev = getNodeDataRecord(outputNode.data);
    await ctx.db.patch(args.outputNodeId, {
      data: mergeNodeData(prev, {
        runStartedAt: typeof prev.runStartedAt === "number" ? prev.runStartedAt : trace.startedAt,
        runFinishedAt: trace.status === "running" ? undefined : now,
        toolCalls: upsertToolCallTrace(normalizeToolCallTraces(prev.toolCalls), trace),
        runEvents: appendAiRunEvent(normalizeRunEventsFromData(prev.runEvents), {
          phase: trace.status === "running" ? "calling-tools" : "finalizing",
          message: trace.status === "running"
            ? `Calling ${trace.message}`
            : `${trace.message} ${trace.status === "success" ? "finished" : "failed"}`,
          createdAt: trace.finishedAt ?? now,
          status: trace.status === "success" ? "success" : trace.status,
        }),
      }),
    });
  },
});

export const createExecutionSkeletonOutputs = internalMutation({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    analysisSummary: v.string(),
    definitionVersion: v.optional(v.number()),
    executionPlan: v.object({
      summary: v.string(),
      steps: v.array(
        v.object({
          id: v.string(),
          title: v.string(),
          channel: v.string(),
          outputType: v.string(),
          artifactType: v.string(),
          goal: v.string(),
          requiredSections: v.array(v.string()),
          qualityChecks: v.array(v.string()),
        }),
      ),
    }),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    if (node.type !== "agent") {
      throw new Error("Node must be an agent node");
    }
    assertNodeBelongsToCanvasOrThrow(
      node,
      args.canvasId,
      "Agent node does not belong to canvas",
    );

    const prev = getNodeDataRecord(node.data);
    const existingOutputNodeIds = Array.isArray(prev.outputNodeIds)
      ? prev.outputNodeIds.filter((value): value is Id<"nodes"> => typeof value === "string")
      : [];

    const baseX = node.positionX + node.width + 120;
    const baseY = node.positionY;
    const stepTotal = args.executionPlan.steps.length;
    const outputNodeIds: Id<"nodes">[] = [];
    const runtimeSteps: Array<{
      stepId: string;
      nodeId: Id<"nodes">;
      stepIndex: number;
      stepTotal: number;
      title: string;
      channel: string;
      outputType: string;
      artifactType: string;
      goal: string;
      requiredSections: string[];
      qualityChecks: string[];
    }> = [];

    for (let index = 0; index < args.executionPlan.steps.length; index += 1) {
      const step = args.executionPlan.steps[index];
      const outputNodeId = await ctx.db.insert("nodes", {
        canvasId: args.canvasId,
        type: "agent-output",
        positionX: baseX,
        positionY: baseY + index * 220,
        width: 360,
        height: 260,
        status: "executing",
        retryCount: 0,
        data: buildSkeletonOutputData({
          step,
          stepIndex: index,
          stepTotal,
          definitionVersion: args.definitionVersion,
        }),
      });

      outputNodeIds.push(outputNodeId);
      runtimeSteps.push({
        stepId: step.id,
        nodeId: outputNodeId,
        stepIndex: index,
        stepTotal,
        title: step.title,
        channel: step.channel,
        outputType: step.outputType,
        artifactType: step.artifactType,
        goal: step.goal,
        requiredSections: step.requiredSections,
        qualityChecks: step.qualityChecks,
      });

      await ctx.db.insert("edges", {
        canvasId: args.canvasId,
        sourceNodeId: args.nodeId,
        targetNodeId: outputNodeId,
        sourceHandle: undefined,
        targetHandle: "agent-output-in",
      });
    }

    await ctx.db.patch(args.nodeId, {
      data: {
        ...prev,
        analysisSummary: trimText(args.analysisSummary),
        executionPlanSummary: resolveExecutionPlanSummary({
          executionPlanSummary: args.executionPlan.summary,
          analysisSummary: args.analysisSummary,
        }),
        executionSteps: runtimeSteps,
        outputNodeIds: [...existingOutputNodeIds, ...outputNodeIds],
      },
    });

    await ctx.db.patch(args.canvasId, {
      updatedAt: Date.now(),
    });

    return {
      outputNodeIds,
    };
  },
});

export const completeExecutionStepOutput = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    outputNodeId: v.id("nodes"),
    stepId: v.string(),
    stepIndex: v.number(),
    stepTotal: v.number(),
    title: v.string(),
    channel: v.string(),
    outputType: v.string(),
    artifactType: v.string(),
    goal: v.string(),
    requiredSections: v.array(v.string()),
    qualityChecks: v.array(v.string()),
    previewText: v.string(),
    sections: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        content: v.string(),
      }),
    ),
    metadata: v.record(v.string(), v.union(v.string(), v.array(v.string()))),
    metadataLabels: v.record(v.string(), v.string()),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    if (node.type !== "agent") {
      throw new Error("Node must be an agent node");
    }

    const outputNode = await ctx.db.get(args.outputNodeId);
    if (!outputNode) {
      throw new Error("Output node not found");
    }
    if (outputNode.type !== "agent-output") {
      throw new Error("Node must be an agent-output node");
    }
    if (outputNode.canvasId !== node.canvasId) {
      throw new Error("Output node does not belong to the same canvas");
    }

    const normalizedOutputData = buildCompletedOutputData({
      step: {
        id: args.stepId,
        title: args.title,
        channel: args.channel,
        outputType: args.outputType,
        artifactType: args.artifactType,
        goal: args.goal,
        requiredSections: args.requiredSections,
        qualityChecks: args.qualityChecks,
      },
      stepIndex: args.stepIndex,
      stepTotal: args.stepTotal,
      output: {
        title: args.title,
        channel: args.channel,
        artifactType: args.artifactType,
        previewText: args.previewText,
        sections: args.sections,
        metadata: args.metadata,
        metadataLabels: args.metadataLabels,
        qualityChecks: args.qualityChecks,
        body: args.body,
      },
    });

    await ctx.db.patch(args.outputNodeId, {
      ...buildNodeDonePatch(),
      data: normalizedOutputData,
    });
  },
});

export const createInstagramHarnessOutput = internalMutation({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    data: v.record(v.string(), v.any()),
  },
  handler: async (ctx, args) => {
    const node = await getAgentNodeForCanvasOrThrow(ctx, args.nodeId, args.canvasId);
    const prev = getNodeDataRecord(node.data);
    const outputNodeIds = Array.isArray(prev.outputNodeIds)
      ? prev.outputNodeIds.filter((value): value is Id<"nodes"> => typeof value === "string")
      : [];
    const sourceNodeIds = stringListFromRecord(args.data, "sourceNodeIds");
    const syntheticPreviewFields = stringListFromRecord(args.data, "syntheticPreviewFields");
    const assumptions = stringListFromRecord(args.data, "assumptions");
    const hashtags = stringListFromRecord(args.data, "hashtags");
    const caption = stringFromRecord(args.data, "caption");
    const cta = stringFromRecord(args.data, "cta");
    const altText = stringFromRecord(args.data, "altText");
    const username = stringFromRecord(args.data, "username") || "lemonspace";
    const location = stringFromRecord(args.data, "location") || "Preview location";
    const imageUrl = syntheticPreviewFields.includes("imageUrl")
      ? ""
      : stringFromRecord(args.data, "imageUrl");
    const profileImageUrl = syntheticPreviewFields.includes("profileImageUrl")
      ? ""
      : stringFromRecord(args.data, "profileImageUrl");

    const outputNodeId = await ctx.db.insert("nodes", {
      canvasId: args.canvasId,
      type: "agent-output",
      positionX: node.positionX + node.width + 120,
      positionY: node.positionY,
      width: 500,
      height: 680,
      status: "done",
      retryCount: 0,
      data: {
        isSkeleton: false,
        title: "Instagram post preview",
        channel: "Instagram Feed",
        outputType: "instagram-post",
        artifactType: "instagram-post",
        previewText: caption,
        instagramPost: {
          username,
          location,
          ...(profileImageUrl ? { profileImageUrl } : {}),
          ...(imageUrl ? { imageUrl } : {}),
          isLiked: true,
          likesCount: numberFromRecord(args.data, "likesCount", 128),
          caption,
          hashtags,
        },
        sections: [
          { id: "caption", label: "Caption", content: caption },
          { id: "hashtags", label: "Hashtags", content: hashtags.join(" ") },
          { id: "cta", label: "CTA", content: cta },
          { id: "alt-text", label: "Alt text", content: altText },
          { id: "assumptions", label: "Assumptions", content: assumptions.join("\n") },
        ].filter((section) => section.content.trim() !== ""),
        metadata: {
          sourceNodeIds,
          syntheticPreviewFields,
        },
        metadataLabels: {
          sourceNodeIds: "Source node IDs",
          syntheticPreviewFields: "Synthetic preview fields",
        },
        qualityChecks: [
          "uses_connected_canvas_context",
          "labels_synthetic_preview_metadata",
          "contains_caption_hashtags_cta",
        ],
        body: caption,
      },
    });

    await ctx.db.insert(
      "edges",
      buildAgentCreatedNodeEdge({
        canvasId: args.canvasId,
        agentNodeId: args.nodeId,
        targetNodeId: outputNodeId,
        targetHandle: "agent-output-in",
      }),
    );

    await ctx.db.patch(args.nodeId, {
      data: mergeNodeData(prev, {
        outputNodeIds: [...outputNodeIds, outputNodeId],
      }),
    });

    await ctx.db.patch(args.canvasId, { updatedAt: Date.now() });

    return { nodeId: outputNodeId };
  },
});

export const createInstagramHarnessTextNode = internalMutation({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    data: v.record(v.string(), v.any()),
  },
  handler: async (ctx, args) => {
    const node = await getAgentNodeForCanvasOrThrow(ctx, args.nodeId, args.canvasId);
    const content = stringFromRecord(args.data, "content");
    const textNodeId = await ctx.db.insert("nodes", {
      canvasId: args.canvasId,
      type: "text",
      positionX: node.positionX + node.width + 120,
      positionY: node.positionY + 720,
      width: 320,
      height: 180,
      status: "idle",
      retryCount: 0,
      data: { content },
    });
    await ctx.db.insert(
      "edges",
      buildAgentCreatedNodeEdge({
        canvasId: args.canvasId,
        agentNodeId: args.nodeId,
        targetNodeId: textNodeId,
      }),
    );
    await ctx.db.patch(args.canvasId, { updatedAt: Date.now() });
    return { nodeId: textNodeId };
  },
});

export const createInstagramHarnessPromptNode = internalMutation({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    data: v.record(v.string(), v.any()),
  },
  handler: async (ctx, args) => {
    const node = await getAgentNodeForCanvasOrThrow(ctx, args.nodeId, args.canvasId);
    const promptNodeId = await ctx.db.insert("nodes", {
      canvasId: args.canvasId,
      type: "prompt",
      positionX: node.positionX + node.width + 480,
      positionY: node.positionY + 720,
      width: 320,
      height: 220,
      status: "idle",
      retryCount: 0,
      data: {
        prompt: stringFromRecord(args.data, "prompt"),
        aspectRatio: stringFromRecord(args.data, "aspectRatio") || "1:1",
        model: "google/gemini-2.5-flash-image",
      },
    });
    await ctx.db.insert(
      "edges",
      buildAgentCreatedNodeEdge({
        canvasId: args.canvasId,
        agentNodeId: args.nodeId,
        targetNodeId: promptNodeId,
        targetHandle: "image-in",
      }),
    );
    await ctx.db.patch(args.canvasId, { updatedAt: Date.now() });
    return { nodeId: promptNodeId };
  },
});

export const createInstagramHarnessPostPackage = internalMutation({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    data: v.record(v.string(), v.any()),
  },
  handler: async (ctx, args) => {
    return await createInstagramPostPackageNodes(ctx, args);
  },
});

export const setAgentError = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    statusMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    const prev = getNodeDataRecord(node.data);

    await ctx.db.patch(args.nodeId, {
      ...buildNodeErrorPatch({ statusMessage: args.statusMessage }),
      retryCount: undefined,
      data: mergeNodeData(prev, {
        reservationId: undefined,
        shouldDecrementConcurrency: undefined,
      }),
    });
  },
});

export const upsertClarificationAnswers = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    clarificationAnswers: v.record(v.string(), v.string()),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    if (node.type !== "agent") {
      throw new Error("Node must be an agent node");
    }

    const prev = getNodeDataRecord(node.data);
    const currentAnswers = normalizeAnswerMap(prev.clarificationAnswers);
    const nextAnswers: AgentClarificationAnswerMap = {
      ...currentAnswers,
      ...normalizeAnswerMap(args.clarificationAnswers),
    };
    const questions = normalizeClarificationQuestions(prev.clarificationQuestions);

    await ctx.db.patch(args.nodeId, {
      data: {
        ...prev,
        clarificationAnswers: nextAnswers,
      },
    });

    return {
      answers: nextAnswers,
      questions,
    };
  },
});

export const finalizeAgentSuccessWithOutputs = internalMutation({
  args: {
    nodeId: v.id("nodes"),
    summary: v.string(),
  },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    if (node.type !== "agent") {
      throw new Error("Node must be an agent node");
    }

    const prev = getNodeDataRecord(node.data);
    const existingOutputNodeIds = Array.isArray(prev.outputNodeIds)
      ? prev.outputNodeIds.filter((value): value is Id<"nodes"> => typeof value === "string")
      : [];

    await ctx.db.patch(args.nodeId, {
      ...buildNodeDonePatch(),
      data: mergeNodeData(prev, {
        clarificationQuestions: [],
        outputNodeIds: existingOutputNodeIds,
        executionSummary: resolveFinalExecutionSummary({
          executionSummary: prev.executionSummary,
          modelSummary: args.summary,
          executionPlanSummary: prev.executionPlanSummary,
          analysisSummary: prev.analysisSummary,
        }),
        lastRunSummary: resolveFinalExecutionSummary({
          executionSummary: prev.executionSummary,
          modelSummary: args.summary,
          executionPlanSummary: prev.executionPlanSummary,
          analysisSummary: prev.analysisSummary,
        }),
        reservationId: undefined,
        shouldDecrementConcurrency: undefined,
      }),
    });

    await ctx.db.patch(node.canvasId, {
      updatedAt: Date.now(),
    });

    return {
      outputNodeIds: existingOutputNodeIds,
    };
  },
});

export const analyzeAgent = internalAction({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    modelId: v.string(),
    locale: v.union(v.literal("de"), v.literal("en")),
    userId: v.string(),
    reservationId: v.optional(v.id("creditTransactions")),
    shouldDecrementConcurrency: v.boolean(),
  },
  handler: async (ctx, args) => {
    try {
      const apiKey = process.env.OPENROUTER_API_KEY;
      if (!apiKey) {
        throw new Error("OPENROUTER_API_KEY is not set");
      }

      const graph = await ctx.runQuery(internalApi.canvasGraph.getInternal, {
        canvasId: args.canvasId,
        userId: args.userId,
      });
      const agentNode = getAgentNodeFromGraph(graph, args.nodeId);
      const agentData = getNodeDataRecord(agentNode.data);
      const definition = getAgentDefinitionOrThrow(agentData.templateId);
      const existingAnswers = normalizeAnswerMap(agentData.clarificationAnswers);
      const locale = normalizeAgentLocale(args.locale);
      const briefConstraints = normalizeAgentBriefConstraints(agentData.briefConstraints);
      const incomingContextNodes = collectIncomingContextNodes(graph, args.nodeId);
      const incomingContext = summarizeIncomingContext(incomingContextNodes);
      const incomingContextCount = incomingContextNodes.length;

      const preflightClarificationQuestions = buildPreflightClarificationQuestions({
        briefConstraints,
        incomingContextCount,
      });
      const hasPreflightRequiredGaps = !areClarificationAnswersComplete(
        preflightClarificationQuestions,
        existingAnswers,
      );

      if (preflightClarificationQuestions.length > 0 && hasPreflightRequiredGaps) {
        await ctx.runMutation(internalApi.agents.setAgentClarifying, {
          nodeId: args.nodeId,
          clarificationQuestions: preflightClarificationQuestions,
        });
        return;
      }

      const analysis = await generateStructuredObjectViaOpenRouter<{
        analysisSummary: string;
        clarificationQuestions: AgentClarificationQuestion[];
        executionPlan: unknown;
      }>(apiKey, {
        model: args.modelId,
        schemaName: "agent_analyze_result",
        schema: ANALYZE_SCHEMA,
        messages: buildAnalyzeMessages({
          definition,
          locale,
          briefConstraints,
          clarificationAnswers: existingAnswers,
          incomingContextSummary: incomingContext,
          incomingContextCount,
        }),
      });

      const clarificationQuestions = normalizeClarificationQuestions(
        analysis.clarificationQuestions,
      );
      const executionPlan = normalizeAgentExecutionPlan(analysis.executionPlan);
      if (executionPlan.steps.length === 0) {
        throw new Error("Agent analyze returned an empty execution plan");
      }
      const hasRequiredGaps = !areClarificationAnswersComplete(
        clarificationQuestions,
        existingAnswers,
      );

      if (clarificationQuestions.length > 0 && hasRequiredGaps) {
        await ctx.runMutation(internalApi.agents.setAgentClarifying, {
          nodeId: args.nodeId,
          clarificationQuestions,
        });
        return;
      }

      await ctx.runMutation(internalApi.agents.createExecutionSkeletonOutputs, {
        canvasId: args.canvasId,
        nodeId: args.nodeId,
        analysisSummary: trimText(analysis.analysisSummary),
        definitionVersion: definition.version,
        executionPlan,
      });

      await ctx.runMutation(internalApi.agents.setAgentExecuting, {
        nodeId: args.nodeId,
      });

      await ctx.scheduler.runAfter(0, internalApi.agents.executeAgent, {
        canvasId: args.canvasId,
        nodeId: args.nodeId,
        modelId: args.modelId,
        locale,
        userId: args.userId,
        reservationId: args.reservationId,
        shouldDecrementConcurrency: args.shouldDecrementConcurrency,
      });
    } catch (error) {
      logAgentFailure("analyzeAgent", { nodeId: args.nodeId, modelId: args.modelId }, error);
      await releaseInternalReservationBestEffort(ctx, args.reservationId, "agents");
      await ctx.runMutation(internalApi.agents.setAgentError, {
        nodeId: args.nodeId,
        statusMessage: formatTerminalStatusMessage(error),
      });
      await decrementConcurrencyIfNeeded(ctx, args.shouldDecrementConcurrency, args.userId);
    }
  },
});

export const executeAgent = internalAction({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    modelId: v.string(),
    locale: v.union(v.literal("de"), v.literal("en")),
    userId: v.string(),
    reservationId: v.optional(v.id("creditTransactions")),
    shouldDecrementConcurrency: v.boolean(),
  },
  handler: async (ctx, args) => {
    try {
      const apiKey = process.env.OPENROUTER_API_KEY;
      if (!apiKey) {
        throw new Error("OPENROUTER_API_KEY is not set");
      }

      const selectedModel = getSelectedModelOrThrow(args.modelId);
      const graph = await ctx.runQuery(internalApi.canvasGraph.getInternal, {
        canvasId: args.canvasId,
        userId: args.userId,
      });
      const agentNode = getAgentNodeFromGraph(graph, args.nodeId);
      const agentData = getNodeDataRecord(agentNode.data);
      const definition = getAgentDefinitionOrThrow(agentData.templateId);
      const clarificationAnswers = normalizeAnswerMap(agentData.clarificationAnswers);
      const locale = normalizeAgentLocale(args.locale);
      const briefConstraints = normalizeAgentBriefConstraints(agentData.briefConstraints);
      const incomingContextNodes = collectIncomingContextNodes(graph, args.nodeId);
      const incomingContext = summarizeIncomingContext(incomingContextNodes);
      const executionPlanSummary = resolveExecutionPlanSummary({
        executionPlanSummary: agentData.executionPlanSummary,
        analysisSummary: agentData.analysisSummary,
      });
      const executionSteps = normalizeExecutionSteps(agentData.executionSteps);

      if (executionSteps.length === 0) {
        throw new Error("Agent execute is missing execution steps");
      }

      const executeSchema = buildExecuteSchema(executionSteps.map((step) => step.id));

      console.info("[agents][executeAgent] request context", {
        nodeId: args.nodeId,
        modelId: args.modelId,
        stepCount: executionSteps.length,
        stepIds: executionSteps.map((step) => step.id),
        artifactTypes: executionSteps.map((step) => step.artifactType),
        channels: executionSteps.map((step) => step.channel),
        incomingContextLength: incomingContext.length,
        executionPlanSummaryLength: executionPlanSummary.length,
      });

      const execution = await generateStructuredObjectViaOpenRouter<{
        summary: string;
        stepOutputs: Record<string, AgentStructuredOutputDraft>;
      }>(apiKey, {
        model: args.modelId,
        schemaName: "agent_execute_result",
        schema: executeSchema,
        messages: buildExecuteMessages({
          definition,
          locale,
          briefConstraints,
          clarificationAnswers,
          incomingContextSummary: incomingContext,
          executionPlan: {
            summary: executionPlanSummary,
            steps: executionSteps.map((step) => ({
              id: step.id,
              title: step.title,
              channel: step.channel,
              outputType: step.outputType,
              artifactType: step.artifactType,
              goal: step.goal,
              requiredSections: step.requiredSections,
              qualityChecks: step.qualityChecks,
            })),
          },
        }),
      });

      const stepOutputs =
        execution.stepOutputs && typeof execution.stepOutputs === "object"
          ? execution.stepOutputs
          : {};

      for (let index = 0; index < executionSteps.length; index += 1) {
        const step = executionSteps[index];
        await ctx.runMutation(internalApi.agents.setAgentExecuting, {
          nodeId: args.nodeId,
          statusMessage: `Generating ${step.title} ${step.stepIndex + 1}/${step.stepTotal}`,
        });

        const rawOutput = stepOutputs[step.id];
        if (!rawOutput || typeof rawOutput !== "object") {
          throw new Error(`Missing execution output for step ${step.id}`);
        }

        const normalized = normalizeAgentStructuredOutput(rawOutput, {
          title: step.title,
          channel: step.channel,
          artifactType: step.artifactType,
        });

        await ctx.runMutation(internalApi.agents.completeExecutionStepOutput, {
          nodeId: args.nodeId,
          outputNodeId: step.nodeId,
          stepId: step.id,
          stepIndex: step.stepIndex,
          stepTotal: step.stepTotal,
          title: normalized.title,
          channel: normalized.channel,
          outputType: step.outputType,
          artifactType: normalized.artifactType,
          goal: step.goal,
          requiredSections: step.requiredSections,
          qualityChecks:
            normalized.qualityChecks.length > 0 ? normalized.qualityChecks : step.qualityChecks,
          previewText: normalized.previewText,
          sections: normalized.sections,
          metadata: normalized.metadata,
          metadataLabels: normalized.metadataLabels,
          body: normalized.body,
        });
      }

      await ctx.runMutation(internalApi.agents.finalizeAgentSuccessWithOutputs, {
        nodeId: args.nodeId,
        summary: execution.summary,
      });

      await commitInternalReservationIfNeeded(ctx, args.reservationId, selectedModel.creditCost);

      await decrementConcurrencyIfNeeded(ctx, args.shouldDecrementConcurrency, args.userId);
    } catch (error) {
      logAgentFailure("executeAgent", { nodeId: args.nodeId, modelId: args.modelId }, error);
      await releaseInternalReservationBestEffort(ctx, args.reservationId, "agents");
      await ctx.runMutation(internalApi.agents.setAgentError, {
        nodeId: args.nodeId,
        statusMessage: formatTerminalStatusMessage(error),
      });
      await decrementConcurrencyIfNeeded(ctx, args.shouldDecrementConcurrency, args.userId);
    }
  },
});

export const runToolHarnessAgent = internalAction({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    streamOutputNodeId: v.optional(v.id("nodes")),
    modelId: v.string(),
    locale: v.union(v.literal("de"), v.literal("en")),
    userId: v.string(),
    reservationId: v.optional(v.id("creditTransactions")),
    shouldDecrementConcurrency: v.boolean(),
  },
  handler: async (ctx, args) => {
    try {
      const apiKey = process.env.OPENROUTER_API_KEY;
      if (!apiKey) {
        throw new Error("OPENROUTER_API_KEY is not set");
      }

      const selectedModel = getSelectedModelOrThrow(args.modelId);
      const graph = await ctx.runQuery(internalApi.canvasGraph.getInternal, {
        canvasId: args.canvasId,
        userId: args.userId,
      });
      const agentNode = getAgentNodeFromGraph(graph, args.nodeId);
      const agentData = getNodeDataRecord(agentNode.data);
      const definition = getAgentDefinitionOrThrow(agentData.templateId);
      if (definition.runtime.kind !== "tool-harness") {
        throw new Error(`Agent ${definition.id} is not configured for tool harness runtime`);
      }
      if (definition.runtime.harnessId !== "instagram-post") {
        throw new Error(`Unsupported harness: ${definition.runtime.harnessId}`);
      }

      const locale = normalizeAgentLocale(args.locale);
      const briefConstraints = normalizeAgentBriefConstraints(agentData.briefConstraints);
      const connectedContext = await collectInstagramConnectedContext(ctx, graph, args.nodeId);
      const state = createInstagramHarnessToolState();

      await ctx.runMutation(internalApi.agents.setAgentExecuting, {
        nodeId: args.nodeId,
        statusMessage: "Running Instagram harness",
      });

      const result = await runAgentHarnessLoop<InstagramHarnessFinal>({
        initialMessages: buildInstagramHarnessMessages({
          locale,
          briefConstraints,
          connectedContext,
        }),
        tools: INSTAGRAM_AGENT_TOOLS,
        maxRounds: 8,
        callModel: (messages, tools) =>
          generateToolChatCompletionViaOpenRouter(apiKey, {
            model: args.modelId,
            messages,
            tools,
          }),
        executeTool: (call) =>
          executeInstagramHarnessTool({
            state,
            call,
            ops: {
              readConnectedContext: async () => connectedContext,
              createInstagramPostPackage: async (data) =>
                ctx.runMutation(internalApi.agents.createInstagramHarnessPostPackage, {
                  canvasId: args.canvasId,
                  nodeId: args.nodeId,
                  data: resolveInstagramPostPackageArgs(data, connectedContext),
                }),
            },
          }),
        parseFinal: parseInstagramHarnessFinal,
        onToolCallTrace: async (trace) => {
          await ctx.runMutation(internalApi.agents.appendAgentRunToolTrace, {
            nodeId: args.nodeId,
            outputNodeId: args.streamOutputNodeId,
            trace,
          });
        },
      });

      await completeSuccessfulAgentRun({
        finalizeSuccess: async () => {
          await ctx.runMutation(internalApi.agents.finalizeAgentSuccessWithOutputs, {
            nodeId: args.nodeId,
            summary: result.final.summary,
          });
        },
        cleanupSteps: [
          {
            label: "commit internal reservation",
            run: async () => {
              await commitInternalReservationIfNeeded(
                ctx,
                args.reservationId,
                selectedModel.creditCost,
              );
            },
          },
          {
            label: "decrement concurrency",
            run: async () => {
              await decrementConcurrencyIfNeeded(
                ctx,
                args.shouldDecrementConcurrency,
                args.userId,
              );
            },
          },
        ],
        onCleanupError: ({ label, error }) => {
          console.warn("[agents] runToolHarnessAgent post-success cleanup failed", {
            nodeId: args.nodeId,
            modelId: args.modelId,
            label,
            error: errorMessage(error),
          });
        },
      });
    } catch (error) {
      logAgentFailure("runToolHarnessAgent", { nodeId: args.nodeId, modelId: args.modelId }, error);
      await releaseInternalReservationBestEffort(ctx, args.reservationId, "agents");
      await ctx.runMutation(internalApi.agents.setAgentError, {
        nodeId: args.nodeId,
        statusMessage: formatTerminalStatusMessage(error),
      });
      await decrementConcurrencyIfNeeded(ctx, args.shouldDecrementConcurrency, args.userId);
    }
  },
});

export const __testables = {
  buildExecuteSchema,
  buildSkeletonOutputData,
  buildCompletedOutputData,
  getAnalyzeExecutionStepRequiredFields,
  resolveExecutionPlanSummary,
  resolveFinalExecutionSummary,
  buildAgentCreatedNodeEdge,
  completeSuccessfulAgentRun,
  isMockupVisualSourceReady,
};

export const runAgent = action({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    modelId: v.string(),
    locale: v.union(v.literal("de"), v.literal("en")),
  },
  handler: async (ctx, args): Promise<{ queued: true; nodeId: Id<"nodes"> }> => {
    const prepared = await prepareAgentRunOrThrow(ctx, {
      canvasId: args.canvasId,
      nodeId: args.nodeId,
      modelId: args.modelId,
    });

    let scheduled = false;
    try {
      const scheduledAction =
        prepared.definition.runtime.kind === "tool-harness"
          ? internalApi.agents.runToolHarnessAgent
          : internalApi.agents.analyzeAgent;

      await ctx.scheduler.runAfter(0, scheduledAction, {
        canvasId: args.canvasId,
        nodeId: args.nodeId,
        modelId: prepared.selectedModel.id,
        locale: normalizeAgentLocale(args.locale),
        userId: prepared.canvas.ownerId,
        reservationId: prepared.reservationId,
        shouldDecrementConcurrency: prepared.shouldDecrementConcurrency,
      });
      scheduled = true;
      return { queued: true, nodeId: args.nodeId };
    } catch (error) {
      logAgentFailure("runAgent", { nodeId: args.nodeId, modelId: prepared.selectedModel.id }, error);
      await releasePublicReservationBestEffort(ctx, prepared.reservationId, "agents");
      await ctx.runMutation(internalApi.agents.setAgentError, {
        nodeId: args.nodeId,
        statusMessage: formatTerminalStatusMessage(error),
      });

      throw error;
    } finally {
      await decrementConcurrencyIfNeeded(
        ctx,
        prepared.shouldDecrementConcurrency && !scheduled,
        prepared.canvas.ownerId,
      );
    }
  },
});

export const prepareAgentStream = action({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    modelId: v.string(),
    locale: v.union(v.literal("de"), v.literal("en")),
  },
  handler: async (ctx, args): Promise<{
    modelId: string;
    outputNodeId: Id<"nodes">;
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
    userId: string;
  }> => {
    const prepared = await prepareAgentRunOrThrow(ctx, args);
    let scheduled = false;

    try {
      if (prepared.definition.runtime.kind !== "tool-harness") {
        throw new Error(
          `Agent ${prepared.definition.id} is not configured for streaming harness output`,
        );
      }

      const { outputNodeIds } = await ctx.runMutation(
        internalApi.agents.createExecutionSkeletonOutputs,
        {
          canvasId: args.canvasId,
          nodeId: args.nodeId,
          analysisSummary: "Streaming agent output",
          definitionVersion: prepared.definition.version,
          executionPlan: {
            summary: "Streaming agent output",
            steps: [
              {
                id: "stream-summary",
                title: "Agent run summary",
                channel: "canvas",
                outputType: "text",
                artifactType: "agent-stream-summary",
                goal: "Show the running agent output locally while durable harness outputs are created.",
                requiredSections: ["Summary"],
                qualityChecks: ["Concise", "Context aware"],
              },
            ],
          },
        },
      );
      const outputNodeId = outputNodeIds[0];
      if (!outputNodeId) {
        throw new Error("Agent stream output node was not created");
      }

      await ctx.scheduler.runAfter(0, internalApi.agents.runToolHarnessAgent, {
        canvasId: args.canvasId,
        nodeId: args.nodeId,
        streamOutputNodeId: outputNodeId,
        modelId: prepared.selectedModel.id,
        locale: normalizeAgentLocale(args.locale),
        userId: prepared.canvas.ownerId,
        reservationId: prepared.reservationId,
        shouldDecrementConcurrency: prepared.shouldDecrementConcurrency,
      });
      scheduled = true;

      return {
        modelId: prepared.selectedModel.id,
        outputNodeId,
        userId: prepared.canvas.ownerId,
        messages: [
          {
            role: "system",
            content:
              "You are LemonSpace. Write a concise live summary of what this agent run is preparing. Return plain text only.",
          },
          {
            role: "user",
            content: [
              `Agent: ${prepared.definition.metadata.name}`,
              `Locale: ${args.locale}`,
              "Status: The durable tool harness has started and will create the final canvas artifacts.",
            ].join("\n"),
          },
        ],
      };
    } catch (error) {
      logAgentFailure(
        "prepareAgentStream",
        { nodeId: args.nodeId, modelId: prepared.selectedModel.id },
        error,
      );
      await releasePublicReservationBestEffort(ctx, prepared.reservationId, "agents");
      await ctx.runMutation(internalApi.agents.setAgentError, {
        nodeId: args.nodeId,
        statusMessage: formatTerminalStatusMessage(error),
      });
      throw error;
    } finally {
      await decrementConcurrencyIfNeeded(
        ctx,
        prepared.shouldDecrementConcurrency && !scheduled,
        prepared.canvas.ownerId,
      );
    }
  },
});

export const finalizeAgentStreamSummary = action({
  args: {
    nodeId: v.id("nodes"),
    outputNodeId: v.id("nodes"),
    outputText: v.string(),
  },
  handler: async (ctx, args) => {
    const node = await ctx.runQuery(api.nodes.get, {
      nodeId: args.nodeId,
      includeStorageUrl: false,
    });
    if (!node) {
      throw new Error("Node not found");
    }
    const outputNode = await ctx.runQuery(api.nodes.get, {
      nodeId: args.outputNodeId,
      includeStorageUrl: false,
    });
    if (!outputNode) {
      throw new Error("Output node not found");
    }

    const body = trimText(args.outputText);
    if (!body) {
      throw new Error("Agent stream summary returned an empty result");
    }

    await ctx.runMutation(internalApi.agents.completeExecutionStepOutput, {
      nodeId: args.nodeId,
      outputNodeId: args.outputNodeId,
      stepId: "stream-summary",
      stepIndex: 0,
      stepTotal: 1,
      title: "Agent run summary",
      channel: "canvas",
      outputType: "text",
      artifactType: "agent-stream-summary",
      goal: "Show the running agent output locally while durable harness outputs are created.",
      requiredSections: ["Summary"],
      qualityChecks: ["Concise", "Context aware"],
      previewText: body.slice(0, 240),
      sections: [{ id: "summary", label: "Summary", content: body }],
      metadata: {},
      metadataLabels: {},
      body,
    });

    return { ok: true as const };
  },
});

export const resumeAgent = action({
  args: {
    canvasId: v.id("canvases"),
    nodeId: v.id("nodes"),
    clarificationAnswers: v.record(v.string(), v.string()),
    locale: v.union(v.literal("de"), v.literal("en")),
  },
  handler: async (ctx, args): Promise<{ queued: true; nodeId: Id<"nodes"> }> => {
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

    const upserted = await ctx.runMutation(internalApi.agents.upsertClarificationAnswers, {
      nodeId: args.nodeId,
      clarificationAnswers: args.clarificationAnswers,
    });

    if (!areClarificationAnswersComplete(upserted.questions, upserted.answers)) {
      throw new Error("Please answer all required clarification questions before resuming");
    }

    const nodeData = getNodeDataRecord(node.data);
    const modelId = trimText(nodeData.modelId) || DEFAULT_AGENT_MODEL_ID;
    const selectedModel = getSelectedModelOrThrow(modelId);
    const reservationId =
      typeof nodeData.reservationId === "string"
        ? (nodeData.reservationId as Id<"creditTransactions">)
        : undefined;
    const shouldDecrementConcurrency = nodeData.shouldDecrementConcurrency === true;

    const subscription = await ctx.runQuery(api.credits.getSubscription, {});
    assertAgentModelTier(selectedModel, subscription?.tier);

    try {
      await ctx.runMutation(internalApi.agents.setAgentAnalyzing, {
        nodeId: args.nodeId,
        modelId,
        reservationId,
        shouldDecrementConcurrency,
      });

      await ctx.scheduler.runAfter(0, internalApi.agents.analyzeAgent, {
        canvasId: args.canvasId,
        nodeId: args.nodeId,
        modelId,
        locale: normalizeAgentLocale(args.locale),
        userId: canvas.ownerId,
        reservationId,
        shouldDecrementConcurrency,
      });

      return { queued: true, nodeId: args.nodeId };
    } catch (error) {
      logAgentFailure("resumeAgent", { nodeId: args.nodeId, modelId }, error);
      await releasePublicReservationBestEffort(ctx, reservationId ?? null, "agents");
      await ctx.runMutation(internalApi.agents.setAgentError, {
        nodeId: args.nodeId,
        statusMessage: formatTerminalStatusMessage(error),
      });
      throw error;
    }
  },
});
