import { describe, expect, it } from "vitest";

import { nodeTypes } from "@/components/canvas/node-types";

describe("nodeTypes", () => {
  it("every registered node type is a memoized component", () => {
    for (const [key, value] of Object.entries(nodeTypes)) {
      expect(
        (value as unknown as { $$typeof?: symbol }).$$typeof,
        `node type "${key}"`,
      ).toBe(Symbol.for("react.memo"));
    }
  });

  it("keeps the registered keys", () => {
    const keys = Object.keys(nodeTypes);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).toContain("image");
  });
});
