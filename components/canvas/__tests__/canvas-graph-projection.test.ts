import { describe, expect, it } from "vitest";
import type { Edge as RFEdge, Node as RFNode } from "@xyflow/react";

import {
  projectStableGraphEdges,
  projectStableGraphNodes,
} from "@/components/canvas/canvas-graph-projection";

function node(id: string, data: unknown, extra: Partial<RFNode> = {}): RFNode {
  return { id, type: "image", position: { x: 0, y: 0 }, data: data as RFNode["data"], ...extra };
}

function edge(id: string, extra: Partial<RFEdge> = {}): RFEdge {
  return { id, source: "a", target: "b", ...extra };
}

describe("projectStableGraphNodes", () => {
  it("returns the previous array when only position and selection changed", () => {
    const dataA = { x: 1 };
    const dataB = { x: 2 };
    const first = projectStableGraphNodes([], [node("a", dataA), node("b", dataB)]);
    const second = projectStableGraphNodes(first, [
      node("a", dataA, { position: { x: 50, y: 50 }, selected: true }),
      node("b", dataB, { position: { x: 9, y: 9 } }),
    ]);
    expect(second).toBe(first);
  });

  it("reuses unchanged entries and replaces only the changed one", () => {
    const dataA = { x: 1 };
    const first = projectStableGraphNodes([], [node("a", dataA), node("b", { x: 2 })]);
    const second = projectStableGraphNodes(first, [node("a", dataA), node("b", { x: 3 })]);
    expect(second).not.toBe(first);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(first[1]);
  });

  it("returns a new array when a node is added, removed or reordered", () => {
    const dataA = {};
    const dataB = {};
    const first = projectStableGraphNodes([], [node("a", dataA), node("b", dataB)]);
    expect(projectStableGraphNodes(first, [node("a", dataA)])).not.toBe(first);
    expect(
      projectStableGraphNodes(first, [node("a", dataA), node("b", dataB), node("c", {})]),
    ).not.toBe(first);
    const reordered = projectStableGraphNodes(first, [node("b", dataB), node("a", dataA)]);
    expect(reordered).not.toBe(first);
    expect(reordered.map((n) => n.id)).toEqual(["b", "a"]);
  });

  it("maps a missing node type to an empty string", () => {
    const result = projectStableGraphNodes([], [node("a", {}, { type: undefined })]);
    expect(result[0].type).toBe("");
  });
});

describe("projectStableGraphEdges", () => {
  it("returns the previous array when nothing relevant changed", () => {
    const first = projectStableGraphEdges([], [edge("e1", { sourceHandle: "out" }), edge("e2")]);
    const second = projectStableGraphEdges(first, [
      edge("e1", { sourceHandle: "out", selected: true }),
      edge("e2", { animated: true }),
    ]);
    expect(second).toBe(first);
  });

  it("reuses unchanged entries and replaces only the changed one", () => {
    const first = projectStableGraphEdges([], [edge("e1"), edge("e2")]);
    const second = projectStableGraphEdges(first, [edge("e1"), edge("e2", { targetHandle: "in" })]);
    expect(second).not.toBe(first);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(first[1]);
  });

  it("returns a new array when an edge is added, removed or reordered", () => {
    const first = projectStableGraphEdges([], [edge("e1"), edge("e2", { source: "c" })]);
    expect(projectStableGraphEdges(first, [edge("e1")])).not.toBe(first);
    expect(
      projectStableGraphEdges(first, [edge("e1"), edge("e2", { source: "c" }), edge("e3")]),
    ).not.toBe(first);
    expect(
      projectStableGraphEdges(first, [edge("e2", { source: "c" }), edge("e1")]),
    ).not.toBe(first);
  });

  it("derives kind from data, then provenance className, else undefined", () => {
    const result = projectStableGraphEdges(
      [],
      [
        edge("e1", { data: { kind: "data" } }),
        edge("e2", { className: "provenance" }),
        edge("e3"),
      ],
    );
    expect(result.map((e) => e.kind)).toEqual(["data", "provenance", undefined]);
  });
});
