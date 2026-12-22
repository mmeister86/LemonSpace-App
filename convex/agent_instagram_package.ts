/**
 * Onboarding note:
 * Materializes an Instagram Post Agent package on the canvas: editable field nodes, an optional crop node
 * for the selected visual, the instagram-post-mockup node, provenance edges from the agent and
 * policy-checked bindings into the mockup. Called by agents.createInstagramHarnessPostPackage.
 */

import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getNodeDataRecord } from "./ai_node_data";
import { mergeNodeData } from "./node_status_helpers";
import { assertConnectionPolicyForTypes } from "./nodes/validation";
import { buildInstagramPostPackageArtifacts } from "./agent_instagram_harness";
import {
  buildAgentCreatedNodeEdge,
  getAgentNodeForCanvasOrThrow,
  isMockupVisualSourceReady,
  stringFromRecord,
} from "./agent_node_helpers";

export async function createInstagramPostPackageNodes(
  ctx: MutationCtx,
  args: {
    canvasId: Id<"canvases">;
    nodeId: Id<"nodes">;
    data: Record<string, unknown>;
  },
) {
  const node = await getAgentNodeForCanvasOrThrow(ctx, args.nodeId, args.canvasId);
  const prev = getNodeDataRecord(node.data);
  const outputNodeIds = Array.isArray(prev.outputNodeIds)
    ? prev.outputNodeIds.filter((value): value is Id<"nodes"> => typeof value === "string")
    : [];
  const runId = stringFromRecord(args.data, "runId") || `${args.nodeId}:${Date.now()}`;
  const artifacts = buildInstagramPostPackageArtifacts({
    agentNodeId: args.nodeId,
    runId,
    data: args.data,
  });
  const sourceNodeIds = Array.isArray(artifacts.mockupNode.data.sourceNodeIds)
    ? artifacts.mockupNode.data.sourceNodeIds.filter(
        (value): value is string => typeof value === "string" && value.length > 0,
      )
    : [];

  const fieldNodeIds: Partial<Record<string, Id<"nodes">>> = {};
  const createdNodeIds: Id<"nodes">[] = [];
  const baseX = node.positionX + node.width + 120;
  const baseY = node.positionY;

  for (const [index, fieldNode] of artifacts.fieldNodes.entries()) {
    const fieldNodeId = await ctx.db.insert("nodes", {
      canvasId: args.canvasId,
      type: fieldNode.type,
      positionX: baseX,
      positionY: baseY + index * 190,
      width: 320,
      height: 150,
      status: "idle",
      retryCount: 0,
      data: fieldNode.data,
    });
    fieldNodeIds[fieldNode.role] = fieldNodeId;
    createdNodeIds.push(fieldNodeId);
    await ctx.db.insert(
      "edges",
      buildAgentCreatedNodeEdge({
        canvasId: args.canvasId,
        agentNodeId: args.nodeId,
        targetNodeId: fieldNodeId,
        kind: "provenance",
      }),
    );
  }

  let cropNodeId: Id<"nodes"> | null = null;
  if (artifacts.cropNode && artifacts.cropBinding) {
    const visualNodeId = artifacts.cropBinding.sourceNodeId as Id<"nodes">;
    const visualNode = await ctx.db.get(visualNodeId);
    if (
      visualNode &&
      visualNode.canvasId === args.canvasId &&
      isMockupVisualSourceReady(visualNode)
    ) {
      cropNodeId = await ctx.db.insert("nodes", {
        canvasId: args.canvasId,
        type: artifacts.cropNode.type,
        positionX: baseX + 430,
        positionY: baseY,
        width: 340,
        height: 620,
        status: "idle",
        retryCount: 0,
        data: artifacts.cropNode.data,
      });
      createdNodeIds.push(cropNodeId);
      await ctx.db.insert(
        "edges",
        buildAgentCreatedNodeEdge({
          canvasId: args.canvasId,
          agentNodeId: args.nodeId,
          targetNodeId: cropNodeId,
          kind: "provenance",
        }),
      );

      await assertConnectionPolicyForTypes(ctx, {
        sourceType: visualNode.type,
        targetType: artifacts.cropNode.type,
        targetNodeId: cropNodeId,
      });
      await ctx.db.insert("edges", {
        canvasId: args.canvasId,
        sourceNodeId: visualNodeId,
        targetNodeId: cropNodeId,
        sourceHandle: undefined,
        targetHandle: undefined,
      });
    }
  }

  const mockupNodeId = await ctx.db.insert("nodes", {
    canvasId: args.canvasId,
    type: artifacts.mockupNode.type,
    positionX: cropNodeId ? baseX + 860 : baseX + 430,
    positionY: baseY,
    width: 520,
    height: 760,
    status: "done",
    retryCount: 0,
    data: {
      ...artifacts.mockupNode.data,
      fieldNodeIds,
    },
  });
  createdNodeIds.push(mockupNodeId);
  await ctx.db.insert(
    "edges",
    buildAgentCreatedNodeEdge({
      canvasId: args.canvasId,
      agentNodeId: args.nodeId,
      targetNodeId: mockupNodeId,
      kind: "provenance",
    }),
  );

  for (const binding of artifacts.mockupBindings) {
    const sourceNodeId = fieldNodeIds[binding.role];
    if (!sourceNodeId) {
      continue;
    }
    const sourceNode = await ctx.db.get(sourceNodeId);
    if (!sourceNode) {
      throw new Error("Instagram field node missing during package binding");
    }
    await assertConnectionPolicyForTypes(ctx, {
      sourceType: sourceNode.type,
      targetType: artifacts.mockupNode.type,
      targetNodeId: mockupNodeId,
      targetHandle: binding.targetHandle,
    });
    await ctx.db.insert("edges", {
      canvasId: args.canvasId,
      sourceNodeId,
      targetNodeId: mockupNodeId,
      sourceHandle: undefined,
      targetHandle: binding.targetHandle,
    });
  }

  if (artifacts.visualBinding && cropNodeId) {
    await assertConnectionPolicyForTypes(ctx, {
      sourceType: "crop",
      targetType: artifacts.mockupNode.type,
      targetNodeId: mockupNodeId,
      targetHandle: artifacts.visualBinding.targetHandle,
    });
    await ctx.db.insert("edges", {
      canvasId: args.canvasId,
      sourceNodeId: cropNodeId,
      targetNodeId: mockupNodeId,
      sourceHandle: undefined,
      targetHandle: artifacts.visualBinding.targetHandle,
    });
  }

  await ctx.db.patch(args.nodeId, {
    data: mergeNodeData(prev, {
      outputNodeIds: [...outputNodeIds, ...createdNodeIds],
      lastRunPackageNodeId: mockupNodeId,
    }),
  });

  await ctx.db.patch(args.canvasId, { updatedAt: Date.now() });

  return {
    nodeId: mockupNodeId,
    fieldNodeIds,
    sourceNodeIds,
  };
}
