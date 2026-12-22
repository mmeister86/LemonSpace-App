---
id: TASK-096
title: Fix mixer layer preview, export parity and stale stage
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-22T21:34:32Z'
updated_date: '2026-12-22T21:39:29Z'
labels:
  - mixer
  - bug
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up to TASK-074. Investigation found: stale persisted stage distorts preview/export; render inputs ignore their crop/adjustment pipeline; hidden layers vanish from the node UI; rotation differs between Fabric editor and bake; editor ignores blend mode and crop; layer controls overlap the preview.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Hidden layers stay listed in the node and can be shown again
- [x] #2 A rotated layer is placed identically in the editor and in the export
- [x] #3 The editor preview applies blend mode and crop to image layers
- [x] #4 Layer controls no longer cover the preview
- [x] #5 Render inputs feed the mixer with their crop and adjustment pipeline applied, in editor and export
- [x] #6 A stale persisted stage never distorts preview or export when the layer-in source has a known size
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. TDD per bug: visibility, rotation, blend/crop, layout. 2. Carry render pipeline steps on image layer sources; apply in source-loader bake and Fabric editor. 3. Derive stage from layer-in (including render chains) with priority over persisted stage. 4. Full tests, typecheck, lint, real-browser parity check.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Fixed five mixer bugs and the control overlap: hidden layers stay listed; Fabric objects are center-anchored like the bake; editor applies crop/blend/visibility; node height fits the controls and they scroll otherwise; render inputs carry crop/adjustment steps into editor and export; a known layer-in size overrides the persisted stage. Verified with 1107 vitest tests, tsc, eslint and a headless Chromium harness comparing editor and export pixels (1.2% differ). Not yet confirmed in the live app. Open limits: text layer crop not previewed; layer-in sources without known size keep the persisted stage; legacy two-input mixers still use the unprocessed source for render inputs; compare node does not display V2 mixers (separate bug).
<!-- SECTION:FINAL_SUMMARY:END -->
