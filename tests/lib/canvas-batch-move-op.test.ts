// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";

import type { Id } from "@/convex/_generated/dataModel";
import {
  enqueueCanvasOp,
  readCanvasOps,
  remapCanvasOpNodeId,
} from "@/lib/canvas-local-persistence";
import {
  canvasSyncOpTouchesNodeId,
  getCoalescingCanvasSyncNodeId,
  remapNodeIdInCanvasSyncOp,
} from "@/lib/canvas-sync-op-mutations";
import type { CanvasSyncOp } from "@/lib/canvas-sync-op-types";

const asNodeId = (id: string): Id<"nodes"> => id as Id<"nodes">;

const batchOp: CanvasSyncOp = {
  id: "op-batch",
  canvasId: "canvas-1",
  type: "batchMoveNodes",
  payload: {
    moves: [
      { nodeId: asNodeId("optimistic_a"), positionX: 1, positionY: 2 },
      { nodeId: asNodeId("node-b"), positionX: 3, positionY: 4 },
    ],
  },
  enqueuedAt: 1,
  attemptCount: 0,
  nextRetryAt: 1,
  expiresAt: 100,
};

describe("batchMoveNodes op", () => {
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

  it("survives a localStorage mirror write and read unchanged", () => {
    enqueueCanvasOp("canvas-1", {
      id: "op-batch",
      type: "batchMoveNodes",
      payload: batchOp.payload,
      enqueuedAt: 5,
    });

    expect(readCanvasOps("canvas-1")).toEqual([
      {
        id: "op-batch",
        type: "batchMoveNodes",
        payload: batchOp.payload,
        enqueuedAt: 5,
      },
    ]);
  });

  it("remaps an optimistic node id inside the mirrored batch", () => {
    enqueueCanvasOp("canvas-1", {
      id: "op-batch",
      type: "batchMoveNodes",
      payload: batchOp.payload,
      enqueuedAt: 5,
    });

    expect(remapCanvasOpNodeId("canvas-1", "optimistic_a", "real-a")).toBe(1);
    expect(readCanvasOps("canvas-1")[0].payload).toEqual({
      moves: [
        { nodeId: "real-a", positionX: 1, positionY: 2 },
        { nodeId: "node-b", positionX: 3, positionY: 4 },
      ],
    });
  });

  it("remaps an optimistic node id inside the queued op", () => {
    const remapped = remapNodeIdInCanvasSyncOp(batchOp, "optimistic_a", "real-a");
    expect(remapped.type).toBe("batchMoveNodes");
    expect(
      (remapped.payload as { moves: { nodeId: string }[] }).moves.map((m) => m.nodeId),
    ).toEqual(["real-a", "node-b"]);
    expect(remapNodeIdInCanvasSyncOp(batchOp, "other", "real")).toBe(batchOp);
  });

  it("is dropped with its nodes and never coalesced", () => {
    expect(canvasSyncOpTouchesNodeId(batchOp, new Set(["node-b"]))).toBe(true);
    expect(canvasSyncOpTouchesNodeId(batchOp, new Set(["node-z"]))).toBe(false);
    expect(getCoalescingCanvasSyncNodeId(batchOp)).toBeNull();
  });
});
