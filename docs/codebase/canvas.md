# Canvas-Engine

`components/canvas/` ist das Herz der App: eine React-Flow-basierte, bidirektional mit Convex synchronisierte visuelle Arbeitsfläche für Medien, KI-Generierung, Agenten, Transformationen und Layout.

**Stand:** 2026-12-22 (Codezustand Commit `18d05f5`, 2026-06-11)

**Arbeitskontext:** [`components/canvas/CLAUDE.md`](../../components/canvas/CLAUDE.md). Die lokale Doku ist detailliert und führt Node-Taxonomie, Policies und Kernmodule; die vollständige Dateiliste steht hier.

## Architekturfluss

```text
app/(app)/canvas/[canvasId]/page.tsx
  -> components/canvas/canvas-shell.tsx
    -> components/canvas/canvas.tsx
      -> React Flow + Canvas Providers
      -> Convex canvasGraph.get via use-canvas-data.ts
      -> optimistic/local sync via lib/canvas-op-queue.ts
      -> nodeTypes from components/canvas/node-types.ts
```

## Orchestrierung, Shell und Panels

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/canvas.tsx` | Zentrale Orchestrierung: React Flow, Convex-Daten, Provider, Mutations, Event Wiring, Panels. |
| `components/canvas/canvas-shell.tsx` | Client-Layout für Sidebar/Main, Resizing, Auto-Collapse und Rail Mode. |
| `components/canvas/canvas-sidebar.tsx` | Node-Palette und Sidebar-UI. |
| `components/canvas/canvas-toolbar.tsx` | Schwebende Toolbar: Node hinzufügen, Werkzeuge Auswahl/Hand/Schere, Auto-Layout-Menü (rechts/unten), Favoriten-Filter, Kommentar hinzufügen, Undo/Redo, Node-Suche, Canvas-Name und Credit-Anzeige. |
| `components/canvas/canvas-zoom-controls.tsx` | `CanvasZoomSliderControls`: React-Flow-Panel mit Zoom-Slider, Zoom-In/-Out, „100 %" und Fit-View. |
| `components/canvas/canvas-node-search.tsx` | Node-Suche (`CanvasNodeSearchButton`) über Label/Datenfelder; fokussiert und selektiert den gewählten Node per `fitView`. |
| `components/canvas/collapsed-node-edit-drawer.tsx` | Seiten-Drawer, der persistierte editierbare Daten eingeklappter Nodes bearbeitbar macht, ohne die volle Node-Chrome zu mounten. |
| `components/canvas/collapsed-node-drawer-toolbar-context.tsx` | Kleiner Context für die aktive Toolbar-Node-ID zwischen Collapsed-Drawer und `BaseNodeWrapper`. |
| `components/canvas/canvas-app-menu.tsx` | App-Menü für Rename, Delete, Theme und Canvas-Aktionen. |
| `components/canvas/canvas-user-menu.tsx` | User-/Account-Menü im Canvas-Kontext. |
| `components/canvas/canvas-command-palette.tsx` | Cmd+K Palette für Node-/Canvas-Aktionen. |
| `components/canvas/canvas-selection-toolbar.tsx` | Kontexttoolbar für selektierte Nodes. |
| `components/canvas/canvas-node-template-picker.tsx` | UI zum Einfügen vordefinierter Node-Templates. |
| `components/canvas/credit-display.tsx` | Credit-Balance-Anzeige im Canvas. |
| `components/canvas/asset-browser-panel.tsx` | Freepik-/Asset-Browser Panel. |
| `components/canvas/video-browser-panel.tsx` | Video-Browser Panel, u. a. Pexels-Videos. |
| `components/canvas/connection-banner.tsx` | Offline-/Connection-Loss-Hinweis. |

## Connections, Handles und Edges

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/canvas-handle.tsx` | Gemeinsamer Wrapper um React-Flow Handles mit LemonSpace-Datenattributen, Glow und Magnet-Zuständen. |
| `components/canvas/repeating-input-handles.tsx` | Rendert dynamische, progressiv wachsende Input-Handles (z. B. Mixer `layer-in`…`layer-in-8`, Prompt-, Agent-, AI-Text-Inputs) auf Basis von `lib/canvas-repeating-input-handles.ts`; ruft `useUpdateNodeInternals` bei Änderungen. |
| `components/canvas/custom-connection-line.tsx` | Custom Connection Line während Connect-/Reconnect-Drags. |
| `components/canvas/canvas-connection-drop-menu.tsx` | Kontextmenü beim Loslassen einer Verbindung ohne Ziel. |
| `components/canvas/canvas-connection-drop-menu-actions.ts` | Pure Actions für Drop-Menü-Entscheidungen. |
| `components/canvas/canvas-connection-validation.ts` | Clientseitige Connection-Policy-Helfer. |
| `components/canvas/canvas-connection-magnetism.ts` | Pure Resolver für Handle-Proximity, Snap und Glow. |
| `components/canvas/canvas-connection-magnetism-context.tsx` | Transienter Client-State für aktives Magnet-Target. |
| `components/canvas/canvas-connection-drop-target.ts` | Ermittelt Drop Targets für Connections. |
| `components/canvas/canvas-connection-auto-split.ts` | Automatisches Splitten/Einfügen bei Connection-Drops. |
| `components/canvas/canvas-edge-intersection-split.ts` | Edge-Splitting anhand geometrischer Schnittpunkte. |
| `components/canvas/canvas-reconnect.ts` | Edge-Reconnect Lifecycle. |
| `components/canvas/use-canvas-connections.ts` | Hook für Verbindungserstellung, Validierung und Reconnect-Fallbacks. |
| `components/canvas/use-canvas-edge-types.tsx` | Edge-Type-Konfiguration für React Flow. |
| `components/canvas/use-canvas-edge-insertions.ts` | Automatische Edge-Insertions bei Node-Erstellung. |
| `components/canvas/edges/default-edge.tsx` | Default Edge Renderer mit Glow-/Akzentverhalten. |

## Daten, Graph, Sync und Persistenz

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/use-canvas-data.ts` | Bündelt Canvas-Graph-Query, Storage-URL-Auflösung und Auth-State. |
| `components/canvas/canvas-graph-query-cache.ts` | Typed Optimistic-Store-Helfer für `canvasGraph.get`. |
| `components/canvas/canvas-graph-context.tsx` | React Context für Graph-Zugriff auf Nodes/Edges. |
| `components/canvas/use-canvas-sync-engine.ts` | Verarbeitet Sync Queue, Online-/Retry-Zustände und Replay. |
| `components/canvas/canvas-sync-context.tsx` | Context für Sync Engine und Queue-Zustand. |
| `components/canvas/canvas-sync-queue-flusher.ts` | Flush-Helfer für queued Ops. |
| `components/canvas/canvas-sync-pending-controller.ts` | Verwaltung pending Operationen. |
| `components/canvas/canvas-sync-node-create-actions.ts` | Sync-Actions für Node-Erstellung inkl. ID-Handover. |
| `components/canvas/canvas-sync-optimistic-updates.ts` | Optimistische Updates für Graph/Flow-Zustand. |
| `components/canvas/use-canvas-local-snapshot-persistence.ts` | Local Snapshot Autosave/Recovery. |
| `components/canvas/use-canvas-flow-reconciliation.ts` | Hook für Reconciliation zwischen Convex-Graph und React-Flow-State. |
| `components/canvas/canvas-flow-reconciliation-helpers.ts` | Pure Reconciliation-Helfer. |

## Interaktionen, Layout und Hilfslogik

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/use-canvas-drop.ts` | Drag-and-drop von Dateien, Palette-Items und Templates; registriert Medien/Nodes. |
| `components/canvas/use-canvas-node-interactions.ts` | Drag, Resize, Select, Move und Parent-Interaktionen. |
| `components/canvas/use-canvas-history.ts` | Undo-/History-nahe Canvas-Interaktionsunterstützung. |
| `components/canvas/canvas-delete-handlers.ts` | Delete-Flow inkl. Bridge-Edges nach Node-Löschung. |
| `components/canvas/canvas-scissors.ts` | Scherenmodus für Edge-Cut per Tastatur/Pointer. |
| `components/canvas/canvas-node-change-helpers.ts` | Transformation von Node-Dimensionen und lokalen Änderungen. |
| `components/canvas/canvas-node-resize-persistence.ts` | Persistiert Node-Resize-Ergebnisse. |
| `components/canvas/canvas-node-size-helpers.ts` | Pure Sizing-Helfer: Resize-Configs pro Node-Typ, statische/inhaltsabhängige Mindestgrößen, Clamp/Grow auf Minimum. |
| `components/canvas/canvas-dagre-layout.ts` | Pure Dagre-Auto-Layout (`computeCanvasDagreLayout`, Richtung `LR`/`TB`), isoliert von React-Flow-State, Sync und History. |
| `components/canvas/canvas-node-parent-changes.ts` | Parent-Change-Aufbereitung für Gruppen/Frames. |
| `components/canvas/canvas-node-group-drop-target.ts` | Drop Target Detection für Gruppen/Frames. |
| `components/canvas/use-canvas-grouping-mutations.ts` | Gruppierungs-/Ungrouping-Mutations. |
| `components/canvas/canvas-grouping-helpers.ts` | Pure Helfer für Parent-/Group-Logik. |
| `components/canvas/canvas-toolbar-placement.ts` | Toolbar-Positionierung. |
| `components/canvas/canvas-placement-context.tsx` | Kontext für Drag-/Drop-Platzierung. |
| `components/canvas/canvas-presets-context.tsx` | Shared Preset Provider; verhindert mehrfaches `presets.list` in Adjustment Nodes. |
| `components/canvas/canvas-favorites-visibility.ts` | Persistenz/Sichtbarkeit von Node-Favoriten. |
| `components/canvas/canvas-generation-failures.ts` | Error Tracking und Toast-Schwellen für AI-Generierungen. |
| `components/canvas/canvas-media-utils.ts` | Media-Helfer wie Dimensionsermittlung. |
| `components/canvas/use-zoom-aware-preview-quality.ts` | Hooks `useZoomAwarePreviewQuality`/`useZoomAwarePreviewUrl`: wählen je nach Viewport-Zoom Preview- oder Full-Quality-Quellen (nur Canvas-Darstellung, kein Einfluss auf Render/Upload). |
| `components/canvas/canvas-debug.ts` | Development-only Canvas-Diagnose-Logging (`logCanvasDebug`), schließt `group`/`comment`/`note` aus. |
| `components/canvas/frame-jpeg-export.ts` | Clientseitiger Frame-JPEG-Export via DOM Screenshot. |
| `components/canvas/canvas-helpers.ts` | Breite Utility-Schicht: Optimistic IDs, Node Merge, Compare Resolution, Edge/Hit Helpers. |
| `components/canvas/node-types.ts` | React-Flow Node-Type Registry. |

## Node-Komponenten

### Shared Node-Infrastruktur

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/nodes/base-node-wrapper.tsx` | Gemeinsame Node-Chrome, Status, Resize-Controls, Collapsed-Darstellung und Action-Row. |
| `components/canvas/nodes/node-action-row.tsx` | Node-Aktionsleiste (floating oder im Drawer): Collapse/Expand, Bypass-Toggle (Aus-/Einblenden), Favorit, Duplizieren, Löschen plus node-spezifische Aktionen. |
| `components/canvas/nodes/node-error-boundary.tsx` | Node-level Error Boundary. |
| `components/canvas/nodes/use-node-local-data.ts` | Lokaler optimistischer Node-Data-State. |
| `components/canvas/nodes/canvas-ai-model-selector.tsx` | Canvas-Adapter für den geteilten AI-Model-Selector (Bild, Video, AI-Text, Agent); Modell-Registries bleiben Source of Truth. |
| `components/canvas/nodes/media-backlight.tsx` | `MediaBacklight`: optionaler geblurrter Halo aus dem Medieninhalt selbst (mit leichtem Teal-Schatten) hinter Medien-Previews. |
| `components/canvas/nodes/transparency-background.ts` | Geteilter Schachbrett-Style (`TRANSPARENCY_CHECKERBOARD_STYLE`) für transparente Previews. |

### Source- und Media-Nodes

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/nodes/image-node.tsx` | Bildquelle/Upload-/Storage-Anzeige. |
| `components/canvas/nodes/text-node.tsx` | Text-Node. |
| `components/canvas/nodes/text-node-richtext.ts` | Rich-Text-Normalisierung für Text Nodes. |
| `components/canvas/nodes/rich-text-card.tsx` | Rich-Text-Kartenoberfläche. |
| `components/canvas/nodes/editor-js-text-editor.tsx` | Editor.js-basierter Texteditor. |
| `components/canvas/nodes/video-node.tsx` | Video-Source-Node. |
| `components/canvas/nodes/asset-node.tsx` | Externe/Freepik Asset-Quelle. |
| `components/canvas/nodes/asset-video-node.tsx` | Asset-Video-Variante. |
| `components/canvas/nodes/note-node.tsx` | Notiz-/Annotation-Node. |

### KI- und Agent-Nodes

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/nodes/prompt-node.tsx` | Prompt-Steuernode für AI Image Generation. |
| `components/canvas/nodes/ai-image-node.tsx` | System-Output-Node für generierte Bilder. |
| `components/canvas/nodes/video-prompt-node.tsx` | Prompt-/Model-/Duration-Steuerung für AI Video Generation. |
| `components/canvas/nodes/ai-video-node.tsx` | System-Output-Node für Freepik/AI Videos. |
| `components/canvas/nodes/ai-text-node.tsx` | AI Text Steuer-/Output-UI. |
| `components/canvas/nodes/ai-text-output-node.tsx` | Strukturierte AI-Text-Ausgabe. |
| `components/canvas/nodes/agent-node.tsx` | Agent-Orchestrierungsnode. |
| `components/canvas/nodes/agent-output-node.tsx` | Persistierte strukturierte Agent-Outputs. |
| `components/canvas/nodes/instagram-post-mockup-node.tsx` | Abgeleitete Instagram-Post-Vorschau aus Graph-Bindings (Visual, Caption, Hashtags, CTA, Alt-Text, Visual-Prompt; Render-/Crop-Live-Preview) inkl. reiner Demo-„Senden"-Simulation ohne Serveraufruf. |
| `components/canvas/nodes/render-reference-materialization.ts` | Lädt die aktuelle Render-Preview in Convex Storage hoch, damit Prompt-/AI-Text-Runs exakt den sichtbaren Render-Zustand als Referenz nutzen. |

### Layout, Compare und Control

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/nodes/group-node.tsx` | Gruppen-/Container-Node. |
| `components/canvas/nodes/frame-node.tsx` | Frame/Artboard Node mit Exportdimensionen. |
| `components/canvas/nodes/compare-node.tsx` | Vergleichsnode mit Slider/Handles. |
| `components/canvas/nodes/compare-surface.tsx` | Vergleichsoberfläche und Preview-Rendering. |
| `components/canvas/nodes/comment-node.tsx` | Kommentar-Node mit Offen/Erledigt-Status, Antworten und Löschen von Replies. |
| `components/canvas/nodes/comment-node-data.ts` | Datenvertrag und Normalisierung für Comment Nodes (Text-/Mention-Tokens, Replies, `resolved`). |
| `components/canvas/nodes/mixer-node.tsx` | Mixer V2 („Merge layers"): bis zu acht Layer-Inputs (`layer-in`…`layer-in-8`) mit Fabric-Editor und Layer-Controls; Legacy-Modus `base`/`overlay` bleibt unterstützt. |
| `components/canvas/nodes/mixer-fabric-editor.tsx` | FabricJS-basierte Editor-Oberfläche für Mixer-V2-Layer (zoom-aware Retina-Skalierung, Layer-Transform); persistiertes Layer-Modell bleibt Fabric-frei. |
| `components/canvas/nodes/mixer-types.ts` | Mixer-spezifische Typen. |
| `components/canvas/nodes/mixer-preview.tsx` | DOM/CSS Mixer Preview für den Legacy-Modus `base`/`overlay`. |
| `components/canvas/nodes/mixer-controls.tsx` | Mixer Controls für den Legacy-Modus. |
| `components/canvas/nodes/mixer-overlay-resize-handles.tsx` | Resize Handles für Overlay Frame (Legacy-Modus). |
| `components/canvas/nodes/mixer-diagnostics.ts` | Diagnostics für Mixer-Zustände. |
| `components/canvas/nodes/use-mixer-preview-size.ts` | Preview-Size-Hook. |
| `components/canvas/nodes/use-mixer-interaction.ts` | Mixer Pointer-/Resize-/Framing-Interaktion (Legacy-Overlay). |

### Image Transform und Adjustments

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/nodes/image-transform-node.tsx` | Gemeinsame Shell für transformierende Bild-Nodes. |
| `components/canvas/nodes/image-transform-node-types.ts` | Typen für Image-Transform Nodes. |
| `components/canvas/nodes/image-transform-operation-config.ts` | Operation-Konfiguration für Transform-Nodes. |
| `components/canvas/nodes/image-transform-operation-controls.tsx` | Operation Controls. |
| `components/canvas/nodes/image-transform-preview-utils.ts` | Preview-Helfer für Transform-Nodes. |
| `components/canvas/nodes/use-image-transform-runner.ts` | Startet/überwacht Transform-Jobs; legt Output-Nodes an (`bg-remove` → `bg-remove-output`, sonst `image`). |
| `components/canvas/nodes/image-transform-input-materialization.ts` | Materialisiert die Input-Pipeline eines Transform-Nodes nach Convex Storage, damit Remote-Provider exakt den im Canvas sichtbaren Bildzustand erhalten. |
| `components/canvas/nodes/bg-remove-node.tsx` | Background Removal Node (Steuernode; Reruns laufen hierüber). |
| `components/canvas/nodes/bg-remove-output-node.tsx` | System-Output-Node für Freepik Background Removal: bildartig, zoom-aware Preview, nicht uploadbar. |
| `components/canvas/nodes/upscale-node.tsx` | Upscale Node. |
| `components/canvas/nodes/style-transfer-node.tsx` | Style Transfer Node. |
| `components/canvas/nodes/face-restore-node.tsx` | Face Restore Node. |
| `components/canvas/nodes/change-camera-node.tsx` | Change Camera Node. |
| `components/canvas/nodes/change-camera-stage.tsx` | Stage/Preview für Change Camera. |
| `components/canvas/nodes/crop-node.tsx` | Crop Node und Crop Preview. |
| `components/canvas/nodes/adjustment-node-shell.tsx` | Gemeinsame Shell für Adjustment Nodes. |
| `components/canvas/nodes/adjustment-controls.tsx` | Shared Adjustment Controls. |
| `components/canvas/nodes/adjustment-preview.tsx` | Shared Adjustment Preview. |
| `components/canvas/nodes/curves-node.tsx` | Curves Adjustment Node. |
| `components/canvas/nodes/color-adjust-node.tsx` | Color Adjustment Node. |
| `components/canvas/nodes/light-adjust-node.tsx` | Light Adjustment Node. |
| `components/canvas/nodes/detail-adjust-node.tsx` | Detail Adjustment Node. |
| `components/canvas/nodes/mask-node.tsx` | Mask Node (Kategorie image-edit) mit Modi Brush, Linear-/Radial-Gradient, Luminosity- und Color-Range; Datenvertrag in `lib/image-pipeline/mask-node-data.ts`, Persistenz über die Sync-Queue. |

### Render Node

| Datei | Verantwortung |
|-------|---------------|
| `components/canvas/nodes/render-node.tsx` | Render-/Bake-Node für Pipelines und Mixer-Kompositionen. |
| `components/canvas/nodes/render-node-ui.tsx` | Präsentationsschicht des Render Nodes. |
| `components/canvas/nodes/render-node-state.ts` | Pure Render-Node-State-Transformationen. |
| `components/canvas/nodes/use-render-node-preview.ts` | Preview-Hook für Render Node. |
| `components/canvas/nodes/use-render-node-rendering.ts` | Render-/Upload-Laufzeitlogik. |

## Canvas Tests

`components/canvas/__tests__/` enthält komponentennahe Tests für Sidebar, Toolbar, Handles, Connection Drop Menus, Reconciliation, Grouping, Mixer, Nodes und Hook-Verhalten, inzwischen auch für Dagre-Layout, Node-Suche, Zoom-Controls, Collapsed-Edit-Drawer, Media-Backlight sowie Comment-, Crop- und Render-Nodes. Die ausführliche Testlandkarte steht in [`tests.md`](tests.md).

## Wartungshinweise

- `canvas.tsx` ist weiterhin die zentrale Orchestrierungsdatei; neue Logik nach Möglichkeit in fokussierte Helper/Hooks extrahieren.
- `CanvasPresetsProvider` ist die zentrale Quelle für Adjustment Presets; Adjustment Nodes dürfen keine eigenen `presets.list` Queries feuern.
- Connection-Verhalten muss mit `lib/canvas-connection-policy.ts` und Convex `edges.ts` synchron bleiben.
- Optimistic IDs und Queue-Replay müssen über `lib/canvas-op-queue.ts` und die Canvas-Sync-Module konsistent bleiben.
- Progressive Input-Handles (Mixer, Prompt, Agent, AI-Text) werden zentral in `lib/canvas-repeating-input-handles.ts` konfiguriert und über `repeating-input-handles.tsx` gerendert; Slot-Limits müssen mit der Connection-Policy übereinstimmen.
- Zoom-aware Previews (`use-zoom-aware-preview-quality.ts`, Mixer-Fabric-Editor) betreffen nur die Canvas-Darstellung, nie Render-Bake oder Storage-Uploads.
