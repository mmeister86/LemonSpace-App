/**
 * Onboarding note:
 * Pure helpers for agent run data: normalization of clarifications/steps/run events, skeleton and completed output payloads, and post-success cleanup sequencing.
 * Split out of agents.ts; keep Convex-registered functions in agents.ts so API paths stay stable.
 */

import type { Id } from "./_generated/dataModel";
import {
  errorMessage,
  formatTerminalStatusMessage,
  getErrorCode,
  getErrorSource,
  getProviderStatus,
} from "./ai_errors";
import type {
  AgentClarificationAnswerMap,
  AgentClarificationQuestion,
  AgentExecutionStep,
  AgentOutputSection,
} from "../lib/agent-run-contract";
import { normalizeAiRunEvents } from "../lib/ai-run-history";
import { ANALYZE_SCHEMA } from "./agent_schemas";

export function trimText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeRunEventsFromData(value: unknown) {
  return normalizeAiRunEvents(value);
}

export function logAgentFailure(stage: string, context: Record<string, unknown>, error: unknown): void {
  const formattedStatus = formatTerminalStatusMessage(error);
  console.error(`[agents][${stage}] failed`, {
    ...context,
    statusMessage: formattedStatus,
    code: getErrorCode(error),
    source: getErrorSource(error),
    providerStatus: getProviderStatus(error),
    message: errorMessage(error),
  });
}

export function normalizeAnswerMap(raw: unknown): AgentClarificationAnswerMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const normalized: AgentClarificationAnswerMap = {};
  for (const [key, value] of Object.entries(raw)) {
    const id = trimText(key);
    if (!id) {
      continue;
    }
    normalized[id] = trimText(value);
  }
  return normalized;
}

export function normalizeClarificationQuestions(raw: unknown): AgentClarificationQuestion[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const seenIds = new Set<string>();
  const questions: AgentClarificationQuestion[] = [];

  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (!item || typeof item !== "object") {
      continue;
    }

    const itemRecord = item as Record<string, unknown>;
    const prompt = trimText(itemRecord.prompt);
    if (!prompt) {
      continue;
    }

    const rawId = trimText(itemRecord.id).replace(/\s+/g, "-").toLowerCase();
    const fallbackId = `q-${index + 1}`;
    const id = rawId || fallbackId;

    if (seenIds.has(id)) {
      continue;
    }

    seenIds.add(id);
    questions.push({
      id,
      prompt,
      required: itemRecord.required !== false,
    });
  }

  return questions;
}

export function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const item of raw) {
    const value = trimText(item);
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    normalized.push(value);
  }

  return normalized;
}

function normalizeOptionalVersion(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return undefined;
  }
  const normalized = Math.floor(raw);
  return normalized > 0 ? normalized : undefined;
}

function buildSkeletonPreviewPlaceholder(title: string): string {
  const normalizedTitle = trimText(title) || "this output";
  return `Draft pending for ${normalizedTitle}.`;
}

function deriveLegacyBodyFallback(input: {
  title: string;
  previewText: string;
  sections: AgentOutputSection[];
  body: string;
}): string {
  const normalizedBody = trimText(input.body);
  if (normalizedBody) {
    return normalizedBody;
  }

  if (input.sections.length > 0) {
    return input.sections.map((section) => `${section.label}:\n${section.content}`).join("\n\n");
  }

  const normalizedPreview = trimText(input.previewText);
  if (normalizedPreview) {
    return normalizedPreview;
  }

  return trimText(input.title);
}

export function resolveExecutionPlanSummary(input: {
  executionPlanSummary: unknown;
  analysisSummary: unknown;
}): string {
  return trimText(input.executionPlanSummary) || trimText(input.analysisSummary);
}

export function resolveFinalExecutionSummary(input: {
  executionSummary: unknown;
  modelSummary: unknown;
  executionPlanSummary: unknown;
  analysisSummary: unknown;
}): string {
  return (
    trimText(input.executionSummary) ||
    trimText(input.modelSummary) ||
    trimText(input.executionPlanSummary) ||
    trimText(input.analysisSummary)
  );
}

export function getAnalyzeExecutionStepRequiredFields(): string[] {
  const executionPlan = (ANALYZE_SCHEMA.properties as Record<string, unknown>).executionPlan as
    | Record<string, unknown>
    | undefined;
  const steps = (executionPlan?.properties as Record<string, unknown> | undefined)?.steps as
    | Record<string, unknown>
    | undefined;
  const items = steps?.items as Record<string, unknown> | undefined;
  const required = items?.required;
  return Array.isArray(required)
    ? required.filter((value): value is string => typeof value === "string")
    : [];
}

export function buildSkeletonOutputData(input: {
  step: AgentExecutionStep;
  stepIndex: number;
  stepTotal: number;
  definitionVersion?: number;
}) {
  const definitionVersion = normalizeOptionalVersion(input.definitionVersion);
  return {
    isSkeleton: true,
    stepId: input.step.id,
    stepIndex: input.stepIndex,
    stepTotal: input.stepTotal,
    title: input.step.title,
    channel: input.step.channel,
    outputType: input.step.outputType,
    artifactType: input.step.artifactType,
    goal: input.step.goal,
    requiredSections: input.step.requiredSections,
    qualityChecks: input.step.qualityChecks,
    previewText: buildSkeletonPreviewPlaceholder(input.step.title),
    sections: [],
    metadata: {},
    metadataLabels: {},
    body: "",
    ...(definitionVersion ? { definitionVersion } : {}),
  };
}

export function buildCompletedOutputData(input: {
  step: AgentExecutionStep;
  stepIndex: number;
  stepTotal: number;
  output: {
    title: string;
    channel: string;
    artifactType: string;
    previewText: string;
    sections: AgentOutputSection[];
    metadata: Record<string, string | string[]>;
    metadataLabels: Record<string, string>;
    qualityChecks: string[];
    body: string;
  };
}) {
  const normalizedQualityChecks =
    input.output.qualityChecks.length > 0
      ? normalizeStringList(input.output.qualityChecks)
      : normalizeStringList(input.step.qualityChecks);
  const normalizedSections = Array.isArray(input.output.sections) ? input.output.sections : [];
  const normalizedPreviewText =
    trimText(input.output.previewText) || trimText(normalizedSections[0]?.content);

  return {
    isSkeleton: false,
    stepId: trimText(input.step.id),
    stepIndex: Math.max(0, Math.floor(input.stepIndex)),
    stepTotal: Math.max(1, Math.floor(input.stepTotal)),
    title: trimText(input.output.title) || trimText(input.step.title),
    channel: trimText(input.output.channel) || trimText(input.step.channel),
    outputType: trimText(input.step.outputType),
    artifactType: trimText(input.output.artifactType) || trimText(input.step.artifactType),
    goal: trimText(input.step.goal),
    requiredSections: normalizeStringList(input.step.requiredSections),
    qualityChecks: normalizedQualityChecks,
    previewText: normalizedPreviewText,
    sections: normalizedSections,
    metadata:
      input.output.metadata && typeof input.output.metadata === "object" ? input.output.metadata : {},
    metadataLabels:
      input.output.metadataLabels && typeof input.output.metadataLabels === "object"
        ? input.output.metadataLabels
        : {},
    body: deriveLegacyBodyFallback({
      title: trimText(input.output.title) || trimText(input.step.title),
      previewText: normalizedPreviewText,
      sections: normalizedSections,
      body: input.output.body,
    }),
  };
}

export type AgentExecutionStepRuntime = AgentExecutionStep & {
  nodeId: Id<"nodes">;
  stepIndex: number;
  stepTotal: number;
};

export function normalizeExecutionSteps(raw: unknown): AgentExecutionStepRuntime[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const steps: AgentExecutionStepRuntime[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const itemRecord = item as Record<string, unknown>;
    const nodeId = trimText(itemRecord.nodeId);
    const stepId = trimText(itemRecord.stepId);
    const title = trimText(itemRecord.title);
    const channel = trimText(itemRecord.channel);
    const outputType = trimText(itemRecord.outputType);
    const artifactType = trimText(itemRecord.artifactType) || outputType;
    const goal = trimText(itemRecord.goal) || "Deliver channel-ready output.";
    const requiredSections = normalizeStringList(itemRecord.requiredSections);
    const qualityChecks = normalizeStringList(itemRecord.qualityChecks);
    const rawStepIndex = itemRecord.stepIndex;
    const rawStepTotal = itemRecord.stepTotal;
    const stepIndex =
      typeof rawStepIndex === "number" && Number.isFinite(rawStepIndex)
        ? Math.max(0, Math.floor(rawStepIndex))
        : -1;
    const stepTotal =
      typeof rawStepTotal === "number" && Number.isFinite(rawStepTotal)
        ? Math.max(0, Math.floor(rawStepTotal))
        : 0;

    if (!nodeId || !stepId || !title || !channel || !outputType || stepIndex < 0 || stepTotal <= 0) {
      continue;
    }

    steps.push({
      id: stepId,
      title,
      channel,
      outputType,
      artifactType,
      goal,
      requiredSections,
      qualityChecks,
      nodeId: nodeId as Id<"nodes">,
      stepIndex,
      stepTotal,
    });
  }

  return steps.sort((a, b) => a.stepIndex - b.stepIndex);
}

export type SuccessfulAgentCleanupStep = {
  label: string;
  run: () => Promise<void>;
};

export async function completeSuccessfulAgentRun(args: {
  finalizeSuccess: () => Promise<void>;
  cleanupSteps: SuccessfulAgentCleanupStep[];
  onCleanupError?: (entry: { label: string; error: unknown }) => void;
}): Promise<void> {
  await args.finalizeSuccess();

  for (const step of args.cleanupSteps) {
    try {
      await step.run();
    } catch (error) {
      args.onCleanupError?.({ label: step.label, error });
    }
  }
}
