---
id: TASK-099
title: Sicherheitsrelevante Dependency-Updates (Next, better-auth, Sentry, Convex)
status: In Progress
assignee: []
created_date: '2026-12-23T13:34:15Z'
updated_date: '2026-12-23T13:34:15Z'
field_updated_at:
  content: '2026-12-23T13:34:15.830Z'
labels: []
dependencies: []
priority: high
type: chore
workflow_history:
  - at: '2026-12-23T13:34:15Z'
    status: In Progress
  - at: '2026-12-23T13:34:15Z'
    checked: {ac: [1, 2]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Next 16.2.1 und better-auth 1.5.6 haben fuer LemonSpace relevante Luecken (RCE in der Bildoptimierung, Kontouebernahme ueber Passwort-Registrierung plus Magic Link). Gezieltes Update ohne Polar-SDK-Umbau. Spaeter: better-auth 1.7 mit Polar 3, eslint-config-next 16.5, xyflow.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Next, React, Sentry, better-auth und Convex sind aktualisiert; Lint, Typecheck, Tests und Build sind gruen
- [x] #2 Image Optimizer akzeptiert nur noch das eigene Convex-Backend
- [ ] #3 Registrierung, Passwort-Login, Magic Link und Checkout sind im Browser geprueft
- [ ] #4 Convex-Backend ist mit der neuen Version deployt
<!-- AC:END -->
