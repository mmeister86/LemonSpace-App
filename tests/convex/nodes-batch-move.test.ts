import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/convex/helpers", () => ({
  requireAuth: vi.fn(),
}));

import type { Id } from "@/convex/_generated/dataModel";
import { requireAuth } from "@/convex/helpers";
import { batchMove } from "@/convex/nodes";

const canvasA = "canvas_a" as Id<"canvases">;
const canvasB = "canvas_b" as Id<"canvases">;
const id = (value: string) => value as Id<"nodes">;

function createCtx(nodes: Array<{ _id: Id<"nodes">; canvasId: Id<"canvases"> }>) {
  const docs = new Map<string, unknown>([
    [canvasA, { _id: canvasA, ownerId: "user_1" }],
    [canvasB, { _id: canvasB, ownerId: "user_1" }],
    ...nodes.map((node) => [node._id, node] as const),
  ]);
  const patch = vi.fn(async () => undefined);
  return {
    ctx: { db: { get: vi.fn(async (key: string) => docs.get(key) ?? null), patch } },
    patch,
  };
}

async function run(ctx: unknown, nodeIds: string[]) {
  const handler = (batchMove as unknown as {
    _handler: (ctx: unknown, args: unknown) => Promise<void>;
  })._handler;
  return handler(ctx, {
    moves: nodeIds.map((nodeId, index) => ({
      nodeId: id(nodeId),
      positionX: index,
      positionY: index * 2,
    })),
  });
}

describe("nodes.batchMove", () => {
  beforeEach(() => {
    vi.mocked(requireAuth).mockResolvedValue({ userId: "user_1" } as never);
  });

  it("skips nodes that no longer exist and moves the rest", async () => {
    const { ctx, patch } = createCtx([
      { _id: id("a"), canvasId: canvasA },
      { _id: id("c"), canvasId: canvasA },
    ]);

    await expect(run(ctx, ["a", "gone", "c"])).resolves.toBeUndefined();

    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledWith("a", { positionX: 0, positionY: 0 });
    expect(patch).toHaveBeenCalledWith("c", { positionX: 2, positionY: 4 });
  });

  it("still rejects a node that belongs to a different canvas", async () => {
    const { ctx, patch } = createCtx([
      { _id: id("a"), canvasId: canvasA },
      { _id: id("b"), canvasId: canvasB },
    ]);

    await expect(run(ctx, ["a", "b"])).rejects.toThrow(
      "All nodes must belong to the same canvas",
    );
    expect(patch).not.toHaveBeenCalled();
  });

  it("still rejects nodes on a canvas the user does not own", async () => {
    const { ctx, patch } = createCtx([{ _id: id("a"), canvasId: canvasA }]);
    vi.mocked(requireAuth).mockResolvedValue({ userId: "intruder" } as never);

    await expect(run(ctx, ["a", "gone"])).rejects.toThrow("Canvas not found");
    expect(patch).not.toHaveBeenCalled();
  });

  it("is a no-op when every node is gone", async () => {
    const { ctx, patch } = createCtx([]);

    await expect(run(ctx, ["x", "y"])).resolves.toBeUndefined();
    expect(patch).not.toHaveBeenCalled();
  });
});
