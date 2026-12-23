/**
 * Onboarding note:
 * Convex backend module for batch validation utils. Keep auth checks, ownership validation, and idempotency close to the mutation/query that touches user data.
 */

import type { Id } from "./_generated/dataModel";

type BatchNodeRecord = {
  _id: Id<"nodes">;
  canvasId: Id<"canvases">;
};

type BatchCanvasRecord = {
  _id: Id<"canvases">;
  ownerId: string;
};

type ValidateBatchArgs<N extends BatchNodeRecord> = {
  userId: string;
  nodeIds: Id<"nodes">[];
  getNodeById: (nodeId: Id<"nodes">) => Promise<N | null>;
  getCanvasById: (canvasId: Id<"canvases">) => Promise<BatchCanvasRecord | null>;
};

export async function validateBatchNodesForUserOrThrow<N extends BatchNodeRecord>(
  args: ValidateBatchArgs<N>,
): Promise<{ canvasId: Id<"canvases">; nodes: N[] }> {
  if (args.nodeIds.length === 0) {
    throw new Error("Batch must contain at least one node id");
  }

  const nodes: N[] = [];
  for (const nodeId of args.nodeIds) {
    const node = await args.getNodeById(nodeId);
    if (!node) {
      throw new Error("Node not found");
    }
    nodes.push(node);
  }

  const canvasId = nodes[0].canvasId;
  for (const node of nodes) {
    if (node.canvasId !== canvasId) {
      throw new Error("All nodes must belong to the same canvas");
    }
  }

  const canvas = await args.getCanvasById(canvasId);
  if (!canvas || canvas.ownerId !== args.userId) {
    throw new Error("Canvas not found");
  }

  return { canvasId, nodes };
}

/**
 * Variant for idempotent batch writes: node documents that no longer exist are
 * skipped instead of failing the whole batch. Nodes that exist are still checked
 * for a shared canvas and ownership. Returns `null` when every node is gone.
 */
export async function validateExistingBatchNodesForUserOrThrow<N extends BatchNodeRecord>(
  args: ValidateBatchArgs<N>,
): Promise<{ canvasId: Id<"canvases">; nodes: N[] } | null> {
  if (args.nodeIds.length === 0) {
    throw new Error("Batch must contain at least one node id");
  }

  const found = new Map<Id<"nodes">, N>();
  for (const nodeId of args.nodeIds) {
    const node = await args.getNodeById(nodeId);
    if (node) found.set(nodeId, node);
  }
  if (found.size === 0) return null;

  return await validateBatchNodesForUserOrThrow({
    ...args,
    nodeIds: [...found.keys()],
    getNodeById: async (nodeId) => found.get(nodeId) ?? null,
  });
}
