// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useZoomAwarePreviewQuality } from "@/components/canvas/use-zoom-aware-preview-quality";
import { computeZoomAwarePreviewQuality } from "@/lib/canvas-preview-quality";

const mocks = vi.hoisted(() => ({ zoom: 1, selectors: [] as Array<(s: unknown) => unknown> }));

vi.mock("@xyflow/react", () => ({
  useStore: (selector: (state: { transform: [number, number, number] }) => unknown) => {
    mocks.selectors.push(selector as (s: unknown) => unknown);
    return selector({ transform: [10, 20, mocks.zoom] });
  },
  useViewport: () => {
    throw new Error("useViewport must not be used");
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function renderHook() {
  function Probe() {
    return <span data-result={JSON.stringify(useZoomAwarePreviewQuality({ width: 400, height: 300 }))} />;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(<Probe />));
  const raw = container.querySelector("span")!.getAttribute("data-result")!;
  act(() => root.unmount());
  return JSON.parse(raw) as {
    previewQuality: string;
    sourceQuality: string;
  };
}

describe("useZoomAwarePreviewQuality", () => {
  afterEach(() => {
    mocks.zoom = 1;
    mocks.selectors.length = 0;
  });

  it("returns the quality for the store zoom without using useViewport", () => {
    mocks.zoom = 0.25;
    const result = renderHook();

    expect(result.previewQuality).toBe(
      computeZoomAwarePreviewQuality({
        width: 400,
        height: 300,
        zoom: 0.25,
        devicePixelRatio: window.devicePixelRatio || 1,
      }),
    );
  });

  it("selects a value that ignores pan (x/y) changes", () => {
    renderHook();
    const selector = mocks.selectors[0]!;

    expect(selector({ transform: [0, 0, 2] })).toBe(selector({ transform: [500, -300, 2] }));
  });

  it("selects a value that only changes when the quality tier changes", () => {
    renderHook();
    const selector = mocks.selectors[0]!;

    // 400px edge at dpr 1: zoom 0.3 and 0.6 are both "low" (<= 360px effective edge).
    expect(selector({ transform: [0, 0, 0.3] })).toBe(selector({ transform: [0, 0, 0.6] }));
    expect(selector({ transform: [0, 0, 0.3] })).not.toBe(selector({ transform: [0, 0, 3] }));
  });
});
