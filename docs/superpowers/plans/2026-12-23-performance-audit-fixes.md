# Performance Audit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the per-frame, per-save and per-server-update work found in the 2026-12-23 static performance audit, plus the unbounded Convex reads and slow-path server calls, without changing user-visible behavior.

**Architecture:** Each task is a local, behavior-preserving change: keep object identity stable where nothing changed, narrow subscriptions to the value actually used, bound reads with index ranges, and bound waits with timeouts. No subsystem is restructured.

**Tech Stack:** Next.js 16.2.1, React 19.2, Convex 1.34, @xyflow/react 12.10, ioredis 5, Vitest 3 + jsdom, pnpm.

**Spec:** None. The audit findings are summarized per task below; this plan is the only written requirement source.

## Global Constraints

- Package manager is `pnpm`. Focused test: `pnpm vitest run <path>`. Full suite: `pnpm vitest run`. Typecheck: `pnpm tsc --noEmit`. Lint: `pnpm eslint <changed files>`.
- Baseline before this plan: 172 test files / 1109 tests passing, 0 TypeScript errors, 0 ESLint errors (3 pre-existing warnings). Every task ends with the full suite passing, 0 TypeScript errors and 0 ESLint errors, and no new warnings in files it touched.
- Every folder has a `CLAUDE.md` that is its single source of truth (`convex/`, `components/canvas/`, `components/dashboard/`, `app/`, `lib/`, `hooks/`). Read the one for each folder you change before editing, and update it in the same commit when your change makes a statement in it wrong.
- This Next.js version has breaking changes. Before writing or changing any Next.js API usage (`app/` files, `next/dynamic`, `loading.tsx`, router), read the relevant guide in `node_modules/next/dist/docs/`.
- No new dependencies. Do not edit `package.json` or `pnpm-lock.yaml`.
- Never edit `convex/_generated/`. Never run `convex dev`, `convex deploy` or `next build`/`next dev`.
- Behavior-preserving: no change to UI copy, layout, persisted data shape or public function names beyond what a task names. UI copy is German.
- When a library API is used that the code does not already use (e.g. `useStore` with an equality function, an ioredis option, `next/dynamic`), verify it in the installed package's type definitions under `node_modules/` first.
- One commit per task, conventional style (`perf(canvas): …`, `perf(convex): …`), ending with the line `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Do not push.
- Do not create or edit Backlog tasks (`.backlog/`); the controller handles tracking.

## Review Focus

- A node unmounts (panned off-screen, drawer closed) while a debounced data save is pending: the latest local data must still be saved once (Task 9).
- A change deep inside nested node data (a mixer layer's opacity inside `layers[]`) arrives from Convex: the node must get a new object and new `data` (Task 3).
- A `batchMoveNodes` op is persisted offline and replayed after reload: it must pass local-persistence validation and run as one mutation (Task 10).
- Redis is unreachable: a rate-limited route must answer as "allowed" within about a second, not hang (Task 17).
- A storage id owned only through `previewStorageId` must still resolve, and an id the user does not own must still be rejected (Task 14).

---

### Task 1: Stable graph projection for the canvas graph context

Audit finding: `canvasGraphNodes`/`canvasGraphEdges` in `components/canvas/canvas.tsx:390-413` are rebuilt whenever React Flow replaces `nodes`/`edges` (every drag frame), so every `useCanvasGraph()` consumer re-renders and re-hashes its pipeline.

**Files:**
- Create: `components/canvas/canvas-graph-projection.ts`
- Modify: `components/canvas/canvas.tsx` (the two `useMemo` blocks at 390-413)
- Test: `components/canvas/__tests__/canvas-graph-projection.test.ts`

**Interfaces:**
- Produces:
  - `projectStableGraphNodes(previous: readonly GraphNodeProjection[], nodes: readonly RFNode[]): GraphNodeProjection[]`
  - `projectStableGraphEdges(previous: readonly GraphEdgeProjection[], edges: readonly RFEdge[]): GraphEdgeProjection[]`
  - `GraphNodeProjection` = `{ id: string; type: string; data: unknown }`, `GraphEdgeProjection` = `{ source; target; sourceHandle?; targetHandle?; kind?; className? }`. If `canvas-graph-context.tsx` already exports equivalent types for the `CanvasGraphProvider` props, reuse those instead of declaring new ones.

- [ ] **Step 1: Write failing tests** in the new test file:
  - `returns the previous array when only position and selection changed` — build nodes, project, then project again from clones with different `position`/`selected` but the same `data` reference; `expect(second).toBe(first)`.
  - `reuses unchanged entries and replaces only the changed one` — change one node's `data` reference; `expect(second).not.toBe(first)`, `expect(second[0]).toBe(first[0])`, `expect(second[1]).not.toBe(first[1])`.
  - `returns a new array when a node is added, removed or reordered`.
  - `maps a missing node type to an empty string`.
  - Same four shapes for edges; edge equality is `source`, `target`, `sourceHandle`, `targetHandle`, `kind`, `className`. `kind` keeps today's derivation: `edge.data?.kind`, else `"provenance"` when `className === "provenance"`, else `undefined`.
- [ ] **Step 2: Run** `pnpm vitest run components/canvas/__tests__/canvas-graph-projection.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** both functions as pure functions (index-wise comparison against `previous`; return `previous` itself when length matches and no entry was replaced).
- [ ] **Step 4: Use them in `canvas.tsx`**: keep the previous projection in a `useRef` per array and compute inside the existing `useMemo` (deps unchanged: `[nodes]` / `[edges]`), storing the result back into the ref.
- [ ] **Step 5: Run** the focused test, then the full suite, typecheck and lint — expect PASS.
- [ ] **Step 6: Commit** `perf(canvas): keep graph context projection stable across drag frames`.

---

### Task 2: History capture must not invalidate the sync context

Audit finding: `capture` in `components/canvas/use-canvas-history.ts:328-341` calls `setFuture([])` with a fresh array on every capture. That changes `redo`, the memoized hook result, all ten `run…WithHistory` callbacks in `canvas.tsx:200-285` (they depend on the whole `canvasHistory` object), the sync context value, and finally re-creates a `ResizeObserver` and `MutationObserver` in every `BaseNodeWrapper`.

**Files:**
- Modify: `components/canvas/use-canvas-history.ts`
- Modify: `components/canvas/canvas.tsx` (callbacks at 200-285 and any other `useCallback`/`useMemo` that lists `canvasHistory` but only calls `.capture()`)
- Modify: `components/canvas/nodes/base-node-wrapper.tsx` (`measureAndGrowNode`, around 380-420)
- Test: `tests/use-canvas-history.test.ts`, `components/canvas/__tests__/base-node-wrapper.test.tsx`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: no signature changes. `useCanvasHistory()` keeps returning `{ canUndo, canRedo, capture, undo, redo, isRestoring }`.

- [ ] **Step 1: Write failing tests**
  - In `tests/use-canvas-history.test.ts`: `keeps redo and the hook result identity when capture finds no change` — render the hook, call `capture()` once (state settles), record `result.current` and `result.current.redo`, call `capture()` again with the same graph; expect both identities unchanged (`toBe`).
  - Same file: `keeps redo identity across a capture that pushes a new snapshot while the future stack is empty`.
  - In `base-node-wrapper.test.tsx`: `does not recreate observers when queueNodeResize changes identity` — count `ResizeObserver` constructions (stub the global the way the file already does, or add a counting stub), re-render with a sync context whose `queueNodeResize` is a new function; expect the construction count unchanged.
- [ ] **Step 2: Run** both files — expect the new tests to FAIL.
- [ ] **Step 3: Implement**
  - `use-canvas-history.ts`: `setFuture((current) => (current.length === 0 ? current : []))`.
  - `canvas.tsx`: `const captureHistory = canvasHistory.capture;` and use `captureHistory` in bodies and dependency arrays wherever only `.capture()` is called. Leave dependencies on `canvasHistory` where other members are read.
  - `base-node-wrapper.tsx`: hold `queueNodeResize` in a ref updated every render; `measureAndGrowNode` reads the ref and drops `queueNodeResize` from its dependency array.
- [ ] **Step 4: Run** the focused tests, then full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(canvas): keep history capture from invalidating every node`.

---

### Task 3: Preserve node and edge identity when a Convex update changes nothing

Audit finding: `mergeNodesPreservingLocalState` in `components/canvas/canvas-helpers.ts:1273-1278` returns `{ ...previousNode, style }` even for unchanged nodes, and compares `data` only shallowly, so nodes with nested data always count as changed. `reconcileCanvasFlowEdges` in `components/canvas/canvas-flow-reconciliation-helpers.ts:181-191` maps every edge to a new object. React Flow then re-renders every node and edge on every server tick.

**Files:**
- Modify: `components/canvas/canvas-helpers.ts` (`mergeNodesPreservingLocalState` and, if needed, `projectCollapsedNodeDimensions`)
- Modify: `components/canvas/canvas-flow-reconciliation-helpers.ts` (`reconcileCanvasFlowEdges`)
- Create (only if no deep-equality helper exists; `grep -rn "deepEqual\|isDeepEqual" lib components` found none): `lib/json-deep-equal.ts` exporting `isJsonDeepEqual(a: unknown, b: unknown): boolean`
- Test: `components/canvas/__tests__/canvas-helpers.test.ts`, `components/canvas/__tests__/canvas-flow-reconciliation-helpers.test.ts`, `tests/lib/json-deep-equal.test.ts`

**Interfaces:**
- Produces: `isJsonDeepEqual(a: unknown, b: unknown): boolean` — structural equality for JSON-like values (primitives, arrays, plain objects; key order irrelevant; `undefined` property equals missing property; `NaN` equals `NaN`).

- [ ] **Step 1: Write failing tests**
  - `json-deep-equal.test.ts`: equal nested objects with different key order → `true`; arrays differing in one nested value → `false`; `{ a: undefined }` vs `{}` → `true`; different array lengths → `false`; `null` vs `{}` → `false`.
  - `canvas-helpers.test.ts`: `returns the previous node object when the incoming node is structurally equal` (`expect(result[0]).toBe(previousNodes[0])`), including a node whose `data` holds a nested array delivered as a fresh but equal object.
  - Same file: `returns a new node with new data when a nested data value changed` (a mixer-like `layers[0].opacity` change) — `not.toBe`, and `result[0].data` deep-equals the incoming data.
  - Same file: `returns a new node when only style width changed`.
  - `canvas-flow-reconciliation-helpers.test.ts`: `returns previous edge objects when nothing about them changed` and `returns a new edge object when its style value changed`. Use whatever "previous edges" input the function already receives; if it receives none, add an optional `previousEdges` parameter and pass the current flow edges from its caller in `use-canvas-flow-reconciliation.ts`.
- [ ] **Step 2: Run** the three files — expect the new tests to FAIL.
- [ ] **Step 3: Implement**
  - `isStructurallyEqual` uses `isJsonDeepEqual(previousData, incomingData)` instead of `shallowEqualRecord`.
  - When structurally equal: return `previousNode` itself if its `style` is shallow-equal to `incomingNode.style`; otherwise `{ ...previousNode, style: incomingNode.style }`. The collapsed projection must return its input by reference when it changes nothing.
  - Edges: an edge equal to its previous counterpart in `id`, `source`, `target`, `sourceHandle`, `targetHandle`, `type`, `className`, `data` (deep) and `style` (shallow) is returned by reference.
- [ ] **Step 4: Run** the focused tests, then full suite, typecheck, lint. Existing tests that asserted a fresh object for unchanged nodes must be updated to the new contract, not deleted; list each such test in the report.
- [ ] **Step 5: Commit** `perf(canvas): keep unchanged nodes and edges referentially stable on sync`.

---

### Task 4: Read pending local ops once per update

Audit finding: four memos in `components/canvas/canvas.tsx:444-478` each call a `getPending…FromLocalOps(canvasId)` helper; together they read and `JSON.parse` the localStorage op list five times per Convex update.

**Files:**
- Modify: `components/canvas/canvas-helpers.ts` (next to the four `getPending…FromLocalOps` helpers)
- Modify: `components/canvas/canvas.tsx:444-478`
- Test: `components/canvas/__tests__/canvas-helpers.test.ts`

**Interfaces:**
- Produces: `getPendingLocalOpsProjection(canvasId: string): { removedEdgeIds; removedNodeIds; movePins; nodeSizePins }` where each member has exactly the type its existing single-purpose helper returns.

- [ ] **Step 1: Write failing tests**: `getPendingLocalOpsProjection returns the same four results as the single-purpose helpers` (seed ops the way existing tests for those helpers do, compare with `toEqual`), and `reads the local op list once` (spy on the op-list reader the helpers use, or on `Storage.prototype.getItem`, and expect one read for the canvas key).
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** by reading the ops once and deriving all four results from that list. The four existing helpers stay exported and delegate to shared per-result functions that take the already-read ops.
- [ ] **Step 4: In `canvas.tsx`** replace the four memos with one memo over `[canvasId, convexNodes, convexEdges, edgeSyncNonce]` and destructure the four values under their existing names.
- [ ] **Step 5: Run** focused test, full suite, typecheck, lint — expect PASS.
- [ ] **Step 6: Commit** `perf(canvas): read pending local ops once per sync update`.

---

### Task 5: Memoize node components

Audit finding: no component registered in `components/canvas/node-types.ts` is wrapped in `React.memo`, so every node body re-renders whenever React Flow re-renders its wrapper.

**Files:**
- Modify: `components/canvas/node-types.ts`
- Test: `components/canvas/__tests__/node-types.test.ts` (create)

**Interfaces:**
- Produces: `nodeTypes` keeps its keys and stays a module-level constant; every value is the previous component wrapped in `memo`.

- [ ] **Step 1: Write failing test** `every registered node type is a memoized component`: for each value in `nodeTypes`, `expect((value as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for("react.memo"))`. Add `keeps the registered keys` with a snapshot-free assertion that the key list is non-empty and contains `"image"` (adjust to a key that exists).
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** by wrapping at registration (one small local helper applied to each entry; components already exported as `memo` are left as they are). Keep the object's TypeScript type compatible with React Flow's `NodeTypes`.
- [ ] **Step 4: Run** focused test, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(canvas): memoize registered node components`.

---

### Task 6: Subscribe to zoom only, not the whole viewport

Audit finding: `components/canvas/edges/default-edge.tsx:65` and `components/canvas/use-zoom-aware-preview-quality.ts:48` call `useViewport()`, which changes on every pan frame, although both only use `zoom`.

**Files:**
- Modify: `components/canvas/edges/default-edge.tsx`
- Modify: `components/canvas/use-zoom-aware-preview-quality.ts`
- Test: `components/canvas/__tests__/default-edge.test.tsx`, and the test file that covers `use-zoom-aware-preview-quality` (find it with `grep -rln "use-zoom-aware" tests components`; create `components/canvas/__tests__/use-zoom-aware-preview-quality.test.tsx` if none targets the hook directly)

**Interfaces:**
- Produces: no signature changes. `useZoomAwarePreviewQuality` keeps returning `{ previewQuality, sourceQuality, zoom }`.

- [ ] **Step 1: Write failing tests** asserting the selector behavior without depending on React Flow internals: mock `@xyflow/react` so `useStore` invokes the passed selector with `{ transform: [x, y, zoom] }` and so `useViewport` throws `new Error("useViewport must not be used")`. Assert the edge renders and the hook returns the quality for the given zoom. For `default-edge`, additionally assert that the selector result is the same for two store states that differ only in `x`/`y`.
- [ ] **Step 2: Run** — expect FAIL (code still calls `useViewport`).
- [ ] **Step 3: Implement**: `default-edge.tsx` selects the derived clamped scale it actually uses (`useStore((state) => <existing clamp>(state.transform[2]))`); the hook selects `state.transform[2]`. Update existing mocks in other test files that stub `useViewport` for these two modules.
- [ ] **Step 4: Run** focused tests, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(canvas): stop re-rendering edges and previews while panning`.

---

### Task 7: Split sync status from sync actions

Audit finding: `canvasSyncContextValue` in `components/canvas/canvas.tsx:820-841` carries `status` (`pendingCount`, `isSyncing`, `isOffline`) together with the action functions. Each mutation flips status three or four times and re-renders all ~28 `useCanvasSync()` consumers, although only about ten read `status`.

**Files:**
- Modify: `components/canvas/canvas-sync-context.tsx`
- Modify: `components/canvas/canvas.tsx` (context value and provider usage)
- Modify: every consumer that reads `status` from `useCanvasSync()` (find with `grep -rn "useCanvasSync()" components | grep status`; at the time of writing: `video-browser-panel.tsx`, `asset-browser-panel.tsx`, `nodes/image-node.tsx`, `nodes/frame-node.tsx`, `nodes/prompt-node.tsx`, `nodes/ai-text-node.tsx`, `nodes/ai-text-output-node.tsx`, `nodes/image-transform-node.tsx`, `nodes/ai-image-node.tsx`, `nodes/ai-video-node.tsx`, plus any found by `grep -rn "\.status" ` on a `useCanvasSync()` result)
- Test: `components/canvas/__tests__/canvas-sync-context.test.tsx` (create); update test files that mock or provide the context

**Interfaces:**
- Produces:
  - `useCanvasSync(): CanvasSyncActions` — `{ queueNodeDataUpdate, queueNodeResize, ungroupNodes?, notifyOfflineUnsupported? }`, no `status`.
  - `useCanvasSyncStatus(): CanvasSyncStatus` — `{ pendingCount, isSyncing, isOffline }`.
  - `CanvasSyncProvider` props: `{ actions: CanvasSyncActions; status: CanvasSyncStatus; children }`. It renders two contexts.

- [ ] **Step 1: Write failing test** `a status change does not re-render an actions-only consumer`: render a provider with a child that calls only `useCanvasSync()` and counts renders, wrapped so the child is not re-rendered by its parent (`memo`); re-render the provider with the same `actions` object and a new `status`; expect the render count unchanged. Add `useCanvasSyncStatus returns the provided status` and `both hooks throw outside the provider`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** the two contexts and hooks; in `canvas.tsx` memoize `actions` over the action functions only and `status` over the three status values; migrate every status reader to `useCanvasSyncStatus()`.
- [ ] **Step 4: Update test helpers and mocks** that provided `status` through `useCanvasSync`.
- [ ] **Step 5: Run** focused test, full suite, typecheck, lint — expect PASS. `grep -rn "useCanvasSync()" components | grep status` must print nothing.
- [ ] **Step 6: Commit** `perf(canvas): separate sync status from sync actions`.

---

### Task 8: Narrow whole-array edge subscriptions

Audit finding: `components/canvas/nodes/base-node-wrapper.tsx:293` subscribes every node to `store.edges`; `projectCanvasFavoritesVisibility` in `components/canvas/canvas-favorites-visibility.ts` returns freshly mapped arrays even when nothing was dimmed, which replaces `store.edges` on every drag frame; `components/canvas/canvas-placement-context.tsx:195` subscribes to `store.edges` only to use it inside a callback.

**Files:**
- Modify: `components/canvas/canvas-favorites-visibility.ts`
- Modify: `components/canvas/nodes/base-node-wrapper.tsx`
- Modify: `components/canvas/canvas-placement-context.tsx`
- Test: `components/canvas/__tests__/canvas-favorites-visibility.test.ts`, `components/canvas/__tests__/base-node-wrapper.test.tsx`

**Interfaces:**
- Produces: no signature changes.

- [ ] **Step 1: Write failing tests**
  - `canvas-favorites-visibility.test.ts`: `returns the input arrays by reference when no element was replaced` (with `favoritesOnly: false`: `expect(result.nodes).toBe(nodes)` and `expect(result.edges).toBe(edges)`), and `returns new arrays when at least one element was dimmed`.
  - `base-node-wrapper.test.tsx`: `selects only edges connected to this node` — exercise the selector and equality function exported for the test (see Step 3) and assert: a store change that replaces the edge array but keeps this node's connected edge objects compares equal; adding an edge connected to this node compares unequal.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**
  - Favorites projection: track whether any element was replaced; return the input array when none was.
  - `base-node-wrapper.tsx`: replace `useStore((store) => store.edges)` with `useStore(selectConnectedEdges(nodeId), areEdgeListsEqual)` where the selector returns the edges whose `source` or `target` is `nodeId` and the equality function compares the two arrays element-wise by reference. Export both helpers from a small module `components/canvas/nodes/connected-edges-selector.ts` so they are testable. Verify the two-argument `useStore` signature in `node_modules/@xyflow/react/dist/esm/hooks/useStore.d.ts`. If the collapsed-handle computation needs edges not connected to this node, report BLOCKED instead of widening the selector.
  - `canvas-placement-context.tsx`: read edges inside the callback through `useStoreApi().getState().edges`; remove `edges` from the callback's dependency array and remove the subscription.
- [ ] **Step 4: Run** focused tests, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(canvas): narrow edge subscriptions in nodes and placement`.

---

### Task 9: Save adjustment and crop changes on pause, not on every tick

Audit finding: `components/canvas/nodes/adjustment-node-shell.tsx:465` uses `saveDelayMs: 16` and `components/canvas/nodes/crop-node.tsx:245` uses `40`. Each save captures history, writes IndexedDB and localStorage and sends a Convex mutation; one slider drag fills the 10-entry undo stack. The local preview does not depend on the save (it uses the preview override). `use-node-local-data.ts` currently cancels a pending save on unmount, which becomes a visible data-loss window once the delay is longer.

**Files:**
- Modify: `components/canvas/nodes/adjustment-node-shell.tsx`, `components/canvas/nodes/crop-node.tsx`
- Modify: `components/canvas/nodes/use-node-local-data.ts`
- Modify (if it has no flush): `hooks/use-debounced-callback.ts`
- Test: `components/canvas/__tests__/use-node-local-data.test.tsx`, the test file covering `use-debounced-callback` if `flush` is added

**Interfaces:**
- Produces: `saveDelayMs: 250` in both node files via one exported constant `NODE_SLIDER_SAVE_DELAY_MS = 250` in `use-node-local-data.ts`. If `useDebouncedCallback`'s return value has no `flush()`, add `flush(): void` that runs a pending call immediately with its latest arguments and is a no-op when nothing is pending.

- [ ] **Step 1: Write failing tests** in `use-node-local-data.test.tsx` (fake timers):
  - `saves once with the latest data when unmounted with a pending change` — apply two local changes, unmount before the delay elapses; expect `onSave` called exactly once with the second value.
  - `does not save on unmount when nothing is pending`.
  - `coalesces rapid changes into one save after the delay` using 250 ms.
- [ ] **Step 2: Run** — expect the unmount test to FAIL.
- [ ] **Step 3: Implement**: the unmount cleanup flushes the pending save instead of cancelling it; the `.then/.catch` handlers already ignore results after unmount. Set both node files to `NODE_SLIDER_SAVE_DELAY_MS`.
- [ ] **Step 4: Check and report** what the sync engine does when `updateData` is queued for a node that has just been deleted (the unmount flush can now produce that). Read `queueNodeDataUpdate` → `runUpdateNodeDataMutation` in `use-canvas-sync-engine.ts`. If it would surface an error toast or throw, do not change the engine; report DONE_WITH_CONCERNS with the exact code path.
- [ ] **Step 5: Run** focused tests, full suite, typecheck, lint — expect PASS. Existing tests that relied on a 16 ms or 40 ms delay are updated to the constant.
- [ ] **Step 6: Commit** `perf(canvas): persist slider changes on pause and flush on unmount`.

---

### Task 10: Send multi-node moves as one mutation

Audit finding: `runBatchMoveNodesMutation` in `components/canvas/use-canvas-sync-engine.ts:187-196` enqueues one `moveNode` op per node. `convex/nodes.ts:855` already exposes `api.nodes.batchMove({ moves: { nodeId, positionX, positionY }[] })`, which the client never calls. `components/canvas/canvas-helpers.ts:1041,1132` already recognizes a `batchMoveNodes` op payload when computing pending move pins.

**Files:**
- Modify: `components/canvas/use-canvas-sync-engine.ts`
- Modify: the op type definitions and validators the engine's queue uses (`lib/canvas-op-queue.ts`, `lib/canvas-local-persistence.ts`, and any op-type union in `components/canvas/`) so `"batchMoveNodes"` with payload `{ moves: { nodeId: Id<"nodes">; positionX: number; positionY: number }[] }` is a valid persisted op
- Test: `components/canvas/__tests__/use-canvas-sync-engine.test.ts` and/or `use-canvas-sync-engine-hook.test.tsx`, plus the test file for whichever `lib/` module validates persisted ops

**Interfaces:**
- Consumes: `api.nodes.batchMove`.
- Produces: `runBatchMoveNodesMutation({ moves })` keeps its signature. Behavior: `moves.length === 0` → no op; `=== 1` → one `moveNode` op as today; `> 1` → exactly one `batchMoveNodes` op executed by `api.nodes.batchMove`.

- [ ] **Step 1: Write failing tests**
  - `enqueues one batchMoveNodes op for several moves` and `falls back to moveNode for a single move`, `does nothing for an empty list`.
  - `flushes a batchMoveNodes op through api.nodes.batchMove with all moves` (one mutation call).
  - `a persisted batchMoveNodes op survives reload validation` in the persistence module's test: write the op through the public write path, read it back through the public read path, expect it present and unchanged.
  - `pending move pins include every node of a queued batchMoveNodes op` if `canvas-helpers.test.ts` does not already cover the branch at `canvas-helpers.ts:1132`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**, following how `moveNode` is declared, enqueued, flushed, retried and dropped (unknown/deleted node handling must match `moveNode`'s). If `moveNode` ops skip or remap optimistic node ids before sending, apply the same handling per move.
- [ ] **Step 4: Run** focused tests, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(canvas): send multi-node moves as a single batch mutation`.

---

### Task 11: Preview renderer — honor cancels and skip the full-size copy

Audit findings: (a) `lib/image-pipeline/image-pipeline.worker.ts:206-220` starts each preview synchronously, so a `cancel` message queued behind it is processed only after the heavy work; (b) `yieldToMainOrWorkerLoop` in `lib/image-pipeline/preview-renderer.ts:61-70` yields with `requestAnimationFrame`, adding up to a frame per step and stalling in hidden tabs; (c) `renderPreview` always calls `applyGeometryStepsToSource`, which allocates a source-sized canvas (`lib/image-pipeline/geometry-transform.ts:138-139`) even when there are no geometry steps.

**Files:**
- Modify: `lib/image-pipeline/preview-renderer.ts`
- Modify: `lib/image-pipeline/image-pipeline.worker.ts`
- Test: `tests/preview-renderer.test.ts`, `tests/image-pipeline/image-pipeline.worker.test.ts`

**Interfaces:**
- Produces: no signature changes. `renderPreview` output for pipelines with geometry steps is byte-identical to today.

- [ ] **Step 1: Write failing tests**
  - `preview-renderer.test.ts`: `resolves without requestAnimationFrame firing` — stub `globalThis.requestAnimationFrame` with a function that never calls back; a preview with two tonal steps must still resolve.
  - Same file: `does not run the geometry stage when there are no geometry steps` — mock `applyGeometryStepsToSource` and expect zero calls for a tonal-only pipeline, and one call for a pipeline with a crop step. Assert the preview context received `drawImage(bitmap, 0, 0, width, height)` with `height = round(bitmap.height / bitmap.width * width)`.
  - `image-pipeline.worker.test.ts`: `a cancel posted right after a preview request prevents the render` — dispatch a `preview` message and a `cancel` message for the same `requestId` back to back; expect `renderPreview` (mocked) not to be called, and the worker to answer the way it already answers an aborted request.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**
  - Yield with a macrotask that never depends on rendering (`setTimeout(resolve, 0)`; a `MessageChannel` is fine if already used in the codebase).
  - `handlePreviewRequest` awaits one such macrotask after registering its abort controller and before calling `renderPreview`, then checks the signal.
  - `renderPreview`: when `geometrySteps.length === 0`, draw the bitmap straight into the preview-sized context.
- [ ] **Step 4: Run** focused tests, the parity suite `pnpm vitest run tests/image-pipeline`, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(image-pipeline): honor preview cancels and skip the full-size copy`.

---

### Task 12: Bound the source bitmap cache by bytes and close transient bitmaps

Audit findings: `lib/image-pipeline/source-loader.ts:16` caps the decoded-bitmap cache at 32 entries regardless of size (32 × 4K ≈ 1 GB). In the composition paths (`source-loader.ts:561-765`) per-layer bitmaps created by `createImageBitmap(renderPipelineToCanvas(...))` and text-layer bitmaps are never closed.

**Files:**
- Modify: `lib/image-pipeline/source-loader.ts`
- Test: `tests/image-pipeline/source-loader.test.ts`

**Interfaces:**
- Produces: `export const SOURCE_BITMAP_CACHE_MAX_BYTES = 384 * 1024 * 1024;` — a decoded bitmap counts `width * height * 4` bytes. `SOURCE_BITMAP_CACHE_MAX_ENTRIES` stays 32.

- [ ] **Step 1: Write failing tests**
  - `evicts least recently used bitmaps when the byte budget is exceeded` — load bitmaps whose sizes sum past the budget with fewer than 32 entries; expect the oldest to be closed and re-fetched on next use.
  - `keeps a single bitmap that is larger than the whole budget` — it must stay cached (never evict the entry just loaded).
  - `closes per-layer processed bitmaps after composing` and `does not close cached source bitmaps after composing` — follow how the file already mocks `createImageBitmap` and tracks `close`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**: eviction runs while entries exceed 32 or decoded bytes exceed the budget, oldest decoded entry first, never the excluded/just-loaded key. In the composition paths, close in a `finally` exactly those bitmaps this function created itself; bitmaps returned by the URL cache (`loadSourceBitmap`) are owned by the cache and are not closed. The composition's returned bitmap is not closed.
- [ ] **Step 4: Run** focused test, `pnpm vitest run tests/image-pipeline`, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(image-pipeline): budget the bitmap cache by bytes and close transient bitmaps`.

---

### Task 13: Bound credit-transaction reads with index ranges

Audit finding: `convex/dashboard.ts:258-262` (`getSnapshot`) and `convex/credits.ts:714-720` (`getUsageStats`) `.collect()` every usage transaction a user ever had and filter the current month in JS. `convex/credits.ts:508-512` (`listActivity`) collects all of a user's transactions and filters the date range in JS.

**Files:**
- Modify: `convex/dashboard.ts`, `convex/credits.ts`
- Test: `tests/convex/credit-activity-query.test.ts` and the test file covering `dashboard.getSnapshot` (find with `grep -rln "getSnapshot" tests`)

**Interfaces:**
- Produces: no changes to arguments or return shapes.

- [ ] **Step 1: Write failing tests** following the mocked-`ctx` pattern those test files already use:
  - `getSnapshot bounds the usage query to the current month` and the same for `getUsageStats` — assert the index range callback applies `gte("_creationTime", monthStart)` after `eq("userId")`/`eq("type","usage")`.
  - `listActivity bounds the query by the requested date range` — for a range with a start and/or end, assert `gte`/`lte` on `_creationTime` with the same bounds `getActivityDateBounds` returns; for `dateRange: "all"` assert no time bound.
  - Results for the existing fixtures stay identical.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**. `_creationTime` is the implicit last field of every Convex index, so the range goes directly after the equality fields. Apply the `listActivity` bound only if `transactionMatchesDateRange` compares `_creationTime`; if it compares another field, leave `listActivity` unchanged and say so in the report. Keep the existing JS filters as they are.
- [ ] **Step 4: Run** focused tests, full suite, typecheck, lint — expect PASS. Update `convex/CLAUDE.md` if it describes these queries.
- [ ] **Step 5: Commit** `perf(convex): bound credit transaction reads with index ranges`.

---

### Task 14: Verify media ownership with point lookups

Audit finding: `batchGetUrlsForUserMedia` in `convex/storage.ts:188-230` loads every `mediaItems` row of the user to verify 8–16 requested storage ids.

**Files:**
- Modify: `convex/schema.ts` (`mediaItems` indexes)
- Modify: `convex/storage.ts`
- Test: the test file covering `batchGetUrlsForUserMedia`/`verifyOwnedStorageIds` (find with `grep -rln "batchGetUrlsForUserMedia\|verifyOwnedStorageIds" tests`; create `tests/convex/storage-user-media.test.ts` if none)

**Interfaces:**
- Produces: two new indexes on `mediaItems`: `by_owner_storage` on `["ownerId", "storageId"]` and `by_owner_preview_storage` on `["ownerId", "previewStorageId"]`. `batchGetUrlsForUserMedia` keeps its arguments, return shape, warning log and slow-query log.

- [ ] **Step 1: Write failing tests** (mocked `ctx`):
  - `resolves an id owned through storageId`, `resolves an id owned only through previewStorageId`, `rejects an id the user does not own` (not in the result, warning logged with `rejectedStorageIds: 1`).
  - `does not read the whole media table` — the mocked query must never be used with `by_owner_updated`, and `.collect()` must not be called.
  - `deduplicates repeated ids in the request` — one lookup pair per distinct id.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**: per distinct requested id, look up `by_owner_storage` with `.first()`, and only if that misses `by_owner_preview_storage` with `.first()`; run the per-id lookups in parallel. Remove the `collectOwnedMediaStorageIds` import from `storage.ts` if it becomes unused there (the function itself stays in `media.ts` if used elsewhere).
- [ ] **Step 4: Run** focused tests, full suite, typecheck, lint — expect PASS. Update `convex/CLAUDE.md` where it lists `mediaItems` indexes.
- [ ] **Step 5: Commit** `perf(convex): verify media ownership with indexed point lookups`.

---

### Task 15: Resolve dashboard media preview URLs only when the id set changes

Audit finding: the effect in `hooks/use-dashboard-media-preview-urls.ts:25-79` depends on the whole reactive `snapshot` object, so any unrelated snapshot change (balance, transactions) fires another `batchGetUrlsForUserMedia` mutation.

**Files:**
- Modify: `hooks/use-dashboard-media-preview-urls.ts`
- Test: `tests/use-dashboard-media-preview-urls.test.ts` (create; model it on `tests/use-dashboard-snapshot.test.ts`)

**Interfaces:**
- Produces: no signature changes.

- [ ] **Step 1: Write failing tests**
  - `does not resolve again when the snapshot object changes but the storage ids are the same` — re-render with a new snapshot object carrying the same ids; expect the mutation called once.
  - `resolves again when the storage id set changes`.
  - `keeps the previous url map while a new resolution is in flight`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**: derive a stable key from the storage ids (sorted, joined) and key the effect on it; read anything else the effect needs from `snapshot` through a ref.
- [ ] **Step 4: Run** focused test, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(dashboard): resolve media preview urls only when ids change`.

---

### Task 16: Make undo/redo restore write only what changed

Audit finding: `restoreSnapshot` in `convex/canvasGraph.ts:162-311` does one `ctx.db.get` per snapshot node through `assertExistingNodeBelongsToCanvas` although all canvas nodes were just loaded, and patches every node and every existing edge unconditionally.

**Files:**
- Modify: `convex/canvasGraph.ts`
- Test: `tests/convex/canvas-graph-query.test.ts` (or a new `tests/convex/canvas-graph-restore.test.ts` if that file only covers the query)

**Interfaces:**
- Produces: no changes to arguments or return shape (`{ nodeIdMap, edgeIdMap }`).
- Consumes: `isJsonDeepEqual` from Task 3 only if it is importable from Convex code without pulling client-only modules (`lib/json-deep-equal.ts` must have no imports); otherwise compare `data` with a local structural comparison in `convex/`.

- [ ] **Step 1: Write failing tests** (mocked `ctx` recording `get`/`patch`/`insert`/`delete`):
  - `does not patch nodes or edges that already match the snapshot` — snapshot equal to current state → zero node and edge patches; the canvas `updatedAt` patch still happens.
  - `patches only the node whose position changed`.
  - `patches only the edge whose handle changed`.
  - `does not call ctx.db.get for nodes already loaded from the canvas`.
  - `still rejects a snapshot node id that exists on another canvas` — keep the existing error for that case.
  - Existing behavior stays: deleted nodes/edges are removed, missing ones are inserted, data references are remapped.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**: build `Map` lookups from `currentNodes`/`currentEdges`; ids found there count as existing without a `get`; only ids not found go through the existing `assertExisting…BelongsToCanvas` helpers. Compare each field of the would-be patch (`type`, `positionX`, `positionY`, `width`, `height`, `parentId`, `zIndex`, remapped `data`; for edges `sourceNodeId`, `targetNodeId`, `sourceHandle`, `targetHandle`, `kind`) and skip the patch when all are equal.
- [ ] **Step 4: Run** focused tests, full suite, typecheck, lint — expect PASS.
- [ ] **Step 5: Commit** `perf(convex): restore snapshots by patching only changed nodes and edges`.

---

### Task 17: One Redis round trip per rate-limit check, with bounded waits

Audit finding: `applyRateLimit` in `lib/rate-limit.ts:141-148` issues `INCR`, optionally `EXPIRE`, then `TTL` sequentially. `lib/redis.ts` sets only `retryStrategy`; with ioredis defaults (`maxRetriesPerRequest: 20`) a Redis outage makes each request wait roughly 20 s before the existing fail-open path runs.

**Files:**
- Modify: `lib/redis.ts`, `lib/rate-limit.ts`
- Test: `tests/lib/rate-limit.test.ts`

**Interfaces:**
- Produces: no changes to `applyRateLimit`'s arguments or `RateLimitDecision`. Both `new Redis(...)` calls get `maxRetriesPerRequest: 1`, `commandTimeout: 250`, `connectTimeout: 1000` in addition to the existing `retryStrategy`. `enableOfflineQueue` stays at its default.

- [ ] **Step 1: Write failing tests** in `tests/lib/rate-limit.test.ts`, following how it mocks the Redis client:
  - `uses a single redis call per check` — the mocked client's `eval` is called once with the key and the window seconds; `incr`, `expire` and `ttl` are not called.
  - `maps the script result to the decision` — script returns `[3, 42]` with limit 5 → `allowed: true`, `remaining: 2`, `resetSeconds: 42`; returns `[6, 42]` → `limited: true`, `retryAfterSeconds: 42`; TTL `-1` → `resetSeconds` equals the policy window.
  - `allows the request when redis rejects` — existing fail-open test keeps passing against `eval`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** with this script via `redis.eval(script, 1, key, windowSeconds)`:

```lua
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}
```

  Verify in `node_modules/ioredis/built/redis/RedisOptions.d.ts` that the three options exist with these names, and in `node_modules/ioredis/built/Redis.js` that `commandTimeout` also applies to commands issued before the connection is ready; state what you found in the report.
- [ ] **Step 4: Run** focused tests plus `pnpm vitest run tests/api-rate-limit-routes.test.ts tests/lib/rate-limit-dev-import.test.ts`, full suite, typecheck, lint — expect PASS. Update `lib/CLAUDE.md` if it describes the rate limiter's Redis usage.
- [ ] **Step 5: Commit** `perf(rate-limit): single redis round trip with bounded waits`.

---

### Task 18: Navigation feedback and a lazily loaded dashboard chart

Audit findings: there is no `loading.tsx` anywhere under `app/`, so navigating to the dashboard or into a canvas shows nothing until the server responds; canvas cards navigate with `router.push` in a click handler and are never prefetched; `components/dashboard/dashboard-page-sections.tsx:26` statically imports the Recharts-based `CreditsActivityChart`, which sits below the fold and only renders after client data arrives.

**Files:**
- Create: `app/dashboard/loading.tsx`, `app/(app)/canvas/[canvasId]/loading.tsx`
- Modify: `components/dashboard/canvas-card.tsx` (prefetch), `components/dashboard/dashboard-page-sections.tsx` (lazy chart)
- Test: the test file covering `canvas-card` if one exists (`grep -rln "canvas-card" tests components`), else create `components/dashboard/__tests__/canvas-card-prefetch.test.tsx`

**Interfaces:**
- Produces: two default-exported server components rendering skeletons; `CreditsActivityChart` loaded through `next/dynamic`.

- [ ] **Step 1: Read** `node_modules/next/dist/docs/` on `loading.js`, on `next/dynamic` (including where `ssr: false` is allowed) and on `useRouter().prefetch`, plus `app/CLAUDE.md` and `components/dashboard/CLAUDE.md`.
- [ ] **Step 2: Write failing test** `prefetches the canvas route on pointer enter and on focus` — render the card with a mocked `next/navigation` router; `pointerenter` (or `mouseenter`, whichever the component can listen to) and `focus` each lead to `router.prefetch("/canvas/<id>")` with the same href the click handler pushes; prefetch is requested at most once per card instance.
- [ ] **Step 3: Run** — expect FAIL.
- [ ] **Step 4: Implement**
  - Prefetch in `canvas-card.tsx` as tested.
  - `loading.tsx` files: skeletons built from the existing `components/ui/skeleton` component (or plain `div`s with the existing muted background token if there is none), left-aligned, matching the rough block layout of the page they stand in for (dashboard: header row, a row of cards, a list block; canvas: full-viewport canvas-colored surface with a toolbar-sized bar). No spinners, no new copy, warm neutral tokens only.
  - `dashboard-page-sections.tsx`: `const CreditsActivityChart = dynamic(() => import("@/components/dashboard/credits-activity-chart").then((m) => m.CreditsActivityChart), { loading: () => <skeleton of the chart's rendered height> })`. Add `ssr: false` only if the file is a Client Component and the docs allow it there.
- [ ] **Step 5: Run** focused test, the dashboard tests `pnpm vitest run components/dashboard`, full suite, typecheck, lint — expect PASS. Update `app/CLAUDE.md` to mention the two loading files.
- [ ] **Step 6: Commit** `perf(app): add route loading states, prefetch canvases, lazy-load chart`.

---

### Task 19: GitHub Actions CI and gated Coolify deployment

Added on user request during execution (2026-12-23): check the code on every pull request and on every merge to `master`, and let only code that actually builds reach the Coolify build pipeline. This task is exempt from the Global Constraint "never run `next build`": the workflow runs it in CI. Do not run it in the main checkout yourself (the controller verified the build in a clean copy: it fails with `CONVEX_SITE_URL is not set` without env, and passes with the two placeholder variables below).

Facts established by the controller:
- No `.github/` directory, Dockerfile or `packageManager` field exists. Coolify builds the repo itself (Nixpacks) and today deploys on push.
- Lockfile is `lockfileVersion: '9.0'`; local pnpm is 12.29.0; `pnpm-workspace.yaml` uses `allowBuilds`.
- Latest action majors (checked via the GitHub API): `actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6`.
- Coolify docs: a deployment is triggered with `POST` on the application's "Deploy webhook URL" (`https://<host>/api/v1/deploy?uuid=<uuid>&force=false`) with header `Authorization: Bearer <api token with Deploy permission>`; success is HTTP 200 with JSON; a GET returns 405. Automatic deploy on push is switched off per application under Advanced → Deployment → Auto deploy → "Manual deployments only".

**Files:**
- Create: `.github/workflows/ci.yml`
- Modify: `README.md` (new section "CI/CD" after the section that describes scripts/testing; English like the rest of the README)

**Interfaces:**
- Produces: workflow `CI` with jobs `verify` (job name `Verify`) and `deploy` (job name `Deploy to Coolify`). Repository secrets it reads: `COOLIFY_WEBHOOK`, `COOLIFY_TOKEN`.

- [ ] **Step 1: Create `.github/workflows/ci.yml`** with exactly this content:

```yaml
name: CI

on:
  pull_request:
    branches: [master]
  push:
    branches: [master]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  verify:
    name: Verify
    runs-on: ubuntu-latest
    timeout-minutes: 20
    env:
      NEXT_TELEMETRY_DISABLED: "1"
    steps:
      - name: Check out repository
        uses: actions/checkout@v7

      - name: Set up pnpm
        uses: pnpm/action-setup@v6
        with:
          version: 12

      - name: Set up Node.js
        uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Lint
        run: pnpm lint

      - name: Typecheck
        run: pnpm tsc --noEmit

      - name: Test
        run: pnpm test

      - name: Build
        run: pnpm build
        env:
          # Placeholders: the build only needs these to be set, it does not call them.
          NEXT_PUBLIC_CONVEX_URL: https://ci-placeholder.convex.cloud
          NEXT_PUBLIC_CONVEX_SITE_URL: https://ci-placeholder.convex.site

  deploy:
    name: Deploy to Coolify
    needs: verify
    if: github.event_name == 'push' && github.ref == 'refs/heads/master'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: deploy-production
      cancel-in-progress: false
    steps:
      - name: Trigger Coolify deployment
        env:
          COOLIFY_WEBHOOK: ${{ secrets.COOLIFY_WEBHOOK }}
          COOLIFY_TOKEN: ${{ secrets.COOLIFY_TOKEN }}
        run: |
          if [ -z "$COOLIFY_WEBHOOK" ] || [ -z "$COOLIFY_TOKEN" ]; then
            echo "::error::COOLIFY_WEBHOOK and COOLIFY_TOKEN must be set as repository secrets. Nothing was deployed."
            exit 1
          fi
          curl --fail-with-body --silent --show-error \
            --request POST "$COOLIFY_WEBHOOK" \
            --header "Authorization: Bearer $COOLIFY_TOKEN"
```

- [ ] **Step 2: Validate the workflow file**: it must parse as YAML (`node -e` with a YAML parser already in `node_modules`, or `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml'))"`), `on`, `jobs.verify.steps` and `jobs.deploy.needs` must be present after parsing, and the file must contain no tab characters. If `actionlint` is installed (`which actionlint`), run it and fix what it reports; if not, say so in the report. Run `pnpm lint`, `pnpm tsc --noEmit` and `pnpm test` locally once and record that each exits 0 — these are the exact commands the workflow runs.
- [ ] **Step 3: Add the README section "CI/CD"** (concise) covering: what runs when (pull requests to `master` and pushes to `master` run lint, typecheck, tests and a production build; only a push to `master` whose `Verify` job succeeded triggers the Coolify deployment); the one-time setup: (1) in Coolify, enable API access (Settings → Advanced → API access) if self-hosted, create an API token with only the **Deploy** permission (Keys & Tokens → API Tokens), and copy the application's **Deploy webhook URL** (application → Webhooks); (2) add both as GitHub repository secrets `COOLIFY_TOKEN` and `COOLIFY_WEBHOOK`; (3) in Coolify set the application's Advanced → Deployment → **Auto deploy** to **Manual deployments only**, otherwise Coolify keeps deploying every push regardless of CI; (4) recommended: protect `master` and require the `Verify` status check with "require branches to be up to date", so nothing unverified can be merged; a note that the build step uses placeholder values for `NEXT_PUBLIC_CONVEX_URL`/`NEXT_PUBLIC_CONVEX_SITE_URL` and that the Node.js version in the workflow (22) should match the version Coolify builds with; and that Convex functions and schema are deployed separately (not by this workflow).
- [ ] **Step 4: Commit** `ci: add GitHub Actions verification and gated Coolify deploy` (only the two files).
