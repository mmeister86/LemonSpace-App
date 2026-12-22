---
id: TASK-094
title: Split convex/agents.ts into focused helper modules
status: Done
assignee: []
created_date: '2026-12-22T10:08:22Z'
updated_date: '2026-12-22T10:12:41Z'
labels: []
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
convex/agents.ts is 2652 lines and mixes JSON schemas, a 230-line internal API type shim, pure output-data normalizers, context collection, run preparation, Instagram harness helpers and all Convex entry points. It is the largest file in the repo and hard to review. Convex function paths (api.agents.*, internal.agents.*) are referenced by scheduled jobs and the client, so the split must not move or rename any exported Convex function.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 All exported Convex functions (queries/mutations/actions) stay in convex/agents.ts with unchanged names and args
- [x] #2 Schemas, internal API typing, pure output-data helpers, context/run-preparation helpers and Instagram harness message/final parsing live in separate convex/agent_*.ts modules
- [x] #3 convex/agents.ts shrinks by at least 40%
- [x] #4 __testables keeps exposing the same members
- [x] #5 pnpm test, npx tsc --noEmit and pnpm lint stay green
- [x] #6 convex/CLAUDE.md and docs/codebase/convex.md list the new modules
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Move ANALYZE_SCHEMA + buildExecuteSchema to convex/agent_schemas.ts
2. Move InternalApiShape + internalApi cast to convex/agent_internal_api.ts
3. Move pure normalizers/output-data builders + completeSuccessfulAgentRun to convex/agent_run_data.ts
4. Move context collection + run preparation to convex/agent_run_preparation.ts
5. Move node/edge helpers for harness mutations to convex/agent_node_helpers.ts
6. Move Instagram prompt assembly + final parsing to convex/agent_instagram_harness_messages.ts (new module instead of appending to agent_instagram_harness.ts, which stays tool-only)
7. Move createInstagramHarnessPostPackage handler body to convex/agent_instagram_package.ts; registration stays in agents.ts
8. Keep every exported Convex function + __testables in agents.ts; verify; update docs
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Split done via line-range extraction script; moved declarations got an export prefix, module-internal ones were un-exported again. Content check: normalized line multiset of agents.ts + new modules equals the original except for the 10 wrapper lines of createInstagramPostPackageNodes. agents.ts 2652 -> 1452 lines (-45%). Verification: npx tsc --noEmit 0 errors; pnpm test 168 files / 1087 tests pass; pnpm lint 0 errors (3 pre-existing warnings). Note: convex/_generated/api.d.ts will list the new helper modules after the next `npx convex dev`/codegen; they register no functions, so no API path changes.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Split convex/agents.ts (2652 -> 1452 lines) into seven helper modules (agent_schemas, agent_internal_api, agent_run_data, agent_run_preparation, agent_node_helpers, agent_instagram_package, agent_instagram_harness_messages) without moving or renaming any Convex-registered function, so api.agents.* / internal.agents.* paths and scheduled jobs are unaffected. Behavior-preserving move verified by content diff, tsc, full test suite and lint. Docs updated in convex/CLAUDE.md and docs/codebase/convex.md. Follow-up: run npx convex dev once so generated api types include the new modules; deploy-time smoke test of an Instagram agent run recommended.
<!-- SECTION:FINAL_SUMMARY:END -->
