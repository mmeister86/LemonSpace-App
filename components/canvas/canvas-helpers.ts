/**
 * Onboarding note:
 * Supports the Canvas editor workflow for canvas helpers. Preserve the boundary between React Flow interaction state, Convex persistence, and local optimistic state.
 */

import type { DefaultEdgeOptions, Edge as RFEdge, Node as RFNode } from "@xyflow/react";

import {
  readCanvasOps,
  type CanvasPendingOp,
} from "@/lib/canvas-local-persistence";
import type { Id } from "@/convex/_generated/dataModel";
import type { CanvasNodeDeleteBlockReason } from "@/lib/toast";
import {
  buildGraphSnapshot,
  getSourceImageFromGraph,
} from "@/lib/canvas-render-preview";
import {
  COLLAPSED_NODE_HEIGHT,
  readNodeBypassed,
  readNodeCollapsed,
} from "@/lib/canvas-node-favorite";
import { isJsonDeepEqual } from "@/lib/json-deep-equal";
import { NODE_HANDLE_MAP } from "@/lib/canvas-utils";
import { resolveCanvasMagnetTarget } from "@/components/canvas/canvas-connection-magnetism";

export const OPTIMISTIC_NODE_PREFIX = "optimistic_";
export const OPTIMISTIC_EDGE_PREFIX = "optimistic_edge_";

type XYPosition = { x: number; y: number };

export type ComputeEdgeInsertLayoutArgs = {
  sourceNode: RFNode;
  targetNode: RFNode;
  newNodeWidth: number;
  newNodeHeight: number;
  gapPx: number;
};

export type EdgeInsertLayout = {
  insertPosition: XYPosition;
  sourcePosition?: XYPosition;
  targetPosition?: XYPosition;
};

type EdgeInsertReflowMove = {
  nodeId: string;
  positionX: number;
  positionY: number;
};

export type EdgeInsertReflowPlan = {
  moves: EdgeInsertReflowMove[];
  sourcePosition?: XYPosition;
  targetPosition?: XYPosition;
};

function readNodeDimension(node: RFNode, key: "width" | "height"): number | null {
  const nodeRecord = node as { width?: unknown; height?: unknown };
  const direct = nodeRecord[key];
  if (typeof direct === "number" && Number.isFinite(direct) && direct > 0) {
    return direct;
  }

  const styleValue = node.style?.[key];
  if (typeof styleValue === "number" && Number.isFinite(styleValue) && styleValue > 0) {
    return styleValue;
  }

  return null;
}

function readPositiveFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function projectCollapsedNodeDimensions(node: RFNode): RFNode {
  const width =
    readPositiveFiniteNumber(node.style?.width) ??
    readPositiveFiniteNumber((node as { width?: unknown }).width) ??
    readPositiveFiniteNumber(
      (node as { measured?: Partial<Record<"width", unknown>> }).measured?.width,
    ) ??
    0;

  const measured = (node as { measured?: { width?: unknown; height?: unknown } }).measured;
  if (
    (node as { width?: unknown }).width === width &&
    (node as { height?: unknown }).height === COLLAPSED_NODE_HEIGHT &&
    measured?.width === width &&
    measured?.height === COLLAPSED_NODE_HEIGHT &&
    node.style?.width === width &&
    node.style?.height === COLLAPSED_NODE_HEIGHT
  ) {
    return node;
  }

  return {
    ...node,
    width,
    height: COLLAPSED_NODE_HEIGHT,
    measured: {
      width,
      height: COLLAPSED_NODE_HEIGHT,
    },
    style: {
      ...(node.style ?? {}),
      width,
      height: COLLAPSED_NODE_HEIGHT,
    },
  };
}

function readNodeBox(node: RFNode): {
  width: number;
  height: number;
  hasDimensions: boolean;
} {
  const width = readNodeDimension(node, "width");
  const height = readNodeDimension(node, "height");
  return {
    width: width ?? 0,
    height: height ?? 0,
    hasDimensions: width !== null && height !== null,
  };
}

export function computeEdgeInsertLayout(args: ComputeEdgeInsertLayoutArgs): EdgeInsertLayout {
  const sourceBox = readNodeBox(args.sourceNode);
  const targetBox = readNodeBox(args.targetNode);
  const safeGap = Number.isFinite(args.gapPx) ? Math.max(0, args.gapPx) : 0;
  const newWidth = Number.isFinite(args.newNodeWidth) ? Math.max(0, args.newNodeWidth) : 0;
  const newHeight = Number.isFinite(args.newNodeHeight) ? Math.max(0, args.newNodeHeight) : 0;

  const sourceCenter = {
    x: args.sourceNode.position.x + sourceBox.width / 2,
    y: args.sourceNode.position.y + sourceBox.height / 2,
  };
  const targetCenter = {
    x: args.targetNode.position.x + targetBox.width / 2,
    y: args.targetNode.position.y + targetBox.height / 2,
  };

  const midpoint = {
    x: (sourceCenter.x + targetCenter.x) / 2,
    y: (sourceCenter.y + targetCenter.y) / 2,
  };

  const layout: EdgeInsertLayout = {
    insertPosition: {
      x: midpoint.x - newWidth / 2,
      y: midpoint.y - newHeight / 2,
    },
  };

  if (!sourceBox.hasDimensions || !targetBox.hasDimensions) {
    return layout;
  }

  const axisDx = targetCenter.x - sourceCenter.x;
  const axisDy = targetCenter.y - sourceCenter.y;
  const axisLength = Math.hypot(axisDx, axisDy);
  if (axisLength <= Number.EPSILON) {
    return layout;
  }

  const ux = axisDx / axisLength;
  const uy = axisDy / axisLength;

  const extentAlongAxis = (width: number, height: number): number =>
    Math.abs(ux) * (width / 2) + Math.abs(uy) * (height / 2);

  const sourceExtent = extentAlongAxis(sourceBox.width, sourceBox.height);
  const targetExtent = extentAlongAxis(targetBox.width, targetBox.height);
  const newExtent = extentAlongAxis(newWidth, newHeight);
  const halfAxisLength = axisLength / 2;

  const sourceShift = Math.max(0, sourceExtent + newExtent + safeGap - halfAxisLength);
  const targetShift = Math.max(0, targetExtent + newExtent + safeGap - halfAxisLength);

  if (sourceShift > 0) {
    layout.sourcePosition = {
      x: args.sourceNode.position.x - ux * sourceShift,
      y: args.sourceNode.position.y - uy * sourceShift,
    };
  }

  if (targetShift > 0) {
    layout.targetPosition = {
      x: args.targetNode.position.x + ux * targetShift,
      y: args.targetNode.position.y + uy * targetShift,
    };
  }

  return layout;
}

function collectReachableNodeIds(args: {
  startNodeId: string;
  adjacency: Map<string, string[]>;
}): Set<string> {
  const visited = new Set<string>();
  const queue: string[] = [args.startNodeId];

  while (queue.length > 0) {
    const nodeId = queue.shift();
    if (!nodeId || visited.has(nodeId)) {
      continue;
    }

    visited.add(nodeId);
    const next = args.adjacency.get(nodeId) ?? [];
    for (const candidate of next) {
      if (!visited.has(candidate)) {
        queue.push(candidate);
      }
    }
  }

  return visited;
}

export function computeEdgeInsertReflowPlan(args: {
  nodes: RFNode[];
  edges: RFEdge[];
  splitEdge: RFEdge;
  sourceNode: RFNode;
  targetNode: RFNode;
  newNodeWidth: number;
  newNodeHeight: number;
  gapPx: number;
}): EdgeInsertReflowPlan {
  const layout = computeEdgeInsertLayout({
    sourceNode: args.sourceNode,
    targetNode: args.targetNode,
    newNodeWidth: args.newNodeWidth,
    newNodeHeight: args.newNodeHeight,
    gapPx: args.gapPx,
  });

  const sourcePosition = layout.sourcePosition;
  const targetPosition = layout.targetPosition;

  if (!sourcePosition && !targetPosition) {
    return {
      moves: [],
      sourcePosition,
      targetPosition,
    };
  }

  const sourceDx = sourcePosition ? sourcePosition.x - args.sourceNode.position.x : 0;
  const sourceDy = sourcePosition ? sourcePosition.y - args.sourceNode.position.y : 0;
  const targetDx = targetPosition ? targetPosition.x - args.targetNode.position.x : 0;
  const targetDy = targetPosition ? targetPosition.y - args.targetNode.position.y : 0;

  const incomingByTarget = new Map<string, string[]>();
  const outgoingBySource = new Map<string, string[]>();

  for (const edge of args.edges) {
    const incoming = incomingByTarget.get(edge.target) ?? [];
    incoming.push(edge.source);
    incomingByTarget.set(edge.target, incoming);

    const outgoing = outgoingBySource.get(edge.source) ?? [];
    outgoing.push(edge.target);
    outgoingBySource.set(edge.source, outgoing);
  }

  const upstreamIds = collectReachableNodeIds({
    startNodeId: args.splitEdge.source,
    adjacency: incomingByTarget,
  });
  const downstreamIds = collectReachableNodeIds({
    startNodeId: args.splitEdge.target,
    adjacency: outgoingBySource,
  });

  const deltaByNodeId = new Map<string, { dx: number; dy: number }>();

  for (const nodeId of upstreamIds) {
    const previous = deltaByNodeId.get(nodeId);
    deltaByNodeId.set(nodeId, {
      dx: (previous?.dx ?? 0) + sourceDx,
      dy: (previous?.dy ?? 0) + sourceDy,
    });
  }

  for (const nodeId of downstreamIds) {
    const previous = deltaByNodeId.get(nodeId);
    deltaByNodeId.set(nodeId, {
      dx: (previous?.dx ?? 0) + targetDx,
      dy: (previous?.dy ?? 0) + targetDy,
    });
  }

  const moves: EdgeInsertReflowMove[] = [];

  for (const node of args.nodes) {
    const delta = deltaByNodeId.get(node.id);
    if (!delta) {
      continue;
    }

    if (Math.abs(delta.dx) <= Number.EPSILON && Math.abs(delta.dy) <= Number.EPSILON) {
      continue;
    }

    moves.push({
      nodeId: node.id,
      positionX: node.position.x + delta.dx,
      positionY: node.position.y + delta.dy,
    });
  }

  return {
    moves,
    sourcePosition,
    targetPosition,
  };
}

export function createCanvasOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

/** @xyflow/react default minZoom ist 0.5 — dreimal weiter raus für große Boards. */
export const CANVAS_MIN_ZOOM = 0.5 / 3;

export function isOptimisticNodeId(id: string): boolean {
  return id.startsWith(OPTIMISTIC_NODE_PREFIX);
}

export function isOptimisticEdgeId(id: string): boolean {
  return id.startsWith(OPTIMISTIC_EDGE_PREFIX);
}

export function clientRequestIdFromOptimisticNodeId(id: string): string | null {
  if (!isOptimisticNodeId(id)) return null;
  const suffix = id.slice(OPTIMISTIC_NODE_PREFIX.length);
  return suffix.length > 0 ? suffix : null;
}

/** Entspricht `optimistic_edge_${clientRequestId}` im createNodeWithEdge*-Optimistic-Update. */
export function clientRequestIdFromOptimisticEdgeId(id: string): string | null {
  if (!isOptimisticEdgeId(id)) return null;
  const suffix = id.slice(OPTIMISTIC_EDGE_PREFIX.length);
  return suffix.length > 0 ? suffix : null;
}

/** Gleiche Handle-Normalisierung wie bei convexEdgeToRF — für Signatur-Vergleich/Carry-over. */
function sanitizeHandleForEdgeSignature(h: string | null | undefined): string {
  if (h === undefined || h === null || h === "null") return "";
  return h;
}

export function rfEdgeConnectionSignature(edge: RFEdge): string {
  return `${edge.source}|${edge.target}|${sanitizeHandleForEdgeSignature(edge.sourceHandle)}|${sanitizeHandleForEdgeSignature(edge.targetHandle)}`;
}

export function getNodeDeleteBlockReason(
  node: RFNode,
): CanvasNodeDeleteBlockReason | null {
  void node;
  return null;
}

export function getConnectEndClientPoint(
  event: MouseEvent | TouchEvent,
): { x: number; y: number } | null {
  if ("clientX" in event && typeof event.clientX === "number") {
    return { x: event.clientX, y: event.clientY };
  }
  const t = (event as TouchEvent).changedTouches?.[0];
  if (t) return { x: t.clientX, y: t.clientY };
  return null;
}

export type DroppedConnectionTarget = {
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle?: string;
  targetHandle?: string;
};

function describeConnectionDebugElement(element: Element): Record<string, unknown> {
  if (!(element instanceof HTMLElement)) {
    return {
      tagName: element.tagName.toLowerCase(),
    };
  }

  return {
    tagName: element.tagName.toLowerCase(),
    id: element.id || undefined,
    dataId: element.dataset.id || undefined,
    className: element.className || undefined,
  };
}

export function logCanvasConnectionDebug(
  event: string,
  payload: Record<string, unknown>,
): void {
  if (process.env.NODE_ENV !== "development") {
    return;
  }

  console.info("[Canvas connection debug]", event, payload);
}

function getNodeElementAtClientPoint(
  point: { x: number; y: number },
  elementsAtPoint?: Element[],
): HTMLElement | null {
  if (typeof document === "undefined") {
    return null;
  }

  const hit = (elementsAtPoint ?? document.elementsFromPoint(point.x, point.y)).find(
    (element) => {
      if (!(element instanceof HTMLElement)) return false;
      return (
        element.classList.contains("react-flow__node") &&
        typeof element.dataset.id === "string" &&
        element.dataset.id.length > 0
      );
    },
  );

  return hit instanceof HTMLElement ? hit : null;
}

function getCompareBodyDropTargetHandle(args: {
  point: { x: number; y: number };
  nodeElement: HTMLElement;
  targetNodeId: string;
  edges: RFEdge[];
}): string | undefined {
  const { point, nodeElement, targetNodeId, edges } = args;
  const rect = nodeElement.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const incomingEdges = edges.filter(
    (edge) => edge.target === targetNodeId && edge.className !== "temp",
  );
  const leftTaken = incomingEdges.some((edge) => edge.targetHandle === "left");
  const rightTaken = incomingEdges.some((edge) => edge.targetHandle === "right");

  if (!leftTaken && !rightTaken) {
    return point.y < midY ? "left" : "right";
  }

  if (!leftTaken) {
    return "left";
  }

  if (!rightTaken) {
    return "right";
  }

  return point.y < midY ? "left" : "right";
}

export function resolveDroppedConnectionTarget(args: {
  point: { x: number; y: number };
  fromNodeId: string;
  fromHandleId?: string;
  fromHandleType: "source" | "target";
  nodes: RFNode[];
  edges: RFEdge[];
}): DroppedConnectionTarget | null {
  const elementsAtPoint =
    typeof document === "undefined"
      ? []
      : document.elementsFromPoint(args.point.x, args.point.y);
  const nodeElement = getNodeElementAtClientPoint(args.point, elementsAtPoint);
  if (nodeElement) {
    const targetNodeId = nodeElement.dataset.id;
    if (!targetNodeId) {
      logCanvasConnectionDebug("drop-target:node-missing-data-id", {
        point: args.point,
        fromNodeId: args.fromNodeId,
        fromHandleId: args.fromHandleId ?? null,
        fromHandleType: args.fromHandleType,
        nodeElement: describeConnectionDebugElement(nodeElement),
      });
      return null;
    }

    const targetNode = args.nodes.find((node) => node.id === targetNodeId);
    if (!targetNode) {
      logCanvasConnectionDebug("drop-target:node-not-in-state", {
        point: args.point,
        fromNodeId: args.fromNodeId,
        fromHandleId: args.fromHandleId ?? null,
        fromHandleType: args.fromHandleType,
        targetNodeId,
        nodeCount: args.nodes.length,
        nodeElement: describeConnectionDebugElement(nodeElement),
      });
      return null;
    }

    const handles = NODE_HANDLE_MAP[targetNode.type ?? ""];

    if (args.fromHandleType === "source") {
      const droppedConnection = {
        sourceNodeId: args.fromNodeId,
        targetNodeId,
        sourceHandle: args.fromHandleId,
        targetHandle:
          targetNode.type === "compare"
            ? getCompareBodyDropTargetHandle({
                point: args.point,
                nodeElement,
                targetNodeId,
                edges: args.edges,
              })
            : handles?.target,
      };

      logCanvasConnectionDebug("drop-target:node-detected", {
        point: args.point,
        fromNodeId: args.fromNodeId,
        fromHandleId: args.fromHandleId ?? null,
        fromHandleType: args.fromHandleType,
        targetNodeId,
        targetNodeType: targetNode.type ?? null,
        nodeElement: describeConnectionDebugElement(nodeElement),
        resolvedConnection: droppedConnection,
      });

      return droppedConnection;
    }

    const droppedConnection = {
      sourceNodeId: targetNodeId,
      targetNodeId: args.fromNodeId,
      sourceHandle: handles?.source,
      targetHandle: args.fromHandleId,
    };

    logCanvasConnectionDebug("drop-target:node-detected", {
      point: args.point,
      fromNodeId: args.fromNodeId,
      fromHandleId: args.fromHandleId ?? null,
      fromHandleType: args.fromHandleType,
      targetNodeId,
      targetNodeType: targetNode.type ?? null,
      nodeElement: describeConnectionDebugElement(nodeElement),
      resolvedConnection: droppedConnection,
    });

    return droppedConnection;
  }

  const magnetTarget = resolveCanvasMagnetTarget({
    point: args.point,
    fromNodeId: args.fromNodeId,
    fromHandleId: args.fromHandleId,
    fromHandleType: args.fromHandleType,
    nodes: args.nodes,
    edges: args.edges,
  });

  if (!magnetTarget) {
    logCanvasConnectionDebug("drop-target:node-missed", {
      point: args.point,
      fromNodeId: args.fromNodeId,
      fromHandleId: args.fromHandleId ?? null,
      fromHandleType: args.fromHandleType,
      elementsAtPoint: elementsAtPoint.slice(0, 6).map(describeConnectionDebugElement),
    });
    return null;
  }

  if (args.fromHandleType === "source") {
    const droppedConnection = {
      sourceNodeId: args.fromNodeId,
      targetNodeId: magnetTarget.nodeId,
      sourceHandle: args.fromHandleId,
      targetHandle: magnetTarget.handleId,
    };

    logCanvasConnectionDebug("drop-target:magnet-detected", {
      point: args.point,
      fromNodeId: args.fromNodeId,
      fromHandleId: args.fromHandleId ?? null,
      fromHandleType: args.fromHandleType,
      magnetTarget,
      resolvedConnection: droppedConnection,
    });

    return droppedConnection;
  }

  const droppedConnection = {
    sourceNodeId: magnetTarget.nodeId,
    targetNodeId: args.fromNodeId,
    sourceHandle: magnetTarget.handleId,
    targetHandle: args.fromHandleId,
  };

  logCanvasConnectionDebug("drop-target:magnet-detected", {
    point: args.point,
    fromNodeId: args.fromNodeId,
    fromHandleId: args.fromHandleId ?? null,
    fromHandleType: args.fromHandleType,
    magnetTarget,
    resolvedConnection: droppedConnection,
  });

  return droppedConnection;
}

/** Kanten-Split nach Drag: wartet auf echte Node-ID, wenn der Knoten noch optimistisch ist. */
export type PendingEdgeSplit = {
  intersectedEdgeId: Id<"edges">;
  sourceNodeId: Id<"nodes">;
  targetNodeId: Id<"nodes">;
  intersectedSourceHandle?: string;
  intersectedTargetHandle?: string;
  middleSourceHandle?: string;
  middleTargetHandle?: string;
  positionX: number;
  positionY: number;
};

const COMPARE_ENDPOINT_ABSENT_WHEN_BYPASSED_TYPES = new Set([
  "image",
  "ai-image",
  "asset",
  "video",
  "asset-video",
  "ai-video",
  "change-camera",
  "render",
  "mixer",
  "compare",
  "frame",
  "group",
  "text",
  "note",
]);

function isCompareEndpointAbsentWhenBypassed(node: { type?: string; data?: unknown }): boolean {
  return (
    readNodeBypassed(node.data) &&
    COMPARE_ENDPOINT_ABSENT_WHEN_BYPASSED_TYPES.has(node.type ?? "")
  );
}

function resolveStorageFallbackUrl(storageId: string): string | undefined {
  const convexBaseUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexBaseUrl) {
    return undefined;
  }

  try {
    return new URL(`/api/storage/${storageId}`, convexBaseUrl).toString();
  } catch {
    return undefined;
  }
}

export function withResolvedCompareData(nodes: RFNode[], edges: RFEdge[]): RFNode[] {
  const persistedEdges = edges.filter((edge) => edge.className !== "temp");
  const graph = buildGraphSnapshot(
    nodes.map((node) => ({
      id: node.id,
      type: node.type ?? "",
      data: node.data,
    })),
    persistedEdges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? undefined,
      targetHandle: edge.targetHandle ?? undefined,
      className: edge.className ?? undefined,
    })),
  );

  const resolveImageFromNode = (node: RFNode): string | undefined => {
    if (readNodeBypassed(node.data)) {
      return undefined;
    }

    const nodeData = node.data as { url?: string; previewUrl?: string };
    if (typeof nodeData.url === "string" && nodeData.url.length > 0) {
      return nodeData.url;
    }
    if (typeof nodeData.previewUrl === "string" && nodeData.previewUrl.length > 0) {
      return nodeData.previewUrl;
    }
    return undefined;
  };

  const resolveRenderOutputUrl = (node: RFNode): string | undefined => {
    if (readNodeBypassed(node.data)) {
      return undefined;
    }

    const nodeData = node.data as {
      url?: string;
      lastUploadUrl?: string;
      storageId?: string;
      lastUploadStorageId?: string;
    };

    if (typeof nodeData.lastUploadUrl === "string" && nodeData.lastUploadUrl.length > 0) {
      return nodeData.lastUploadUrl;
    }

    if (typeof nodeData.url === "string" && nodeData.url.length > 0) {
      return nodeData.url;
    }

    const storageId =
      typeof nodeData.storageId === "string"
        ? nodeData.storageId
        : typeof nodeData.lastUploadStorageId === "string"
          ? nodeData.lastUploadStorageId
          : undefined;

    if (storageId) {
      return resolveStorageFallbackUrl(storageId);
    }

    return undefined;
  };

  const resolvePipelineImageUrl = (sourceNode: RFNode): string | undefined => {
    const direct = resolveImageFromNode(sourceNode);
    if (direct) {
      return direct;
    }

    return (
      getSourceImageFromGraph(graph, {
        nodeId: sourceNode.id,
        isSourceNode: (node) =>
          node.type === "image" ||
          node.type === "ai-image" ||
          node.type === "asset" ||
          node.type === "render",
        getSourceImageFromNode: (node) => {
          const candidate = graph.nodesById.get(node.id);
          if (!candidate) return null;
          return resolveImageFromNode(candidate as RFNode) ?? null;
        },
      }) ?? undefined
    );
  };

  let hasNodeUpdates = false;

  const nextNodes = nodes.map((node) => {
    if (node.type !== "compare") return node;

    const incoming = graph.incomingEdgesByTarget.get(node.id) ?? [];
    let leftUrl: string | undefined;
    let rightUrl: string | undefined;
    let leftLabel: string | undefined;
    let rightLabel: string | undefined;

    for (const edge of incoming) {
      const source = graph.nodesById.get(edge.source);
      if (!source) continue;
      if (isCompareEndpointAbsentWhenBypassed(source)) continue;

      const srcData = source.data as { url?: string; label?: string };
      const sourceDataRecord = source.data as Record<string, unknown>;
      const storageIdCandidate =
        typeof sourceDataRecord.storageId === "string"
          ? sourceDataRecord.storageId
          : typeof sourceDataRecord.lastUploadStorageId === "string"
            ? sourceDataRecord.lastUploadStorageId
            : undefined;
      const hasSourceUrl = typeof srcData.url === "string" && srcData.url.length > 0;
      let resolvedUrl =
        source.type === "render"
          ? resolveRenderOutputUrl(source as RFNode)
          : resolvePipelineImageUrl(source as RFNode);
      if (
        resolvedUrl === undefined &&
        !hasSourceUrl &&
        storageIdCandidate !== undefined
      ) {
        resolvedUrl = resolveStorageFallbackUrl(storageIdCandidate);
      }

      if (edge.targetHandle === "left") {
        leftUrl = resolvedUrl;
        leftLabel = srcData.label ?? source.type ?? "Before";
      } else if (edge.targetHandle === "right") {
        rightUrl = resolvedUrl;
        rightLabel = srcData.label ?? source.type ?? "After";
      }
    }

    const current = node.data as {
      leftUrl?: string;
      rightUrl?: string;
      leftLabel?: string;
      rightLabel?: string;
    };

    if (
      current.leftUrl === leftUrl &&
      current.rightUrl === rightUrl &&
      current.leftLabel === leftLabel &&
      current.rightLabel === rightLabel
    ) {
      return node;
    }

    hasNodeUpdates = true;

    return {
      ...node,
      data: { ...node.data, leftUrl, rightUrl, leftLabel, rightLabel },
    };
  });

  return hasNodeUpdates ? nextNodes : nodes;
}

export function getMiniMapNodeColor(node: RFNode): string {
  return node.type === "frame" ? "transparent" : "#6366f1";
}

export function getMiniMapNodeStrokeColor(node: RFNode): string {
  return node.type === "frame" ? "transparent" : "#4f46e5";
}

export const DEFAULT_EDGE_OPTIONS: DefaultEdgeOptions = {
  interactionWidth: 75,
};

export const EDGE_INTERSECTION_HIGHLIGHT_STYLE: NonNullable<RFEdge["style"]> = {
  stroke: "var(--xy-edge-stroke)",
  strokeWidth: 2,
};

export const GENERATION_FAILURE_WINDOW_MS = 5 * 60 * 1000;
export const GENERATION_FAILURE_THRESHOLD = 3;

function getEdgeIdFromInteractionElement(element: Element): string | null {
  const edgeContainer = element.closest(".react-flow__edge");
  if (!edgeContainer) return null;

  const dataId = edgeContainer.getAttribute("data-id");
  if (dataId) return dataId;

  const domId = edgeContainer.getAttribute("id");
  if (domId?.startsWith("reactflow__edge-")) {
    return domId.slice("reactflow__edge-".length);
  }

  return null;
}

export function getNodeCenterClientPosition(nodeId: string): { x: number; y: number } | null {
  const nodeElement = Array.from(
    document.querySelectorAll<HTMLElement>(".react-flow__node"),
  ).find((element) => element.dataset.id === nodeId);

  if (!nodeElement) return null;

  const rect = nodeElement.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

export function getIntersectedEdgeId(point: { x: number; y: number }): string | null {
  const interactionElement = document
    .elementsFromPoint(point.x, point.y)
    .find((element) => element.classList.contains("react-flow__edge-interaction"));

  if (!interactionElement) {
    return null;
  }

  return getEdgeIdFromInteractionElement(interactionElement);
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.closest("input, textarea, select, [contenteditable=true]") !== null;
}

export function getSingleCharacterHotkey(event: { key?: string; type: string }): string {
  if (typeof event.key !== "string") {
    console.warn("[Canvas] keyboard event missing string key", {
      eventType: event.type,
      key: event.key,
    });
    return "";
  }

  return event.key.length === 1 ? event.key.toLowerCase() : "";
}

export function isCanvasSelectAllHotkey(event: {
  key?: string;
  type: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | null;
}): boolean {
  if (!event.metaKey && !event.ctrlKey) return false;
  if (event.altKey || event.shiftKey) return false;
  if (isEditableKeyboardTarget(event.target)) return false;
  return getSingleCharacterHotkey(event) === "a";
}

export function selectAllCanvasNodes(nodes: RFNode[]): RFNode[] {
  return nodes.map((node) => (node.selected ? node : { ...node, selected: true }));
}

export function deselectCanvasEdges(edges: RFEdge[]): RFEdge[] {
  return edges.map((edge) => (edge.selected ? { ...edge, selected: false } : edge));
}

export function isEdgeCuttable(edge: RFEdge): boolean {
  if (edge.className === "temp") return false;
  if (isOptimisticEdgeId(edge.id)) return false;
  return true;
}

/** Abstand in px zwischen Abtastpunkten beim Durchschneiden (kleiner = zuverlässiger bei schnellen Bewegungen). */
const SCISSORS_SEGMENT_SAMPLE_STEP_PX = 4;

function addCuttableEdgeIdAtClientPoint(
  clientX: number,
  clientY: number,
  edgesList: RFEdge[],
  strokeIds: Set<string>,
): void {
  const id = getIntersectedEdgeId({ x: clientX, y: clientY });
  if (!id) return;
  const found = edgesList.find((e) => e.id === id);
  if (found && isEdgeCuttable(found)) strokeIds.add(id);
}

/** Alle Kanten erfassen, deren Hit-Zone die Strecke von (x0,y0) nach (x1,y1) schneidet. */
export function collectCuttableEdgesAlongScreenSegment(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  edgesList: RFEdge[],
  strokeIds: Set<string>,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.5) {
    addCuttableEdgeIdAtClientPoint(x1, y1, edgesList, strokeIds);
    return;
  }
  const steps = Math.max(1, Math.ceil(dist / SCISSORS_SEGMENT_SAMPLE_STEP_PX));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    addCuttableEdgeIdAtClientPoint(
      x0 + dx * t,
      y0 + dy * t,
      edgesList,
      strokeIds,
    );
  }
}

export function hasHandleKey(
  handles: { source?: string; target?: string } | undefined,
  key: "source" | "target",
): boolean {
  if (!handles) return false;
  return Object.prototype.hasOwnProperty.call(handles, key);
}

export function normalizeHandle(handle: string | null | undefined): string | undefined {
  return handle ?? undefined;
}

function shallowEqualRecord(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);

  if (aKeys.length !== bKeys.length) return false;

  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }

  return true;
}

/** Solange der Server noch die Erstellposition liefert, lokale Zielposition nach Pending-Move halten. */
const POSITION_PIN_EPS = 0.5;

export function positionsMatchPin(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return Math.abs(a.x - b.x) <= POSITION_PIN_EPS && Math.abs(a.y - b.y) <= POSITION_PIN_EPS;
}

export function applyPinnedNodePositions(
  nodes: RFNode[],
  pinned: Map<string, { x: number; y: number }>,
): RFNode[] {
  return nodes.map((node) => {
    const pin = pinned.get(node.id);
    if (!pin) return node;
    if (positionsMatchPin(node.position, pin)) {
      pinned.delete(node.id);
      return node;
    }
    return { ...node, position: { x: pin.x, y: pin.y } };
  });
}

export function applyPinnedNodePositionsReadOnly(
  nodes: RFNode[],
  pinned: ReadonlyMap<string, { x: number; y: number }>,
): RFNode[] {
  return nodes.map((node) => {
    const pin = pinned.get(node.id);
    if (!pin) return node;
    if (positionsMatchPin(node.position, pin)) return node;
    return { ...node, position: { x: pin.x, y: pin.y } };
  });
}

function isMoveNodeOpPayload(
  payload: unknown,
): payload is { nodeId: Id<"nodes">; positionX: number; positionY: number } {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return (
    typeof record.nodeId === "string" &&
    typeof record.positionX === "number" &&
    typeof record.positionY === "number"
  );
}

function isBatchMoveNodesOpPayload(
  payload: unknown,
): payload is {
  moves: { nodeId: Id<"nodes">; positionX: number; positionY: number }[];
} {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  if (!Array.isArray(record.moves)) return false;
  return record.moves.every(isMoveNodeOpPayload);
}

function isSplitEdgeAtExistingNodeOpPayload(
  payload: unknown,
): payload is {
  middleNodeId: Id<"nodes">;
  positionX?: number;
  positionY?: number;
} {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  if (typeof record.middleNodeId !== "string") return false;
  const hasPositionX =
    record.positionX === undefined || typeof record.positionX === "number";
  const hasPositionY =
    record.positionY === undefined || typeof record.positionY === "number";
  return hasPositionX && hasPositionY;
}

function isRemoveEdgeOpPayload(
  payload: unknown,
): payload is {
  edgeId: Id<"edges">;
} {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return typeof record.edgeId === "string";
}

function isBatchRemoveNodesOpPayload(
  payload: unknown,
): payload is {
  nodeIds: Id<"nodes">[];
} {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return (
    Array.isArray(record.nodeIds) &&
    record.nodeIds.every((nodeId) => typeof nodeId === "string")
  );
}

function isResizeNodeOpPayload(
  payload: unknown,
): payload is {
  nodeId: Id<"nodes">;
  width: number;
  height: number;
} {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return (
    typeof record.nodeId === "string" &&
    typeof record.width === "number" &&
    Number.isFinite(record.width) &&
    typeof record.height === "number" &&
    Number.isFinite(record.height)
  );
}

function isSplitEdgeOpPayload(
  payload: unknown,
): payload is {
  splitEdgeId: Id<"edges">;
} {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return typeof record.splitEdgeId === "string";
}

type PendingMovePins = Map<string, { x: number; y: number }>;
type PendingNodeSizePins = Map<string, { width: number; height: number }>;

function derivePendingMovePins(ops: readonly CanvasPendingOp[]): PendingMovePins {
  const pins: PendingMovePins = new Map();
  for (const op of ops) {
    if (op.type === "moveNode" && isMoveNodeOpPayload(op.payload)) {
      pins.set(op.payload.nodeId as string, {
        x: op.payload.positionX,
        y: op.payload.positionY,
      });
      continue;
    }
    if (op.type === "batchMoveNodes" && isBatchMoveNodesOpPayload(op.payload)) {
      for (const move of op.payload.moves) {
        pins.set(move.nodeId as string, {
          x: move.positionX,
          y: move.positionY,
        });
      }
      continue;
    }
    if (
      op.type === "splitEdgeAtExistingNode" &&
      isSplitEdgeAtExistingNodeOpPayload(op.payload) &&
      op.payload.positionX !== undefined &&
      op.payload.positionY !== undefined
    ) {
      pins.set(op.payload.middleNodeId as string, {
        x: op.payload.positionX,
        y: op.payload.positionY,
      });
    }
  }
  return pins;
}

function derivePendingRemovedEdgeIds(
  ops: readonly CanvasPendingOp[],
): Set<string> {
  const edgeIds = new Set<string>();
  for (const op of ops) {
    if (op.type === "removeEdge" && isRemoveEdgeOpPayload(op.payload)) {
      edgeIds.add(op.payload.edgeId as string);
      continue;
    }
    if (
      (op.type === "createNodeWithEdgeSplit" ||
        op.type === "splitEdgeAtExistingNode") &&
      isSplitEdgeOpPayload(op.payload)
    ) {
      edgeIds.add(op.payload.splitEdgeId as string);
    }
  }
  return edgeIds;
}

function derivePendingRemovedNodeIds(
  ops: readonly CanvasPendingOp[],
): Set<string> {
  const nodeIds = new Set<string>();
  for (const op of ops) {
    if (op.type !== "batchRemoveNodes" || !isBatchRemoveNodesOpPayload(op.payload)) {
      continue;
    }
    for (const nodeId of op.payload.nodeIds) {
      nodeIds.add(nodeId as string);
    }
  }
  return nodeIds;
}

function derivePendingNodeSizePins(
  ops: readonly CanvasPendingOp[],
  removedNodeIds: ReadonlySet<string>,
): PendingNodeSizePins {
  const pins: PendingNodeSizePins = new Map();
  for (const op of ops) {
    if (op.type !== "resizeNode" || !isResizeNodeOpPayload(op.payload)) {
      continue;
    }
    const nodeId = op.payload.nodeId as string;
    if (removedNodeIds.has(nodeId)) {
      continue;
    }
    pins.set(nodeId, {
      width: op.payload.width,
      height: op.payload.height,
    });
  }
  return pins;
}

export function getPendingMovePinsFromLocalOps(canvasId: string): PendingMovePins {
  return derivePendingMovePins(readCanvasOps(canvasId));
}

export function getPendingRemovedEdgeIdsFromLocalOps(
  canvasId: string,
): Set<string> {
  return derivePendingRemovedEdgeIds(readCanvasOps(canvasId));
}

export function getPendingRemovedNodeIdsFromLocalOps(
  canvasId: string,
): Set<string> {
  return derivePendingRemovedNodeIds(readCanvasOps(canvasId));
}

export function getPendingNodeSizePinsFromLocalOps(
  canvasId: string,
): PendingNodeSizePins {
  const ops = readCanvasOps(canvasId);
  return derivePendingNodeSizePins(ops, derivePendingRemovedNodeIds(ops));
}

/** Reads the local op list once and derives all four pending-op projections from it. */
export function getPendingLocalOpsProjection(canvasId: string): {
  removedEdgeIds: Set<string>;
  removedNodeIds: Set<string>;
  movePins: PendingMovePins;
  nodeSizePins: PendingNodeSizePins;
} {
  const ops = readCanvasOps(canvasId);
  const removedNodeIds = derivePendingRemovedNodeIds(ops);
  return {
    removedEdgeIds: derivePendingRemovedEdgeIds(ops),
    removedNodeIds,
    movePins: derivePendingMovePins(ops),
    nodeSizePins: derivePendingNodeSizePins(ops, removedNodeIds),
  };
}

export function mergeNodesPreservingLocalState(
  previousNodes: RFNode[],
  incomingNodes: RFNode[],
  realIdByClientRequest?: ReadonlyMap<string, Id<"nodes">>,
  /** Nach `onNodesChange` (position) bis `onNodeDragStop`: lokalen Stand gegen veralteten Convex-Snapshot bevorzugen. */
  preferLocalPositionForNodeIds?: ReadonlySet<string>,
): RFNode[] {
  const previousById = new Map(previousNodes.map((node) => [node.id, node]));

  const optimisticPredecessorByRealId = new Map<string, RFNode>();
  if (realIdByClientRequest && realIdByClientRequest.size > 0) {
    for (const [clientRequestId, realId] of realIdByClientRequest) {
      const optId = `${OPTIMISTIC_NODE_PREFIX}${clientRequestId}`;
      const pred = previousById.get(optId);
      if (pred) {
        optimisticPredecessorByRealId.set(realId as string, pred);
      }
    }
  }

  return incomingNodes.map((incomingNode) => {
    const incomingData = incomingNode.data as Record<string, unknown>;
    const incomingIsCollapsed = readNodeCollapsed(incomingData);
    const projectIncomingCollapsedDimensions = (node: RFNode): RFNode => {
      if (!incomingIsCollapsed) return node;
      return projectCollapsedNodeDimensions(node);
    };

    const handoffPrev = optimisticPredecessorByRealId.get(incomingNode.id);
    if (handoffPrev) {
      return projectIncomingCollapsedDimensions({
        ...incomingNode,
        position: handoffPrev.position,
        selected: handoffPrev.selected,
        dragging: handoffPrev.dragging,
      });
    }

    const previousNode = previousById.get(incomingNode.id);
    if (!previousNode) {
      return projectIncomingCollapsedDimensions(incomingNode);
    }

    const previousData = previousNode.data as Record<string, unknown>;
    const previousWidth = previousNode.style?.width;
    const previousHeight = previousNode.style?.height;
    const incomingWidth = incomingNode.style?.width;
    const incomingHeight = incomingNode.style?.height;

    const isStructurallyEqual =
      previousNode.type === incomingNode.type &&
      previousNode.parentId === incomingNode.parentId &&
      previousNode.zIndex === incomingNode.zIndex &&
      previousNode.position.x === incomingNode.position.x &&
      previousNode.position.y === incomingNode.position.y &&
      previousWidth === incomingWidth &&
      previousHeight === incomingHeight &&
      isJsonDeepEqual(previousData, incomingData);

    if (isStructurallyEqual) {
      const styleUnchanged = shallowEqualRecord(
        (previousNode.style ?? {}) as Record<string, unknown>,
        (incomingNode.style ?? {}) as Record<string, unknown>,
      );
      return projectIncomingCollapsedDimensions(
        styleUnchanged ? previousNode : { ...previousNode, style: incomingNode.style },
      );
    }

    if (incomingNode.type === "prompt") {
      const prevW =
        typeof previousNode.style?.width === "number" ? previousNode.style.width : null;
      const prevH =
        typeof previousNode.style?.height === "number" ? previousNode.style.height : null;
      const inW =
        typeof incomingNode.style?.width === "number" ? incomingNode.style.width : null;
      const inH =
        typeof incomingNode.style?.height === "number" ? incomingNode.style.height : null;
      void prevW;
      void prevH;
      void inW;
      void inH;
    }

    const previousResizing =
      typeof (previousNode as { resizing?: boolean }).resizing === "boolean"
        ? (previousNode as { resizing?: boolean }).resizing
        : false;
    const preferLocalPosition =
      Boolean(previousNode.dragging) ||
      (preferLocalPositionForNodeIds?.has(incomingNode.id) ?? false);
    const isMediaNode =
      incomingNode.type === "asset" ||
      incomingNode.type === "image" ||
      incomingNode.type === "ai-image";
    const parentChanged = previousNode.parentId !== incomingNode.parentId;
    const shouldPreserveInteractivePosition =
      !incomingIsCollapsed &&
      !parentChanged &&
      isMediaNode &&
      (Boolean(previousNode.selected) ||
        Boolean(previousNode.dragging) ||
        previousResizing);
    const shouldPreserveInteractiveSize =
      !incomingIsCollapsed &&
      isMediaNode &&
      (Boolean(previousNode.dragging) || previousResizing);

    const previousStyleWidth =
      typeof previousNode.style?.width === "number" ? previousNode.style.width : null;
    const previousStyleHeight =
      typeof previousNode.style?.height === "number" ? previousNode.style.height : null;
    const incomingStyleWidth =
      typeof incomingNode.style?.width === "number" ? incomingNode.style.width : null;
    const incomingStyleHeight =
      typeof incomingNode.style?.height === "number" ? incomingNode.style.height : null;
    const isAssetSeedSize = previousStyleWidth === 260 && previousStyleHeight === 240;
    const isImageSeedSize = previousStyleWidth === 280 && previousStyleHeight === 200;
    const canApplySeedSizeCorrection =
      isMediaNode &&
      Boolean(previousNode.selected) &&
      !previousNode.dragging &&
      !previousResizing &&
      ((incomingNode.type === "asset" && isAssetSeedSize) ||
        (incomingNode.type === "image" && isImageSeedSize)) &&
      incomingStyleWidth !== null &&
      incomingStyleHeight !== null &&
      (incomingStyleWidth !== previousStyleWidth ||
        incomingStyleHeight !== previousStyleHeight);

    if (shouldPreserveInteractivePosition) {
      const nextStyle =
        shouldPreserveInteractiveSize || !canApplySeedSizeCorrection
          ? previousNode.style
          : incomingNode.style;
      return projectIncomingCollapsedDimensions({
        ...previousNode,
        ...incomingNode,
        position: previousNode.position,
        style: nextStyle,
        selected: previousNode.selected,
        dragging: previousNode.dragging,
      });
    }

    return projectIncomingCollapsedDimensions({
      ...previousNode,
      ...incomingNode,
      position: preferLocalPosition ? previousNode.position : incomingNode.position,
      selected: previousNode.selected,
      dragging: previousNode.dragging,
    });
  });
}
