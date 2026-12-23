---
id: TASK-100
title: Billing von Polar auf Stripe (Managed Payments) umstellen
status: In Progress
assignee: []
created_date: '2026-12-23T21:19:06Z'
updated_date: '2026-12-23T21:45:18Z'
field_updated_at:
  content: '2026-12-23T21:45:18.602Z'
labels: []
dependencies: []
priority: high
type: feature
workflow_history:
  - at: '2026-12-23T21:19:06Z'
    status: In Progress
  - at: '2026-12-23T21:45:18Z'
    checked: {ac: [3, 4, 5]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Polar hat LemonSpace abgelehnt (KI-Generierung verstoesst gegen deren TOS). Umstieg auf Stripe Managed Payments ueber @convex-dev/stripe. Design: docs/superpowers/specs/2026-12-23-stripe-billing-design.md
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Abo- und Top-up-Checkout laufen ueber Stripe, Credits werden genau einmal nach bestaetigter Zahlung gebucht
- [ ] #2 Planwechsel erzeugt kein zweites Abo; Upgrade sofort, Downgrade und Kuendigung zum Periodenende
- [x] #3 Rueckerstattungen ziehen Credits anteilig ab, nie unter 0
- [x] #4 Ohne Stripe-Konfiguration sind die Kauf-Buttons deaktiviert
- [x] #5 Polar- und Lemon-Squeezy-Code ist entfernt; Lint, Typecheck, Tests und Build sind gruen
- [ ] #6 Kauf, Upgrade, Downgrade, Kuendigung und Erstattung sind in der Stripe-Sandbox geprueft
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lokal im Convex-Container geprueft: Signatur, Top-up-Buchung, doppelte Zustellung, Erstattungsbuchung, Registrierung. Offen: Sandbox-Test (AC 1, 2, 6). Reihenfolge beim Release: zuerst Convex deployen, dann mergen, sonst fehlt der UI api.billing.getConfig.
<!-- SECTION:NOTES:END -->
