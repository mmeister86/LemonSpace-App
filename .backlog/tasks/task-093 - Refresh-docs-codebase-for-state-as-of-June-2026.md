---
id: TASK-093
title: Refresh docs/codebase for state as of June 2026
status: Done
assignee: []
created_date: '2026-12-22T10:01:55Z'
updated_date: '2026-12-22T10:07:58Z'
labels: []
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
docs/codebase/* was written 2026-04-28 (TASK-028) and predates ~100 added files: AI SDK streaming routes, Instagram agent harness and mockup, onboarding (NextStep), Fabric mixer, Dagre auto layout, zoom/search controls, collapsed node drawer, comment/mask/bg-remove-output nodes, repeating input handles, Redis rate limiting. campaign-distributor.md was removed. Contributors and agents use these pages as the file map.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every file added since 71b8d1a under app/, components/, convex/, lib/, hooks/, src/, scripts/, tests/ is listed in the matching docs/codebase page with a one-line responsibility
- [x] #2 References to removed files (components/agents/campaign-distributor.md) are gone
- [x] #3 Stand date in docs/codebase/README.md (the single Stand line for the doc set) reflects the refresh
- [x] #4 tests.md baseline numbers match the current suite (168 files / 1087 tests)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Split docs/codebase pages across 4 parallel doc agents with file lists from git diff 71b8d1a..HEAD
2. Verify coverage via basename grep
3. Correct verified-stale area CLAUDE.md statements surfaced by the agents (canvas node table, convex agents flow, app API routes)
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Coverage check: every file added since 71b8d1a under the listed folders matches by basename in docs/codebase (script loop, 0 missing). No campaign-distributor references remain.
Scope note: also corrected verified-stale lines in components/canvas/CLAUDE.md (node table: comment/ai-text marked implemented; added asset-video, ai-image, ai-text-output, mask, instagram-post-mockup; systemOutput list per catalog; toolbar no longer has zoom; new modules), convex/CLAUDE.md (tool-harness agent flow, agent_instagram_harness.ts, onboarding.ts, userSettings.onboarding, edges.kind, connection policy path) and app/CLAUDE.md (ai-stream routes, rate limiting). Removed the corresponding "CLAUDE.md is stale" notes from docs/codebase.
Open observations (not changed): lib/ai-stream/system-instructions.ts header says AI SDK v7 while package has ai 6.0.174; zoom-slider.tsx, locale-switcher.tsx, ui/command-menu.tsx, ui/kbd.tsx, LinkedIn/Twitter previews have no importer; growth-hacker.md is unregistered; lib/CLAUDE.md still frames canvas-utils.ts as main file.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
docs/codebase refreshed to the June 2026 code state: ~100 added files documented across all 9 pages, stale claims fixed (toolbar/zoom, Mixer V2, agent tool-harness, schema fields, rate limiting, AI streaming, dependencies, vitest include list), tests.md baseline updated to 168 files / 1087 tests. Area CLAUDE.md files for canvas, convex and app corrected where verifiably stale. Docs-only change; test suite still green.
<!-- SECTION:FINAL_SUMMARY:END -->
