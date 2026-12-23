/**
 * Onboarding note:
 * Pure helpers that project React Flow nodes/edges into the slim shape the canvas graph context needs, reusing previous entries (and the previous array) when nothing relevant changed, so drag frames do not re-render graph consumers.
 */

import type { Edge as RFEdge, Node as RFNode } from "@xyflow/react";

export type GraphNodeProjection = {
  id: string;
  type: string;
  data: unknown;
};

export type GraphEdgeProjection = {
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  kind?: string;
  className?: string;
};

function reuseUnchanged<T>(
  previous: readonly T[],
  next: readonly T[],
  isEqual: (a: T, b: T) => boolean,
): T[] {
  let changed = previous.length !== next.length;
  const result = next.map((entry, index) => {
    const prior = previous[index];
    if (prior !== undefined && isEqual(prior, entry)) {
      return prior;
    }
    changed = true;
    return entry;
  });
  return changed ? result : (previous as T[]);
}

export function projectStableGraphNodes(
  previous: readonly GraphNodeProjection[],
  nodes: readonly RFNode[],
): GraphNodeProjection[] {
  return reuseUnchanged(
    previous,
    nodes.map((node) => ({ id: node.id, type: node.type ?? "", data: node.data })),
    (a, b) => a.id === b.id && a.type === b.type && Object.is(a.data, b.data),
  );
}

export function projectStableGraphEdges(
  previous: readonly GraphEdgeProjection[],
  edges: readonly RFEdge[],
): GraphEdgeProjection[] {
  return reuseUnchanged(
    previous,
    edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? undefined,
      targetHandle: edge.targetHandle ?? undefined,
      kind:
        (edge.data as { kind?: string } | undefined)?.kind ??
        (edge.className === "provenance" ? "provenance" : undefined),
      className: edge.className ?? undefined,
    })),
    (a, b) =>
      a.source === b.source &&
      a.target === b.target &&
      a.sourceHandle === b.sourceHandle &&
      a.targetHandle === b.targetHandle &&
      a.kind === b.kind &&
      a.className === b.className,
  );
}
