---
id: TASK-098
title: 'Performance-Audit: Fixes aus statischem Scan umsetzen'
status: In Progress
assignee: []
created_date: '2026-12-23T09:01:48Z'
updated_date: '2026-12-23T10:47:17Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Umsetzung der Befunde aus dem Performance-Audit vom 2026-12-23 auf Branch perf/audit-fixes. Plan: docs/superpowers/plans/2026-12-23-performance-audit-fixes.md (18 Aufgaben: Canvas-Identitaet/Subscriptions, Bild-Pipeline, Convex-Reads, Rate-Limit, Ladezustände).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Alle 18 Plan-Aufgaben umgesetzt und reviewt
- [ ] #2 Tests, Typecheck und Lint gruen
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Branch perf/audit-fixes: 19 Tasks umgesetzt und geprüft (Tests 188 Dateien/1223, tsc, lint, sauberer Build). Offen: Undo direkt nach Slider-Änderung (250-ms-Fenster); Merge/PR steht aus.
<!-- SECTION:NOTES:END -->
