// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prefetch = vi.fn();
const onNavigate = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch, push: vi.fn() }),
}));
vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import CanvasCard from "@/components/dashboard/canvas-card";
import type { Id } from "@/convex/_generated/dataModel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const canvas = { _id: "canvas_1" as Id<"canvases">, name: "Kampagne" };

describe("canvas card prefetch", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    prefetch.mockClear();
    onNavigate.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<CanvasCard canvas={canvas} onNavigate={onNavigate} />);
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("prefetches the canvas route on pointer enter and on focus", async () => {
    const button = container.querySelector("button[aria-label^='Canvas']") as HTMLButtonElement;

    await act(async () => {
      button.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith("/canvas/canvas_1");
  });

  it("prefetches on focus", async () => {
    const button = container.querySelector("button[aria-label^='Canvas']") as HTMLButtonElement;
    await act(async () => {
      button.focus();
    });
    expect(prefetch).toHaveBeenCalledWith("/canvas/canvas_1");
  });

  it("prefetches at most once per card instance", async () => {
    const button = container.querySelector("button[aria-label^='Canvas']") as HTMLButtonElement;
    await act(async () => {
      button.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      button.focus();
      button.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    expect(prefetch).toHaveBeenCalledTimes(1);
  });

  it("a click still navigates", async () => {
    const button = container.querySelector("button[aria-label^='Canvas']") as HTMLButtonElement;
    await act(async () => {
      button.click();
    });
    expect(onNavigate).toHaveBeenCalledWith("canvas_1");
  });
});
