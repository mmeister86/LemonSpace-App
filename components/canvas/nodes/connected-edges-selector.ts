/**
 * Onboarding note:
 * Narrow React Flow store selector for node-local edge subscriptions. A node only
 * re-renders when edges connected to it change, not on every edge array replacement.
 */

import type { Edge as RFEdge } from "@xyflow/react";

export function selectConnectedEdges(
  nodeId: string | null | undefined,
): (store: { edges: RFEdge[] }) => RFEdge[] {
  return (store) =>
    nodeId ? store.edges.filter((edge) => edge.source === nodeId || edge.target === nodeId) : [];
}

export function areEdgeListsEqual(left: RFEdge[], right: RFEdge[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((edge, index) => edge === right[index]);
}
