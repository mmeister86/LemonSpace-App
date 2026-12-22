/**
 * Onboarding note:
 * Instagram Post Agent prompt assembly and final-response parsing for the tool harness.
 * Split out of agents.ts; keep Convex-registered functions in agents.ts so API paths stay stable.
 */

import { normalizeAgentBriefConstraints, type AgentLocale } from "../lib/agent-run-contract";
import { AGENT_DOC_SEGMENTS } from "../lib/generated/agent-doc-segments";
import type { AgentHarnessMessage } from "../lib/agent-harness";
import type { InstagramConnectedContextResult } from "./agent_instagram_harness";
import { trimText } from "./agent_run_data";

export type InstagramHarnessFinal = {
  summary: string;
};

export function parseInstagramHarnessFinal(content: string): InstagramHarnessFinal {
  const parsed = JSON.parse(content) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Instagram harness final response must be a JSON object");
  }
  const summary = trimText((parsed as Record<string, unknown>).summary);
  return {
    summary: summary || "Instagram agent run completed.",
  };
}

export function buildInstagramHarnessMessages(input: {
  locale: AgentLocale;
  briefConstraints: ReturnType<typeof normalizeAgentBriefConstraints>;
  connectedContext: InstagramConnectedContextResult;
}): AgentHarnessMessage[] {
  const promptSegments = AGENT_DOC_SEGMENTS["instagram-post-agent"];
  const languageInstruction =
    input.locale === "de"
      ? "Write generated post copy and final summary in German unless the connected context clearly uses another language."
      : "Write generated post copy and final summary in English unless the connected context clearly uses another language.";

  return [
    {
      role: "system",
      content: [
        promptSegments.role,
        promptSegments["style-rules"],
        promptSegments["decision-framework"],
        promptSegments["channel-notes"],
        "You operate through tools only when creating canvas artifacts.",
        "Use directly connected context only. Do not claim access to unrelated canvas nodes.",
        "You must create exactly one editable Instagram post package before finalizing.",
        "The package must include caption, hashtags, CTA, alt text, visualPrompt, selected visual metadata when available, and synthetic preview field labels.",
        "Synthetic social preview fields such as likesCount, location, or profileImageUrl must be listed in syntheticPreviewFields.",
        "When finished, return JSON only: {\"summary\":\"...\"}.",
        languageInstruction,
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify(
        {
          briefConstraints: input.briefConstraints,
          connectedContext: input.connectedContext,
        },
        null,
        2,
      ),
    },
  ];
}
