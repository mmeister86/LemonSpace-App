// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";

import { getPendingMovePinsFromLocalOps } from "@/components/canvas/canvas-helpers";
import type { Id } from "@/convex/_generated/dataModel";
import {
  dropCanvasOpsByNodeIds,
  enqueueCanvasOp,
  readCanvasOps,
} from "@/lib/canvas-local-persistence";
import {
  dropCanvasSyncOpsByNodeIds,
  enqueueCanvasSyncOp,
  listCanvasSyncOps,
} from "@/lib/canvas-op-queue";

const asNodeId = (id: string): Id<"nodes"> => id as Id<"nodes">;
const canvasId = "canvas-prune";

const moves = [
  { nodeId: asNodeId("node-a"), positionX: 1, positionY: 2 },
  { nodeId: asNodeId("node-b"), positionX: 3, positionY: 4 },
  { nodeId: asNodeId("node-c"), positionX: 5, positionY: 6 },
];

describe("pruning deleted nodes from a queued batchMoveNodes op", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
        clear: () => store.clear(),
      },
    });
  });

  async function seed() {
    await enqueueCanvasSyncOp({
      id: "op-batch",
      canvasId,
      type: "batchMoveNodes",
      payload: { moves },
      now: 10,
    });
    enqueueCanvasOp(canvasId, {
      id: "op-batch",
      type: "batchMoveNodes",
      payload: { moves },
      enqueuedAt: 10,
    });
  }

  it("deleting one node of a queued batchMoveNodes op keeps the other moves", async () => {
    await seed();

    const droppedQueue = await dropCanvasSyncOpsByNodeIds(canvasId, ["node-b"]);
    const droppedMirror = dropCanvasOpsByNodeIds(canvasId, ["node-b"]);

    expect(droppedQueue).toEqual([]);
    expect(droppedMirror).toEqual([]);
    const expected = [moves[0], moves[2]];
    const queued = await listCanvasSyncOps(canvasId);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      id: "op-batch",
      type: "batchMoveNodes",
      payload: { moves: expected },
    });
    expect(readCanvasOps(canvasId)).toEqual([
      {
        id: "op-batch",
        type: "batchMoveNodes",
        payload: { moves: expected },
        enqueuedAt: 10,
      },
    ]);
  });

  it("deleting every node of a queued batchMoveNodes op removes the op", async () => {
    await seed();
    const ids = ["node-a", "node-b", "node-c"];

    expect(await dropCanvasSyncOpsByNodeIds(canvasId, ids)).toEqual(["op-batch"]);
    expect(dropCanvasOpsByNodeIds(canvasId, ids)).toEqual(["op-batch"]);
    expect(await listCanvasSyncOps(canvasId)).toEqual([]);
    expect(readCanvasOps(canvasId)).toEqual([]);
  });

  it("pending move pins exclude the pruned node", async () => {
    await seed();
    dropCanvasOpsByNodeIds(canvasId, ["node-b"]);

    const pins = getPendingMovePinsFromLocalOps(canvasId);
    expect([...pins.keys()].sort()).toEqual(["node-a", "node-c"]);
  });
});
