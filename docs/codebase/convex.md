# Convex Backend

`convex/` ist das Backend der App: Datenbank-Schema, Realtime Queries, Mutations, Actions, File Storage, Auth, Billing/Credits, Provider-Integrationen und Background Jobs.

**Arbeitskontext:** [`convex/CLAUDE.md`](../../convex/CLAUDE.md). 

## Generiert und ausgeschlossen

Nicht manuell editieren und nicht fachlich file-by-file dokumentieren:

- `convex/_generated/api.d.ts`
- `convex/_generated/api.js`
- `convex/_generated/dataModel.d.ts`
- `convex/_generated/server.d.ts`
- `convex/_generated/server.js`

Diese Dateien werden durch Convex regeneriert.

## Core Schema und Konfiguration

| Datei | Verantwortung |
|-------|---------------|
| `convex/schema.ts` | Canonical Convex Schema für Canvases, Nodes, Edges (inkl. optionalem `kind`: `data`/`provenance`), Mutation Requests, Presets, Media, Credits, Subscriptions, Webhooks, Usage und Settings (inkl. `userSettings.onboarding`). |
| `convex/node_type_validator.ts` | Baut Convex Validatoren aus `lib/canvas-node-types.ts`; muss mit Canvas-Node-Typen synchron bleiben. |
| `convex/convex.config.ts` | Convex App Config; registriert Better-Auth-Komponente. |
| `convex/crons.ts` | Cron-Jobs, aktuell stündliches Cleanup stale Credit Reservations. |

## Auth und Authorization

| Datei | Verantwortung |
|-------|---------------|
| `convex/auth.ts` | Better Auth Setup: E-Mail/Passwort, Magic Links via Resend, Current-User Queries. |
| `convex/auth.config.ts` | Custom JWT Provider Config für Better Auth/Convex. |
| `convex/helpers.ts` | `requireAuth` und `optionalAuth`. |
| `convex/authz_helpers.ts` | Ownership-/Zugriffsassertions für Canvas und Nodes. |
| `convex/http.ts` | HTTP Router für Better-Auth-Routen und Webhook-fähige Endpunkte. |

## Canvas Graph, Nodes und Edges

| Datei | Verantwortung |
|-------|---------------|
| `convex/canvases.ts` | Canvas list/get/create/update/remove/thumbnail. |
| `convex/canvasGraph.ts` | Gebündelte Graph Query und interne Graph Loader; liefert Canvas, Nodes und Edges (inkl. Edge-`kind`) in einem Call. |
| `convex/nodes.ts` | Haupt-API für Node CRUD, Grouping, Edge-Split Create Flows, Move/Resize, Data/Status/Z-Index/Parent Updates, Remove/Batch Remove. |
| `convex/edges.ts` | Edge list/create/remove, Mixer-Layer-Swapping (nur Overlay-Layer, normalisierte `layer-in*`-Handles) und Connection-Policy Enforcement. |
| `convex/batch_validation_utils.ts` | Generische Batch-Ownership-Validierung. |
| `convex/nodes/validation.ts` | Node-spezifische Batch Validation und Connection-Policy Checks. |
| `convex/nodes/write_helpers.ts` | Node-Data Normalisierung, Render-/Adjustment-Validierung, Insert-Helfer und Payload Sizing. |
| `convex/nodes/delete_cleanup.ts` | Edge Cleanup, Child Detach und Node/Group Delete-Helfer. |
| `convex/nodes/grouping.ts` | Parent-/Descendant-Validierung für Groups/Frames. |
| `convex/nodes/idempotency.ts` | Idempotente Node-Erstellung und Replay-Helfer. |
| `convex/node_status_helpers.ts` | Wiederverwendbare Status-/Data-Patch Builder. |

## Storage, Media und Dashboard

| Datei | Verantwortung |
|-------|---------------|
| `convex/storage.ts` | Upload URLs, sichere Batch-URL-Auflösung für Canvas/Media Storage IDs, Registrierung hochgeladener Bild-/Video-Medien. |
| `convex/media.ts` | Media Library: list/upsert/internal upsert, Dedupe, Legacy Node-to-Media Backfill. |
| `convex/dashboard.ts` | Aggregierte Dashboard Snapshot Query und Media-Library Listing. |

## Credits, Billing und Subscriptions

| Datei | Verantwortung |
|-------|---------------|
| `convex/credits.ts` | Tier Config, Balance/Subscription/Activity Queries, Init/Test Grants, Reservation/Commit/Release, Abuse Limits, Cleanup, Subscription/Top-up Mutations. |
| `convex/job_credit_flow.ts` | Gemeinsame Credit-Orchestrierung für async AI Jobs. |
| `convex/billing.ts` | Checkout, Kundenportal und Buchungs-Mutations für Stripe. |
| `convex/stripe_webhooks.ts` | Übersetzt verifizierte Stripe-Events in Buchungen. |
| `convex/billing_utils.ts` | Reine Billing-Regeln (Credits, Erstattungen, Status). |
| `convex/stripe_client.ts` | Stripe-Clients, Env-Flags und Lookups. |
| `convex/stripe_setup.ts` | Wiederholbares Anlegen von Produkten, Preisen, Portal und Webhook. |

## AI, Agenten und Provider-Jobs

| Datei | Verantwortung |
|-------|---------------|
| `convex/ai.ts` | Public Facade, die Image/Text/Video Generation Definitions in Actions/Internal Mutations verdrahtet; enthält auch `prepareTextStream`/`finalizeTextStreamSuccess`/`finalizeTextStreamFailure` für die Streaming-Route `app/api/ai-stream/text`. |
| `convex/ai_image_pipeline.ts` | OpenRouter Image Pipeline: Normalisierung mehrerer Referenzbilder (max. `MAX_AI_IMAGE_REFERENCES`), Retry, Storage, Finalization, Media Archive Insert. |
| `convex/ai_text_pipeline.ts` | Text Generation Pipeline: geplanter Job (`generateText`/`processTextGeneration`) sowie Prepare/Finalize-Definitionen für AI-SDK-Streaming inkl. Credit-Reservation und visueller Referenzen aus verbundenen Bild-Nodes. |
| `convex/ai_video_pipeline.ts` | Freepik async Video Generation, Polling und Finalization. |
| `convex/image_transforms.ts` | Freepik/lokale Transform-Orchestrierung für bg-remove, upscale, style-transfer, face-restore, change-camera. |
| `convex/image_transform_mutations.ts` | Interne Mutations für Transform-Status, Task IDs und Finalization. |
| `convex/provider_polling.ts` | Gemeinsame Polling Delay/Timeout/Retry-Helfer. |
| `convex/openrouter.ts` | OpenRouter Client: Structured Object Generation, Tool-Calling Chat Completions (für den Agent-Harness), Image Model Registry und Image Generation. |
| `convex/ai_errors.ts` | Error-Kategorisierung, Provider-Status-Extraktion und user-facing Messages. |
| `convex/ai_retry.ts` | Retry Wrapper für Image Generation. |
| `convex/ai_node_data.ts` | Safe Node-Data-Record Helper. |
| `convex/ai_utils.ts` | Compatibility Re-export von `assertNodeBelongsToCanvasOrThrow`. |
| `convex/agents.ts` | Agent-Orchestrierung: `runAgent`/`resumeAgent`, Tool-Harness-Lauf (`runToolHarnessAgent`) inkl. Persistenz des Instagram-Post-Pakets, Streaming-Vorbereitung/-Abschluss für `app/api/ai-stream/agent` (`prepareAgentStream`, `finalizeAgentStreamSummary`), Status-/Tool-Trace-Mutations, Scheduling und Credit Flow. Enthält nur noch Convex-registrierte Funktionen (stabile `api.agents.*`/`internal.agents.*`-Pfade); Helfer liegen in den `agent_*.ts`-Modulen. Der Analyze/Execute-Pfad mit Clarifications existiert weiter, wird aber nur für Definitionen ohne `tool-harness`-Runtime gewählt. |
| `convex/agent_run_preparation.ts` | Run-Vorbereitung (aus `agents.ts` ausgelagert): verbundene Kontext-Nodes sammeln (inkl. Instagram-Feld-Whitelist), Agent-Definition/Modell/Tier auflösen, Credits reservieren (`prepareAgentRunOrThrow`). |
| `convex/agent_run_data.ts` | Pure Run-Daten-Helfer: Normalisierung von Clarifications, Execution-Steps und Run-Events, Skeleton-/Completed-Output-Payloads, Fehler-Logging, `completeSuccessfulAgentRun` (Erfolg zuerst, Cleanup-Fehler nur loggen). |
| `convex/agent_schemas.ts` | JSON-Schemas für den Legacy-Analyze/Execute-Pfad (`ANALYZE_SCHEMA`, `buildExecuteSchema`). |
| `convex/agent_internal_api.ts` | Typisierte Sicht auf die von `agents.ts` genutzten `internal.*`-Funktionsreferenzen (`internalApi`), um zirkuläre Typinferenz der generierten API zu vermeiden. |
| `convex/agent_node_helpers.ts` | Helfer für Nodes/Edges, die Agent-Harness-Mutations anlegen: Agent-Node-Lookup mit Canvas-Check, Provenance-Edges, Record-Feldleser, Mockup-Visual-Readiness. |
| `convex/agent_instagram_package.ts` | Legt das Instagram-Post-Paket auf dem Canvas an (Feld-Nodes, optionaler Crop, Mockup, Provenance-Edges, policy-geprüfte Bindings); Handler-Logik von `agents.createInstagramHarnessPostPackage`. |
| `convex/agent_instagram_harness_messages.ts` | Prompt-Aufbau (System-/User-Message aus Prompt-Segmenten) und Final-JSON-Parsing für den Instagram-Harness-Lauf. |
| `convex/agent_instagram_harness.ts` | Pure Tool-Definitionen und Executor für den Instagram-Post-Agent-Harness (`read_connected_context`, `create_instagram_post_package`, max. ein Paket pro Run) sowie Aufbau der Artefakte: Feld-Nodes (Caption, Hashtags, CTA, Alt-Text, Visual Prompt), optionaler 4:5-Crop und Bindings zum Live-Mockup. |

## Provider-Integrationen

| Datei | Verantwortung |
|-------|---------------|
| `convex/freepik.ts` | Public Freepik Facade: Asset Search Action, Video Task Create/Status/Download, Transform Exports. |
| `convex/freepik_client.ts` | Freepik HTTP Client, Endpoint Normalization, Error Mapping und Blob Downloads. |
| `convex/freepik_search.ts` | Freepik Asset Search Args und Request Implementation. |
| `convex/freepik_tasks.ts` | Task-ID Extraction und Status Parsing für Freepik async Jobs. |
| `convex/freepik_transforms.ts` | Freepik Image Transform API Calls und Image Blob Downloads. |
| `convex/pexels.ts` | Pexels Video Search/Popular/Get-by-ID Actions. |

## Settings, Presets und Migrationen

| Datei | Verantwortung |
|-------|---------------|
| `convex/presets.ts` | Adjustment Preset list/save/remove. |
| `convex/users.ts` | User Locale set/get. |
| `convex/onboarding.ts` | Accountweiter Onboarding-Fortschritt in `userSettings.onboarding`: `getState`, `markTourProgress` (Dashboard-/Canvas-Tour, terminale Status bleiben erhalten) und `markMilestone` (erster Workspace, erster Output). |
| `convex/migrations.ts` | Interne Media Archive Backfills und Pexels Video-Node Migration. |

## Wichtige Backend-Flows

### Canvas Graph Sync

`components/canvas/use-canvas-data.ts` konsumiert `api.canvasGraph.get`; Mutations laufen über `nodes.ts`, `edges.ts`, `canvases.ts` und werden clientseitig durch Sync Queue/Optimistic Updates gespiegelt.

### Async AI Jobs

Public Actions in `ai.ts` oder Provider-Facades planen Background Jobs. Pipelines markieren Nodes als `executing`, reservieren optional Credits, speichern Ergebnisse in Convex Storage, schreiben Media-Archive-Einträge und finalisieren Node-Status.

### AI-SDK-Streaming (Text und Agent)

Die Next.js-Routen `app/api/ai-stream/text` und `app/api/ai-stream/agent` rufen zuerst eine Prepare-Action auf (`ai.prepareTextStream` bzw. `agents.prepareAgentStream`), die Auth, Ownership, Modellwahl und Credit-Reservation erledigt. Das eigentliche Streaming läuft im Route Handler über das AI SDK; das Ergebnis wird danach per Finalize-Action zurück in Convex geschrieben.

### Agent-Runs

Einziger aktiver Agent ist der Instagram Post Agent (`lib/agent-definitions.ts`, Runtime `tool-harness`). `agents.ts` plant `runToolHarnessAgent`, das über `lib/agent-harness.ts` eine Tool-Calling-Schleife mit den Tools aus `agent_instagram_harness.ts` ausführt und Feld-Nodes, Crop und Instagram-Mockup auf dem Canvas anlegt.

### Credit Flow

`credits.ts` verwaltet Balance, reserved Credits, Daily Caps und Transactions. `job_credit_flow.ts` bündelt wiederkehrende Reservation/Commit/Release-Logik für Pipelines.

## Wartungshinweise

- Die Connection-Policy liegt in `lib/canvas-connection-policy.ts` und wird von Backend/Frontend gemeinsam respektiert.
- `ai.ts` ist heute eher Facade als alleinige Pipeline-Datei; konkrete Pipelines liegen in `ai_*_pipeline.ts` und `image_transforms.ts`.
- `freepik.ts` ist ebenfalls Facade; HTTP-/Parsing-Details liegen in den Split-Dateien.
- Neue Node-Typen benötigen Sync über `lib/canvas-node-types.ts`, `convex/node_type_validator.ts`, `convex/schema.ts`, Canvas Node Registry und Tests.
