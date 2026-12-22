/**
 * Onboarding note:
 * Typed view of internal Convex function references used by agents.ts (avoids circular generated-type inference).
 * Split out of agents.ts; keep Convex-registered functions in agents.ts so API paths stay stable.
 */

import type { FunctionReference } from "convex/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type {
  AgentLocale,
  AgentClarificationAnswerMap,
  AgentClarificationQuestion,
  AgentExecutionStep,
  AgentOutputSection,
} from "../lib/agent-run-contract";
import type { ToolCallTrace } from "../lib/ai-run-history";

export type InternalApiShape = {
  canvasGraph: {
    getInternal: FunctionReference<
      "query",
      "internal",
      { canvasId: Id<"canvases">; userId: string },
      {
        canvas: Doc<"canvases">;
        nodes: Doc<"nodes">[];
        edges: Doc<"edges">[];
      }
    >;
  };
  agents: {
    analyzeAgent: FunctionReference<
      "action",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        streamOutputNodeId?: Id<"nodes">;
        modelId: string;
        locale: AgentLocale;
        userId: string;
        reservationId?: Id<"creditTransactions">;
        shouldDecrementConcurrency: boolean;
      },
      unknown
    >;
    executeAgent: FunctionReference<
      "action",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        modelId: string;
        locale: AgentLocale;
        userId: string;
        reservationId?: Id<"creditTransactions">;
        shouldDecrementConcurrency: boolean;
      },
      unknown
    >;
    runToolHarnessAgent: FunctionReference<
      "action",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        streamOutputNodeId?: Id<"nodes">;
        modelId: string;
        locale: AgentLocale;
        userId: string;
        reservationId?: Id<"creditTransactions">;
        shouldDecrementConcurrency: boolean;
      },
      unknown
    >;
    setAgentAnalyzing: FunctionReference<
      "mutation",
      "internal",
      {
        nodeId: Id<"nodes">;
        modelId: string;
        reservationId?: Id<"creditTransactions">;
        shouldDecrementConcurrency: boolean;
      },
      unknown
    >;
    upsertClarificationAnswers: FunctionReference<
      "mutation",
      "internal",
      {
        nodeId: Id<"nodes">;
        clarificationAnswers: AgentClarificationAnswerMap;
      },
      { answers: AgentClarificationAnswerMap; questions: AgentClarificationQuestion[] }
    >;
    setAgentError: FunctionReference<
      "mutation",
      "internal",
      {
        nodeId: Id<"nodes">;
        statusMessage: string;
      },
      unknown
    >;
    setAgentClarifying: FunctionReference<
      "mutation",
      "internal",
      {
        nodeId: Id<"nodes">;
        clarificationQuestions: AgentClarificationQuestion[];
      },
      unknown
    >;
    setAgentExecuting: FunctionReference<
      "mutation",
      "internal",
      { nodeId: Id<"nodes">; statusMessage?: string },
      unknown
    >;
    appendAgentRunToolTrace: FunctionReference<
      "mutation",
      "internal",
      { nodeId: Id<"nodes">; outputNodeId?: Id<"nodes">; trace: ToolCallTrace },
      unknown
    >;
    createExecutionSkeletonOutputs: FunctionReference<
      "mutation",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        analysisSummary: string;
        executionPlan: { summary: string; steps: AgentExecutionStep[] };
        definitionVersion?: number;
      },
      { outputNodeIds: Id<"nodes">[] }
    >;
    completeExecutionStepOutput: FunctionReference<
      "mutation",
      "internal",
      {
        nodeId: Id<"nodes">;
        outputNodeId: Id<"nodes">;
        stepId: string;
        stepIndex: number;
        stepTotal: number;
        title: string;
        channel: string;
        outputType: string;
        artifactType: string;
        goal: string;
        requiredSections: string[];
        qualityChecks: string[];
        previewText: string;
        sections: AgentOutputSection[];
        metadata: Record<string, string | string[]>;
        metadataLabels: Record<string, string>;
        body: string;
      },
      unknown
    >;
    finalizeAgentSuccessWithOutputs: FunctionReference<
      "mutation",
      "internal",
      {
        nodeId: Id<"nodes">;
        summary: string;
      },
      { outputNodeIds: Id<"nodes">[] }
    >;
    createInstagramHarnessOutput: FunctionReference<
      "mutation",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        data: Record<string, unknown>;
      },
      { nodeId: Id<"nodes"> }
    >;
    createInstagramHarnessTextNode: FunctionReference<
      "mutation",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        data: Record<string, unknown>;
      },
      { nodeId: Id<"nodes"> }
    >;
    createInstagramHarnessPromptNode: FunctionReference<
      "mutation",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        data: Record<string, unknown>;
      },
      { nodeId: Id<"nodes"> }
    >;
    createInstagramHarnessPostPackage: FunctionReference<
      "mutation",
      "internal",
      {
        canvasId: Id<"canvases">;
        nodeId: Id<"nodes">;
        data: Record<string, unknown>;
      },
      {
        nodeId: Id<"nodes">;
        fieldNodeIds: Partial<Record<string, Id<"nodes">>>;
        sourceNodeIds: string[];
      }
    >;
  };
  credits: {
    commitInternal: FunctionReference<
      "mutation",
      "internal",
      { transactionId: Id<"creditTransactions">; actualCost: number; openRouterCost?: number },
      unknown
    >;
    releaseInternal: FunctionReference<
      "mutation",
      "internal",
      { transactionId: Id<"creditTransactions"> },
      unknown
    >;
    checkAbuseLimits: FunctionReference<
      "mutation",
      "internal",
      Record<string, never>,
      unknown
    >;
    incrementUsage: FunctionReference<
      "mutation",
      "internal",
      Record<string, never>,
      unknown
    >;
    decrementConcurrency: FunctionReference<
      "mutation",
      "internal",
      { userId?: string },
      unknown
    >;
  };
};

export const internalApi = internal as unknown as InternalApiShape;
