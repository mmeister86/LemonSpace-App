// @vitest-environment jsdom

import React, { memo, useEffect } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CanvasSyncProvider,
  useCanvasSync,
  useCanvasSyncStatus,
} from "@/components/canvas/canvas-sync-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("canvas sync context", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const actions = {
    queueNodeDataUpdate: vi.fn(async () => undefined),
    queueNodeResize: vi.fn(async () => undefined),
  };

  it("a status change does not re-render an actions-only consumer", () => {
    const renders = { count: 0 };
    const ActionsOnly = memo(function ActionsOnly() {
      useCanvasSync();
      useEffect(() => {
        renders.count += 1;
      });
      return null;
    });

    const render = (pendingCount: number) =>
      act(() =>
        root.render(
          <CanvasSyncProvider
            actions={actions}
            status={{ pendingCount, isSyncing: false, isOffline: false }}
          >
            <ActionsOnly />
          </CanvasSyncProvider>,
        ),
      );

    render(0);
    expect(renders.count).toBe(1);
    render(3);
    expect(renders.count).toBe(1);
  });

  it("useCanvasSyncStatus returns the provided status", () => {
    const status = { pendingCount: 2, isSyncing: true, isOffline: true };
    function Reader() {
      return <span>{JSON.stringify(useCanvasSyncStatus())}</span>;
    }
    act(() =>
      root.render(
        <CanvasSyncProvider actions={actions} status={status}>
          <Reader />
        </CanvasSyncProvider>,
      ),
    );
    expect(container.textContent).toBe(JSON.stringify(status));
  });

  it("both hooks throw outside the provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function A() {
      useCanvasSync();
      return null;
    }
    function B() {
      useCanvasSyncStatus();
      return null;
    }
    expect(() => act(() => root.render(<A />))).toThrow(/CanvasSyncProvider/);
    expect(() => act(() => root.render(<B />))).toThrow(/CanvasSyncProvider/);
    spy.mockRestore();
  });
});
