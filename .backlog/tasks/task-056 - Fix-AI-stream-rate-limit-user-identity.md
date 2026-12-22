---
id: TASK-056
title: Fix AI stream rate limit user identity
status: Done
assignee: []
created_date: '2026-05-14T20:09:00Z'
updated_date: '2026-12-22T10:01:32Z'
labels: []
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Coolify production build fails because ai-stream route handlers read a non-existent id property from getAuthUser(). Investigate the returned auth user shape, update affected rate-limit identity extraction, and verify type checking/build.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Production TypeScript build no longer errors on getAuthUser().id in ai-stream routes
- [x] #2 All affected route handlers use an existing stable authenticated user identifier for rate limiting
- [x] #3 Relevant type check or build command completes successfully, or any remaining unrelated failure is documented
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Inspect failing route, auth helper return type, and sibling route handlers
2. Patch rate-limit user identity extraction to match generated Convex auth user shape
3. Update focused tests/mocks if needed
4. Run type/build verification and record results
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Root cause: getAuthUser() returns the Convex auth user shape with optional userId and _id, not an id property. Updated ai-stream text, ai-stream agent, and auth route rate-limit identity extraction to use userId ?? _id. Focused route test passed. Production Next build passed outside sandbox after Turbopack could not bind a local port inside the sandbox.

2026-12-22 backlog cleanup: all acceptance criteria were already checked with recorded verification; implementation is merged on master (latest 18d05f5). Full suite green again after TASK-092 (168 files / 1087 tests, tsc 0 errors). Closed without a new manual browser re-test.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
AI stream and auth routes derive the rate-limit identity from userId ?? _id instead of a non-existent id field. Closed in backlog cleanup 2026-12-22; see implementation notes for verification.
<!-- SECTION:FINAL_SUMMARY:END -->
