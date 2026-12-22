---
id: TASK-092
title: Restore green test and typecheck baseline
status: Done
assignee: []
created_date: '2026-12-22T09:58:15Z'
updated_date: '2026-12-22T10:00:55Z'
labels: []
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
pnpm test had 5 failing tests (crop-node, canvas-flow-reconciliation-helpers, use-node-local-data) and tsc --noEmit reported 9 errors, all in test files. Backlog notes repeatedly waved these off as pre-existing, so regressions are hard to spot. A green baseline is needed before further refactors.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 pnpm test passes with 0 failing tests
- [x] #2 npx tsc --noEmit exits 0
- [x] #3 pnpm lint reports 0 errors
- [x] #4 Fixes change production code only where a test exposed a real bug
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Fix stale test expectations and missing useViewport mocks
2. Fix test-only type errors without changing runtime semantics
3. Verify full suite, tsc, lint
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Root causes: (a) c08dfb4 made size pins also write width/height/measured; reconciliation test still expected style-only. (b) Crop node now uses useZoomAwarePreviewQuality -> useViewport; two @xyflow/react mocks lacked it. (c) tsc errors were test typing drift (mock return types inferred too narrowly, Partial data, read-only NODE_ENV assignment that vi.unstubAllEnvs already handles, edge mocks without id).
No production code changed.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Restored a green baseline: pnpm test 168 files / 1087 tests pass, npx tsc --noEmit exits 0, pnpm lint 0 errors (3 pre-existing unused-var warnings remain in webgl-backend.ts and parity fixtures). Only test files changed: added useViewport to xyflow mocks (crop-node, use-node-local-data), updated pinned-size expectation, and tightened test typings (base-node-wrapper, comment-node, instagram harness, crop-node, rate-limit, prompt-node).
<!-- SECTION:FINAL_SUMMARY:END -->
