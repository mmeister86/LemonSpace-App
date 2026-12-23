---
id: TASK-098
title: 'Performance-Audit: Fixes aus statischem Scan umsetzen'
status: Done
assignee: []
created_date: '2026-12-23T09:01:48Z'
updated_date: '2026-12-23T11:56:31Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Umsetzung der Befunde aus dem Performance-Audit vom 2026-12-23 auf Branch perf/audit-fixes. Plan: docs/superpowers/plans/2026-12-23-performance-audit-fixes.md (18 Aufgaben: Canvas-Identitaet/Subscriptions, Bild-Pipeline, Convex-Reads, Rate-Limit, Ladezustände).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Alle 18 Plan-Aufgaben umgesetzt und reviewt
- [x] #2 Tests, Typecheck und Lint gruen
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Branch perf/audit-fixes: 19 Tasks umgesetzt und geprüft (Tests 188 Dateien/1223, tsc, lint, sauberer Build). Offen: Undo direkt nach Slider-Änderung (250-ms-Fenster); Merge/PR steht aus.

Abschluss 2026-12-23: per PR #3 in master gemergt (Merge-Commit 05dc984); CI gruen (1225 Tests, tsc, lint, build), Deploy ueber Coolify-Webhook ausgeloest. Undo-Fall per Flush beim Loslassen nachgezogen (8943a3e), nicht im Browser handgetestet. Nicht umgesetzte Audit-Punkte siehe PR-Beschreibung (Known gaps).
<!-- SECTION:NOTES:END -->
