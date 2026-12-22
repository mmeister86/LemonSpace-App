/**
 * Onboarding note:
 * JSON schemas for the legacy analyze/execute agent runtime (structured OpenRouter output).
 * Split out of agents.ts; keep Convex-registered functions in agents.ts so API paths stay stable.
 */



export const ANALYZE_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["analysisSummary", "clarificationQuestions", "executionPlan"],
  properties: {
    analysisSummary: { type: "string" },
    clarificationQuestions: {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "prompt", "required"],
        properties: {
          id: { type: "string" },
          prompt: { type: "string" },
          required: { type: "boolean" },
        },
      },
    },
    executionPlan: {
      type: "object",
      additionalProperties: false,
      required: ["summary", "steps"],
      properties: {
        summary: { type: "string" },
        steps: {
          type: "array",
          minItems: 1,
          maxItems: 6,
           items: {
             type: "object",
             additionalProperties: false,
             required: [
               "id",
               "title",
               "channel",
               "outputType",
               "artifactType",
               "goal",
               "requiredSections",
               "qualityChecks",
             ],
             properties: {
               id: { type: "string" },
               title: { type: "string" },
               channel: { type: "string" },
               outputType: { type: "string" },
               artifactType: { type: "string" },
               goal: { type: "string" },
               requiredSections: {
                 type: "array",
                 items: { type: "string" },
               },
               qualityChecks: {
                 type: "array",
                 items: { type: "string" },
               },
             },
           },
         },
       },
    },
  },
};

export function buildExecuteSchema(stepIds: string[]): Record<string, unknown> {
  const sectionSchema: Record<string, unknown> = {
    type: "object",
    additionalProperties: false,
    required: ["id", "label", "content"],
    properties: {
      id: { type: "string" },
      label: { type: "string" },
      content: { type: "string" },
    },
  };

  const metadataEntrySchema: Record<string, unknown> = {
    type: "object",
    additionalProperties: false,
    required: ["key", "values"],
    properties: {
      key: { type: "string" },
      values: {
        type: "array",
        items: { type: "string" },
      },
    },
  };

  const stepOutputProperties: Record<string, unknown> = {};
  for (const stepId of stepIds) {
    stepOutputProperties[stepId] = {
      type: "object",
      additionalProperties: false,
        required: [
          "title",
          "channel",
          "artifactType",
          "previewText",
          "sections",
          "metadataEntries",
          "qualityChecks",
        ],
        properties: {
          title: { type: "string" },
          channel: { type: "string" },
        artifactType: { type: "string" },
        previewText: { type: "string" },
          sections: {
            type: "array",
            items: sectionSchema,
          },
          metadataEntries: {
            type: "array",
            items: metadataEntrySchema,
          },
          qualityChecks: {
            type: "array",
            items: { type: "string" },
        },
      },
    };
  }

  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "stepOutputs"],
    properties: {
      summary: { type: "string" },
      stepOutputs: {
        type: "object",
        additionalProperties: false,
        required: stepIds,
        properties: stepOutputProperties,
      },
    },
  };
}
