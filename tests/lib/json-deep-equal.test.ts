import { describe, expect, it } from "vitest";

import { isJsonDeepEqual } from "@/lib/json-deep-equal";

describe("isJsonDeepEqual", () => {
  it("treats nested objects with different key order as equal", () => {
    expect(
      isJsonDeepEqual({ a: 1, b: { c: [1, 2], d: "x" } }, { b: { d: "x", c: [1, 2] }, a: 1 }),
    ).toBe(true);
  });

  it("detects a differing nested array value", () => {
    expect(isJsonDeepEqual({ l: [{ o: 1 }, { o: 2 }] }, { l: [{ o: 1 }, { o: 3 }] })).toBe(false);
  });

  it("treats an undefined property as equal to a missing property", () => {
    expect(isJsonDeepEqual({ a: undefined }, {})).toBe(true);
    expect(isJsonDeepEqual({}, { a: undefined })).toBe(true);
  });

  it("detects different array lengths", () => {
    expect(isJsonDeepEqual([1, 2], [1, 2, 3])).toBe(false);
  });

  it("distinguishes null from an object and an array from an object", () => {
    expect(isJsonDeepEqual(null, {})).toBe(false);
    expect(isJsonDeepEqual({}, null)).toBe(false);
    expect(isJsonDeepEqual([], {})).toBe(false);
  });

  it("treats NaN as equal to NaN", () => {
    expect(isJsonDeepEqual(NaN, NaN)).toBe(true);
    expect(isJsonDeepEqual({ a: NaN }, { a: NaN })).toBe(true);
  });

  it("compares primitives strictly", () => {
    expect(isJsonDeepEqual(1, "1")).toBe(false);
    expect(isJsonDeepEqual("a", "a")).toBe(true);
  });
});
