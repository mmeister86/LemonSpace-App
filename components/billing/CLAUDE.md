# components/billing/ — Billing & Subscription UI

UI-Komponenten für Credit-Anzeige, Subscription-Management und Top-Up.

---

## Dateien

| Datei | Zweck |
|-------|-------|
| `pricing-cards.tsx` | Tier-Vergleich (Free / Starter / Pro / Max) |
| `manage-subscription.tsx` | Aktuelle Subscription verwalten (Upgrade, Kündigung) |
| `topup-panel.tsx` | Credit-Nachkauf-UI (fixe Pakete + Custom-Betrag) |

---

## Tier-Struktur

Tiers und ihre Credit-Mengen sind in `convex/credits.ts → TIER_CONFIG` definiert. Die Billing-UI liest diese Werte über Convex-Queries — keine doppelte Konfiguration hier.

```
Free:    50 Cr/Monat  (€0)
Starter: 400 Cr/Monat (€8)
Pro:     3.300 Cr/Monat (€59)
Max:     6.700 Cr/Monat (€119)
```

**1 Credit = €0,01** — Diese Umrechnung überall konsistent verwenden.

---

## Payment-Integration

**Stripe** ist der Payment-Provider, mit Managed Payments als Merchant of Record (inkl. Umsatzsteuer). Die Komponenten nutzen `hooks/use-billing-redirect.ts`, das `api.billing.createCheckout` bzw. `api.billing.createPortalSession` aufruft und zu Stripe weiterleitet. Webhooks landen in `convex/http.ts` → `convex/stripe_webhooks.ts` → `convex/billing.ts`.

Fehlt die Stripe-Konfiguration, liefert `api.billing.getConfig` `checkoutEnabled: false` und alle Kauf-Buttons sind deaktiviert.

---

## Credit-Balance im Dashboard

Die Credit-Balance wird auch in `components/dashboard/credit-overview.tsx` angezeigt. Beide Komponenten nutzen dieselbe Convex-Query (`api.credits.getBalance`).

---

## Konventionen

- Tier-Wechsel immer über Stripe (kein direktes Schreiben in `subscriptions`-Tabelle)
- Credit-Nachkauf immer über `createCheckout`; `credits.topUp` ist deaktiviert
- Monatliches Top-Up-Limit pro Tier beachten (siehe `TIER_CONFIG.topUpLimit`)

---

## Features

### Pricing Cards

Zeigt alle verfügbaren Tiers mit:
- Beschreibung
- Credits pro Monat
- Preise (Euro)
- Feature-Checkmarks
- Aktives Tier hervorheben

### Manage Subscription

UI für:
- Aktuelles Tier anzeigen
- Upgrade zum nächsthöheren Tier
- Abonnement verwalten (Stornierung, Abo verwalten)
- Webhook-Feedback-Feedback

### Top-Up Panel

Bietet:
- Feste Pakete (z.B. 100 Credits, 500 Credits)
- Custom-Betrag
- Bonus-Staffel-Berechnung (`topup-calculator.ts`)
- Direkter Checkout über Stripe

---

## Best Practices

1. **UI-Updates**: Änderungen an Tiers/Kosten immer in `convex/credits.ts` zuerst ändern, dann in UI-Dateien anpassen
2. **Mock-Mode**: Für Development kann `ALLOW_TEST_CREDIT_GRANT=true` verwendet werden, um Test-Credits zu generieren
3. **Error Handling**: Webhook-Fehler und Payment-Fehler müssen im Dashboard transparent dargestellt werden
4. **Audit Trail**: Alle Credit-Transaktionen (subscriptions, topups, usage) müssen im Backend persistiert werden
