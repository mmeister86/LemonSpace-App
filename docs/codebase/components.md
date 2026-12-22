# Components außerhalb der Canvas-Engine

Diese Seite dokumentiert `components/` außerhalb von `components/canvas/`. Die Canvas-Engine steht separat in [`canvas.md`](canvas.md).

## Auth Components

| Datei | Verantwortung |
|-------|---------------|
| `components/auth/auth-page.tsx` | Auth-Seitenlayout für Sign-in/-up: Branding, Container, visuelle Struktur. |
| `components/auth/auth-page-content.ts` | Pure Content-/Copy-Konfiguration für Auth-Seiten; testbar ohne React. |

## Top-Level Components

| Datei | Verantwortung |
|-------|---------------|
| `components/providers.tsx` | Client-Provider-Stacks: `RootProviders` (Theme, `next-intl`), `AppProviders` (Convex/Better-Auth, Sentry-User-Sync, `OnboardingProvider`, Toaster) und `AuthViewProviders`. |
| `components/init-user.tsx` | Ruft nach Login einmalig `api.credits.initBalance` auf und zeigt beim ersten Setup einen Toast. |
| `components/locale-switcher.tsx` | DE/EN-Umschalter über `NEXT_LOCALE`-Cookie und `router.refresh()`; aktuell ohne Importeur. |
| `components/node-search.tsx` | React-Flow Node-Suche (`NodeSearch`, `NodeSearchDialog`) auf Basis von `components/ui/command`: filtert Nodes per Label, selektiert und fittet den Treffer; genutzt von `components/canvas/canvas-node-search.tsx`. |
| `components/zoom-slider.tsx` | React-Flow Zoom-Panel mit Slider, Zoom-In/-Out und Fit-View; aktuell ohne Importeur (Canvas nutzt `canvas-zoom-controls.tsx`). |
| `components/kibo-ui/comparison/index.tsx` | Kibo-UI Vorher/Nachher-Vergleich (`Comparison`, `ComparisonItem`, `ComparisonHandle`) mit Motion-gesteuertem Slider; genutzt vom Compare-Node. |

## Onboarding Components

| Datei | Verantwortung |
|-------|---------------|
| `components/onboarding/onboarding-provider.tsx` | `OnboardingProvider` und `useOnboardingActions`: führt NextStep-Touren (`dashboardTour`, `canvasTour`) aus, merged lokalen und Convex-Zustand (`api.onboarding.*`), startet die Dashboard-Tour automatisch und die Canvas-Tour nach vorgemerktem Workspace-Erstellen, schreibt Fortschritt und Milestones. |
| `components/onboarding/onboarding-card.tsx` | Karten-UI für NextStep-Tourschritte mit Fortschritt, Zurück/Weiter und Schließen. |
| `components/onboarding/onboarding-help-button.tsx` | Fixierter Hilfe-Button, der je nach Route die Canvas- oder Dashboard-Tour neu startet. |

## Dashboard Components

**Arbeitskontext:** [`components/dashboard/CLAUDE.md`](../../components/dashboard/CLAUDE.md). Das lokale Dokument nennt nicht alle neueren Section-/Media-Preview-Dateien.

| Datei | Verantwortung |
|-------|---------------|
| `components/dashboard/dashboard-page-sections.tsx` | Zusammengesetzte Dashboard-Sektionen: Header, Credits, Workspaces, Activity, Media Preview; trägt die `data-onboarding`-Ziele der Dashboard-Tour. |
| `components/dashboard/canvas-card.tsx` | Canvas Card mit Navigation, Rename und Delete Confirm. |
| `components/dashboard/credit-overview.tsx` | Balance-/Monthly-Usage-Übersicht. |
| `components/dashboard/credits-activity-chart.tsx` | Recharts Area Chart via ShadCN Chart Container. |
| `components/dashboard/recent-transactions.tsx` | Liste aktueller Credit-Transaktionen. |

## Billing Components

**Arbeitskontext:** [`components/billing/CLAUDE.md`](../../components/billing/CLAUDE.md). Die aktuelle Implementierung nutzt Polar; ältere Lemon-Squeezy-Bezüge sind Legacy-Kontext.

| Datei | Verantwortung |
|-------|---------------|
| `components/billing/pricing-cards.tsx` | Tier Cards, Current-Plan Highlight und Checkout über `authClient.checkout`. |
| `components/billing/manage-subscription.tsx` | Aktueller Tier-/Statusblock und Polar Customer Portal Link. |
| `components/billing/topup-panel.tsx` | Feste Top-up Pakete aus `TOPUP_PRODUCTS` mit Polar Checkout. |

## Media Components

| Datei | Verantwortung |
|-------|---------------|
| `components/media/media-library-dialog.tsx` | Dialog für Media Library und Auswahl/Einfügen vorhandener Medien. |
| `components/media/media-preview-utils.ts` | Pure Preview-Helfer für Media Items. |

## Agent Components und Agent Specs

**Arbeitskontext:** [`components/agents/CLAUDE.md`](../../components/agents/CLAUDE.md).

| Datei | Verantwortung |
|-------|---------------|
| `components/agents/instagram-post-agent.md` | Spec und Prompt-Quelle des Instagram Post Agent, des einzigen aktiven Agents: Frontmatter plus markierte Segmente (`role`, `style-rules`, `decision-framework`, `channel-notes`) für den Tool-Harness, der editierbare Feld-Nodes und ein Live-Mockup erzeugt. |
| `components/agents/growth-hacker.md` | Growth-Hacker-Spec mit Prompt-Segmenten; nicht in `lib/agent-definitions.ts` registriert und daher nicht kompiliert/aktiv. |
| `components/agents/instagram/ui/instagram-post.tsx` | Instagram Post Preview UI; genutzt von `agent-output-node.tsx` und `instagram-post-mockup-node.tsx`. |
| `components/agents/linkedin/ui/linkedin-post.tsx` | LinkedIn-Post-Preview (Profil, Text, Bild, Reaktionszähler, lokal umschaltbarer Like-Button); aktuell ohne Importeur. |
| `components/agents/twitter/ui/twitter-post.tsx` | X/Twitter-Post-Preview (Profil, Text, Hashtags, Bild, Aktionen); aktuell ohne Importeur. |

Wichtig: `scripts/compile-agent-docs.ts` kompiliert nur die in `lib/agent-definitions.ts` registrierten Agents (aktuell `instagram-post-agent`) und daraus nur markierte `AGENT_PROMPT_SEGMENT`-Blöcke nach `lib/generated/agent-doc-segments.ts`. Runtime liest die generierte TS-Datei, nicht Raw Markdown.

## UI Primitives (`components/ui/`)

**Arbeitskontext:** [`components/ui/CLAUDE.md`](../../components/ui/CLAUDE.md).

Die meisten Dateien sind ShadCN-/Radix-style Copy-Paste-Primitives. Sie sind nicht build-generiert, werden aber wie lokal angepasste Design-System-Bausteine behandelt.

| Datei | Verantwortung |
|-------|---------------|
| `components/ui/avatar.tsx` | Avatar Primitive. |
| `components/ui/badge.tsx` | Badge Primitive. |
| `components/ui/button.tsx` | Button Primitive und Varianten. |
| `components/ui/card.tsx` | Card Primitive. |
| `components/ui/chart.tsx` | Recharts/ShadCN Chart Wrapper. |
| `components/ui/command.tsx` | Command Palette Primitive. |
| `components/ui/dialog.tsx` | Dialog Primitive. |
| `components/ui/drawer.tsx` | Drawer Primitive. |
| `components/ui/dropdown-menu.tsx` | Dropdown Menu Primitive. |
| `components/ui/input.tsx` | Input Primitive. |
| `components/ui/input-group.tsx` | Input Group Primitive. |
| `components/ui/label.tsx` | Label Primitive. |
| `components/ui/menubar.tsx` | Menubar Primitive. |
| `components/ui/progress.tsx` | Progress Primitive. |
| `components/ui/resizable.tsx` | Resizable Panels Primitive; wichtig für Canvas Shell. |
| `components/ui/scroll-area.tsx` | Scroll Area Primitive. |
| `components/ui/select.tsx` | Select Primitive. |
| `components/ui/separator.tsx` | Separator Primitive. |
| `components/ui/slider.tsx` | Slider Primitive. |
| `components/ui/table.tsx` | Table Primitive. |
| `components/ui/tabs.tsx` | Tabs Primitive. |
| `components/ui/textarea.tsx` | Textarea Primitive. |
| `components/ui/convex-prover.tsx` | Projekt-spezifischer Convex/Better-Auth Provider Wrapper; Dateiname wirkt wie ein Tippfehler, Export ist `ConvexClientProvider`. |
| `components/ui/progressive-blur.tsx` | Projekt-spezifische layered CSS Backdrop-Blur-Komponente. |
| `components/ui/tooltip.tsx` | Dünner Radix-Tooltip-Wrapper (`TooltipProvider`, `Tooltip`, `TooltipTrigger`, `TooltipContent`). |
| `components/ui/kbd.tsx` | Kompakte Tastatur-Hinweis-Primitive (`Kbd`). |
| `components/ui/empty.tsx` | Empty-State-Primitive (`Empty`, `EmptyHeader`, `EmptyMedia`, `EmptyTitle`, `EmptyDescription`). |
| `components/ui/command-menu.tsx` | Hexta-kompatible Command-Menu-Fassade über `command`-Primitives; bewusst ohne globale Shortcuts, da der Canvas Cmd/Ctrl+K besitzt; aktuell ohne Importeur. |
| `components/ui/ai-model-selector.tsx` | Lokaler, HextaUI-basierter KI-Modell-Selector mit Suche, Provider-/Feature-Badges und Empty State; Basis von `canvas/nodes/canvas-ai-model-selector.tsx`. |
| `components/ui/ai-run-status.tsx` | KI-Run-Anzeigen: `AiRunStatusPanel` (Phase, Events, Tool Calls), `AiStreamingResponse` und `AiToolCallsSection`; genutzt von Agent- und KI-Text-Nodes. |
| `components/ui/backlight.tsx` | SVG-Blur/Saturate-Filter für einen farbigen Glow hinter Medien; genutzt von `canvas/nodes/media-backlight.tsx`. |

## Wartungshinweise

- ShadCN-Primitives sind lokal kopiert; Änderungen sollten Design Tokens aus `app/globals.css` respektieren.
- Dashboard Child Components sollen möglichst keine separaten Serverdaten-Queries starten; `app/dashboard/page-client.tsx` und `useDashboardSnapshot` bündeln Daten.
- Billing-Komponenten sind Polar-zentriert; Legacy-Lemon-Squeezy-Felder existieren primär für Rückwärtskompatibilität im Backend-Schema.
