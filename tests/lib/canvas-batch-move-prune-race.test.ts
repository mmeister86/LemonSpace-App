// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ afterList: null as null | (() => Promise<void>) }));

vi.mock("@/lib/canvas-sync-op-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/canvas-sync-op-storage")>();
  return {
    ...actual,
    listStoredCanvasSyncOps: async (...args: Parameters<typeof actual.listStoredCanvasSyncOps>) => {
      const result = await actual.listStoredCanvasSyncOps(...args);
      const hook = hooks.afterList;
      hooks.afterList = null;
      await hook?.();
      return result;
    },
  };
});

import type { Id } from "@/convex/_generated/dataModel";
import {
  ackCanvasSyncOp,
  dropCanvasSyncOpsByNodeIds,
  enqueueCanvasSyncOp,
  listCanvasSyncOps,
} from "@/lib/canvas-op-queue";

const asNodeId = (id: string): Id<"nodes"> => id as Id<"nodes">;

describe("pruning a queued batchMoveNodes op while the flusher acks it", () => {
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

  it("does not re-insert an op that was acked between read and write", async () => {
    await enqueueCanvasSyncOp({
      id: "op-batch",
      canvasId: "canvas-race",
      type: "batchMoveNodes",
      payload: {
        moves: [
          { nodeId: asNodeId("node-a"), positionX: 1, positionY: 2 },
          { nodeId: asNodeId("node-b"), positionX: 3, positionY: 4 },
        ],
      },
      now: 10,
    });
    hooks.afterList = () => ackCanvasSyncOp("op-batch");

    await dropCanvasSyncOpsByNodeIds("canvas-race", ["node-b"]);

    expect(await listCanvasSyncOps("canvas-race")).toEqual([]);
  });
});
