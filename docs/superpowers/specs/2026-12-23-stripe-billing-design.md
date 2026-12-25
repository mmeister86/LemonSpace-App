# Billing mit Stripe statt Polar

## Ziel
Polar hat LemonSpace abgelehnt, weil KI-Generierungen gegen deren Bedingungen verstoßen. Abos und Credit-Pakete laufen künftig über Stripe Managed Payments. Zahlende Kunden gibt es noch nicht, eine Datenmigration entfällt.

## Regeln
- Credits entstehen nur aus verifizierten Webhooks, pro Zahlung genau einmal.
- Preis und Credits bestimmt der Server aus `lib/billing-products.ts`, nie der Client.
- Ein User hat höchstens ein Abo. Upgrades gelten sofort, Downgrades und Kündigungen zum Periodenende.
- Ein Upgrade verrechnet ungenutzte Zeit bei Geld und Credits gleichermaßen.
- Erstattungen ziehen Credits anteilig ab. Das Guthaben fällt nicht unter 0, reservierte Credits bleiben unberührt.
- Eine Erstattung beendet das Abo nicht. Das muss in Stripe extra gekündigt werden.
- Ohne `STRIPE_SECRET_KEY` und `STRIPE_WEBHOOK_SECRET` sind Käufe deaktiviert.

## Geprüfte Wege
1. **`@better-auth/stripe`**: schickt `customer_update`, das Managed Payments verbietet, und deckt Top-ups nicht ab.
2. **`@convex-dev/stripe` (gewählt)**: liefert Checkout, Kunden, Signaturprüfung und Ereignis-Deduplizierung. `managed_payments` lässt sich durchreichen.
3. **Eigene Anbindung**: möglich, hätte aber Vorhandenes nachgebaut.

## Ablauf
`createCheckout` öffnet den Stripe-Checkout oder, bei bestehendem Abo, die Bestätigung des Planwechsels im Portal. Danach verarbeitet `/stripe/webhook` in `convex/stripe_webhooks.ts`:

| Ereignis | Wirkung |
|---|---|
| `customer.subscription.*` | Plan und Laufzeit aus dem aktuellen Stripe-Stand übernehmen |
| `invoice.paid` | Plan-Credits buchen |
| `checkout.session.completed`, `…async_payment_succeeded` | Top-up buchen, sobald bezahlt |
| `charge.refunded`, `refund.updated`, `refund.failed` | Erstattungsstand abgleichen |

## Nicht enthalten
Automatische Reaktion auf Zahlungsanfechtungen, Jahresabos, eigene Rechnungen.
