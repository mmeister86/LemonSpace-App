---
id: TASK-095
title: Fix crop preview failing for http stock image URLs
status: In Progress
assignee: []
created_date: '2026-12-22T21:19:24Z'
updated_date: '2026-12-22T21:20:20Z'
labels: []
dependencies: []
type: bug
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Crop node on app.lemonspace.io shows an empty preview and "NetworkError when attempting to fetch resource" for Freepik assets. Cause: the stock API returns image URLs with http:// which are stored unchanged in asset nodes. On an https page browsers auto-upgrade img elements but block fetch() as mixed content. The CDN sends CORS headers, so no proxy is needed (verified from the app origin: http fetch fails, https fetch succeeds).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Pipeline loads already stored http image URLs on an https page
- [x] #2 Plain http stays unchanged on an http page (local development)
- [x] #3 Freepik search results return https preview URLs
- [x] #4 Tests cover the loader and the search mapping and fail without the fix
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Failing tests for source loader and Freepik search. 2. Upgrade http to https before fetch when the page origin is https (lib/image-pipeline/source-loader.ts). 3. Normalize preview URLs in convex/freepik_search.ts. 4. Run full test suite, typecheck and lint.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Stored http image URLs are upgraded to https before fetch() when the page origin is https; new Freepik search results are normalized to https. No proxy: the CDN sends Access-Control-Allow-Origin. Verified: two new tests failed before the fix, full suite (1090) passes, tsc and eslint clean; from app.lemonspace.io both stored URLs fail to fetch as http and load as https. Open: deploy app and Convex, then check the crop node in the live app.
<!-- SECTION:FINAL_SUMMARY:END -->
