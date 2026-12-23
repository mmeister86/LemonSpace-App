import { describe, expect, it, vi } from "vitest";

vi.mock("@/convex/helpers", () => ({
  requireAuth: vi.fn(async () => ({ userId: "user_1" })),
}));

import type { Id } from "@/convex/_generated/dataModel";
import { restoreSnapshot } from "@/convex/canvasGraph";

const canvasId = "canvas_1" as Id<"canvases">;

type Doc = Record<string, unknown> & { _id: string };

function makeNode(id: string, overrides: Record<string, unknown> = {}): Doc {
  return {
    _id: id,
    canvasId,
    type: "text",
    positionX: 0,
    positionY: 0,
    width: 100,
    height: 50,
    status: "idle",
    retryCount: 0,
    data: { content: "hi" },
    ...overrides,
  };
}

function snapshotNode(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type: "text" as const,
    positionX: 0,
    positionY: 0,
    width: 100,
    height: 50,
    data: { content: "hi" },
    ...overrides,
  };
}

function makeEdge(id: string, overrides: Record<string, unknown> = {}): Doc {
  return {
    _id: id,
    canvasId,
    sourceNodeId: "n1",
    targetNodeId: "n2",
    ...overrides,
  };
}

function createCtx(
  currentNodes: Doc[],
  currentEdges: Doc[],
  others: Record<string, Doc> = {},
) {
  const docs: Record<string, Doc> = {
    [canvasId]: { _id: canvasId, ownerId: "user_1" },
    ...others,
  };
  for (const doc of [...currentNodes, ...currentEdges]) docs[doc._id] = doc;
  const db = {
    get: vi.fn(async (id: string) => docs[id] ?? null),
    patch: vi.fn<(id: string, value: Record<string, unknown>) => Promise<void>>(async () => undefined),
    insert: vi.fn(async (table: string) => `new_${table}_${db.insert.mock.calls.length}`),
    delete: vi.fn(async () => undefined),
    query: vi.fn((table: "nodes" | "edges") => ({
      withIndex: vi.fn(() => ({
        collect: async () => (table === "nodes" ? currentNodes : currentEdges),
      })),
    })),
  };
  return { db };
}

function run(
  ctx: unknown,
  args: { nodes: unknown[]; edges: unknown[] },
) {
  return (
    restoreSnapshot as unknown as {
      _handler: (ctx: unknown, args: unknown) => Promise<unknown>;
    }
  )._handler(ctx, { canvasId, ...args });
}

describe("restoreSnapshot", () => {
  it("does not patch nodes or edges that already match the snapshot", async () => {
    const ctx = createCtx(
      [makeNode("n1"), makeNode("n2")],
      [makeEdge("e1", { sourceHandle: "a" })],
    );
    await run(ctx, {
      nodes: [snapshotNode("n1"), snapshotNode("n2")],
      edges: [{ id: "e1", sourceNodeId: "n1", targetNodeId: "n2", sourceHandle: "a" }],
    });
    expect(ctx.db.patch).toHaveBeenCalledTimes(1);
    expect(ctx.db.patch).toHaveBeenCalledWith(canvasId, { updatedAt: expect.any(Number) });
  });

  it("patches only the node whose position changed", async () => {
    const ctx = createCtx([makeNode("n1"), makeNode("n2")], []);
    await run(ctx, {
      nodes: [snapshotNode("n1", { positionX: 40 }), snapshotNode("n2")],
      edges: [],
    });
    const nodePatches = ctx.db.patch.mock.calls.filter(([id]) => id !== canvasId);
    expect(nodePatches).toHaveLength(1);
    expect(nodePatches[0][0]).toBe("n1");
  });

  it("patches a node whose parent was removed in the snapshot", async () => {
    const ctx = createCtx([makeNode("n1", { parentId: "n2" }), makeNode("n2")], []);
    await run(ctx, { nodes: [snapshotNode("n1"), snapshotNode("n2")], edges: [] });
    const nodePatches = ctx.db.patch.mock.calls.filter(([id]) => id !== canvasId);
    expect(nodePatches).toHaveLength(1);
    expect(nodePatches[0]).toEqual([
      "n1",
      expect.objectContaining({ parentId: undefined }),
    ]);
  });

  it("patches only the edge whose handle changed", async () => {
    const ctx = createCtx(
      [makeNode("n1"), makeNode("n2")],
      [makeEdge("e1", { targetHandle: "x" }), makeEdge("e2")],
    );
    await run(ctx, {
      nodes: [snapshotNode("n1"), snapshotNode("n2")],
      edges: [
        { id: "e1", sourceNodeId: "n1", targetNodeId: "n2", targetHandle: "y" },
        { id: "e2", sourceNodeId: "n1", targetNodeId: "n2" },
      ],
    });
    const patches = ctx.db.patch.mock.calls.filter(([id]) => id !== canvasId);
    expect(patches).toHaveLength(1);
    expect(patches[0][0]).toBe("e1");
  });

  it("does not call ctx.db.get for nodes already loaded from the canvas", async () => {
    const ctx = createCtx([makeNode("n1")], [makeEdge("e1", { targetNodeId: "n1", sourceNodeId: "n1" })]);
    await run(ctx, {
      nodes: [snapshotNode("n1")],
      edges: [{ id: "e1", sourceNodeId: "n1", targetNodeId: "n1" }],
    });
    expect(ctx.db.get).toHaveBeenCalledTimes(1);
    expect(ctx.db.get).toHaveBeenCalledWith(canvasId);
  });

  it("still rejects a snapshot node id that exists on another canvas", async () => {
    const ctx = createCtx([], [], {
      foreign: makeNode("foreign", { canvasId: "canvas_2" }),
    });
    await expect(
      run(ctx, { nodes: [snapshotNode("foreign")], edges: [] }),
    ).rejects.toThrow("Snapshot node belongs to another canvas");
  });

  it("deletes removed nodes and edges, inserts missing ones and remaps data references", async () => {
    const ctx = createCtx(
      [makeNode("n1"), makeNode("gone")],
      [makeEdge("old", { sourceNodeId: "n1", targetNodeId: "gone" })],
    );
    const result = (await run(ctx, {
      nodes: [
        snapshotNode("n1"),
        snapshotNode("fresh", {
          type: "compare",
          data: { leftNodeId: "n1", rightNodeId: "fresh2" },
        }),
        snapshotNode("fresh2"),
      ],
      edges: [{ id: "e_new", sourceNodeId: "n1", targetNodeId: "fresh" }],
    })) as { nodeIdMap: Record<string, string>; edgeIdMap: Record<string, string> };

    expect(ctx.db.delete).toHaveBeenCalledWith("old");
    expect(ctx.db.delete).toHaveBeenCalledWith("gone");
    expect(ctx.db.insert).toHaveBeenCalledTimes(3);
    expect(result.nodeIdMap.n1).toBe("n1");
    expect(result.nodeIdMap.fresh).toMatch(/^new_nodes_/);
    expect(result.edgeIdMap.e_new).toMatch(/^new_edges_/);
    const freshPatch = ctx.db.patch.mock.calls.find(
      ([id]) => id === result.nodeIdMap.fresh,
    );
    expect(freshPatch?.[1]).toMatchObject({
      data: { leftNodeId: "n1", rightNodeId: result.nodeIdMap.fresh2 },
    });
  });

  it.each([
    ["data", { data: { content: "changed" } }, { data: { content: "changed" } }],
    ["type", { type: "note" }, { type: "note" }],
    ["zIndex", { zIndex: 5 }, { zIndex: 5 }],
  ])("patches a node whose %s differs from the snapshot", async (_name, override, expected) => {
    const ctx = createCtx([makeNode("n1", { zIndex: 1 }), makeNode("n2")], []);
    await run(ctx, {
      nodes: [snapshotNode("n1", { zIndex: 1, ...override }), snapshotNode("n2")],
      edges: [],
    });
    const nodePatches = ctx.db.patch.mock.calls.filter(([id]) => id !== canvasId);
    expect(nodePatches).toHaveLength(1);
    expect(nodePatches[0]).toEqual(["n1", expect.objectContaining(expected)]);
  });

  it.each([
    ["kind", { kind: "bridge" }],
    ["sourceHandle", { sourceHandle: "out" }],
    ["targetHandle", { targetHandle: "in" }],
  ])("patches an edge whose %s differs from the snapshot", async (_name, override) => {
    const ctx = createCtx([makeNode("n1"), makeNode("n2")], [makeEdge("e1")]);
    await run(ctx, {
      nodes: [snapshotNode("n1"), snapshotNode("n2")],
      edges: [{ id: "e1", sourceNodeId: "n1", targetNodeId: "n2", ...override }],
    });
    const patches = ctx.db.patch.mock.calls.filter(([id]) => id !== canvasId);
    expect(patches).toEqual([["e1", expect.objectContaining(override)]]);
  });
});
