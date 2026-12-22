---
id: TASK-097
title: Show V2 mixer compositions in the compare node
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-22T21:41:33Z'
updated_date: '2026-12-22T21:43:15Z'
labels:
  - mixer
  - bug
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
compare-surface only draws the legacy baseUrl/overlayUrl of a mixer, which layer mixers do not have, so nothing is shown.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A layer mixer connected to compare is shown with the same composition as the export
- [x] #2 Legacy two-input mixers keep working in compare
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Feed compare the mixer sourceComposition through the existing pipeline preview; keep the legacy path for mixers without layers.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Compare now feeds layer mixers through the pipeline preview with the same sourceComposition as the export; legacy two-input mixers keep the old path. Also fixed: an all-hidden mixer reports partial instead of ready. Verified with vitest, tsc and a headless Chromium harness (0% differing pixels to export). Not yet confirmed in the live app.
<!-- SECTION:FINAL_SUMMARY:END -->
