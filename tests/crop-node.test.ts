// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RenderPreviewInput } from "@/lib/canvas-render-preview";
import type { CropNodeData } from "@/lib/image-pipeline/crop-node-data";

const mocks = vi.hoisted(() => ({
  queueNodeDataUpdate: vi.fn(async () => undefined),
  setPreviewNodeDataOverride: vi.fn(),
  clearPreviewNodeDataOverride: vi.fn(),
  useZoomAwarePreviewQuality: vi.fn(() => ({
    previewQuality: "medium",
    sourceQuality: "preview",
    zoom: 1,
  })),
  collectPipelineFromGraph: vi.fn(() => []),
  getSourceImageFromGraph: vi.fn(() => "https://cdn.example.com/source.png"),
  resolveRenderPreviewInputFromGraph: vi.fn((): RenderPreviewInput => ({
    sourceUrl: "https://cdn.example.com/source.png",
    steps: [],
  })),
  shouldFastPathPreviewPipeline: vi.fn(() => false),
  usePipelinePreview: vi.fn(() => ({
    canvasRef: { current: null },
    hasSource: true,
    isRendering: false,
    previewAspectRatio: 1,
    error: null,
  })),
}));

vi.mock("@xyflow/react", () => ({
  useStoreApi: () => ({ getState: () => ({ nodeLookup: { has: () => true } }) }),
  Handle: () => null,
  Position: { Left: "left", Right: "right" },
  useConnection: () => ({ inProgress: false }),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("lucide-react", () => ({
  Crop: () => null,
}));

vi.mock("@/components/canvas/canvas-sync-context", () => ({
  useCanvasSync: () => ({
    queueNodeDataUpdate: mocks.queueNodeDataUpdate,
  }),
}));

vi.mock("@/components/canvas/canvas-graph-context", () => ({
  useCanvasGraph: () => ({ nodes: [], edges: [], previewNodeDataOverrides: {} }),
  useCanvasGraphPreviewOverrides: () => ({
    setPreviewNodeDataOverride: mocks.setPreviewNodeDataOverride,
    clearPreviewNodeDataOverride: mocks.clearPreviewNodeDataOverride,
  }),
}));

vi.mock("@/hooks/use-pipeline-preview", () => ({
  usePipelinePreview: mocks.usePipelinePreview,
}));

vi.mock("@/components/canvas/use-zoom-aware-preview-quality", () => ({
  useZoomAwarePreviewQuality: mocks.useZoomAwarePreviewQuality,
}));

vi.mock("@/lib/canvas-render-preview", () => ({
  collectPipelineFromGraph: mocks.collectPipelineFromGraph,
  getSourceImageFromGraph: mocks.getSourceImageFromGraph,
  resolveRenderPreviewInputFromGraph: mocks.resolveRenderPreviewInputFromGraph,
  shouldFastPathPreviewPipeline: mocks.shouldFastPathPreviewPipeline,
}));

vi.mock("@/components/canvas/nodes/base-node-wrapper", () => ({
  default: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  SelectContent: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  SelectItem: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  SelectValue: () => null,
}));

import CropNode from "@/components/canvas/nodes/crop-node";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type PointerInit = {
  pointerId?: number;
  clientX: number;
  clientY: number;
};

function dispatchPointerEvent(target: Element, type: string, init: PointerInit) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
  }) as MouseEvent & { pointerId?: number };
  event.pointerId = init.pointerId ?? 1;
  target.dispatchEvent(event);
}

function getNumberInput(container: HTMLElement, labelKey: string): HTMLInputElement {
  const label = Array.from(container.querySelectorAll("label")).find((element) =>
    element.textContent?.includes(labelKey),
  );
  if (!(label instanceof HTMLLabelElement)) {
    throw new Error(`Label not found: ${labelKey}`);
  }
  const input = label.querySelector("input[type='number']");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`Input not found for: ${labelKey}`);
  }
  return input;
}

describe("CropNode", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.queueNodeDataUpdate.mockClear();
    mocks.setPreviewNodeDataOverride.mockClear();
    mocks.clearPreviewNodeDataOverride.mockClear();
    mocks.useZoomAwarePreviewQuality.mockClear();
    mocks.useZoomAwarePreviewQuality.mockReturnValue({
      previewQuality: "medium",
      sourceQuality: "preview",
      zoom: 1,
    });
    mocks.collectPipelineFromGraph.mockClear();
    mocks.collectPipelineFromGraph.mockReturnValue([]);
    mocks.getSourceImageFromGraph.mockClear();
    mocks.getSourceImageFromGraph.mockReturnValue("https://cdn.example.com/source.png");
    mocks.resolveRenderPreviewInputFromGraph.mockClear();
    mocks.resolveRenderPreviewInputFromGraph.mockReturnValue({
      sourceUrl: "https://cdn.example.com/source.png",
      steps: [],
    });
    mocks.usePipelinePreview.mockClear();
    mocks.usePipelinePreview.mockReturnValue({
      canvasRef: { current: null },
      hasSource: true,
      isRendering: false,
      previewAspectRatio: 1,
      error: null,
    });

    if (!("setPointerCapture" in HTMLElement.prototype)) {
      Object.defineProperty(HTMLElement.prototype, "setPointerCapture", {
        configurable: true,
        value: () => undefined,
      });
    }
    if (!("releasePointerCapture" in HTMLElement.prototype)) {
      Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", {
        configurable: true,
        value: () => undefined,
      });
    }
    vi.spyOn(HTMLElement.prototype, "setPointerCapture").mockImplementation(() => undefined);
    vi.spyOn(HTMLElement.prototype, "releasePointerCapture").mockImplementation(() => undefined);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function renderNode(data: CropNodeData) {
    await act(async () => {
      root?.render(
        React.createElement(CropNode, {
          id: "crop-1",
          data,
          selected: false,
          dragging: false,
          zIndex: 0,
          isConnectable: true,
          type: "crop",
          xPos: 0,
          yPos: 0,
          width: 320,
          height: 360,
          positionAbsoluteX: 0,
          positionAbsoluteY: 0,
        } as never),
      );
    });
  }

  function setPreviewBounds() {
    const preview = container?.querySelector("[data-testid='crop-preview-area']");
    if (!(preview instanceof HTMLElement)) {
      throw new Error("Preview area not found");
    }
    vi.spyOn(preview, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 200,
      width: 200,
      height: 200,
      toJSON: () => ({}),
    });
    return preview;
  }

  it("moves crop rect when dragging inside overlay", async () => {
    await renderNode({
      crop: { x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
      resize: { mode: "source", fit: "cover", keepAspect: false },
    });
    setPreviewBounds();

    const overlay = container?.querySelector("[data-testid='crop-overlay']");
    if (!(overlay instanceof HTMLElement)) {
      throw new Error("Overlay not found");
    }

    await act(async () => {
      dispatchPointerEvent(overlay, "pointerdown", { clientX: 40, clientY: 40 });
      dispatchPointerEvent(overlay, "pointermove", { clientX: 60, clientY: 60 });
      dispatchPointerEvent(overlay, "pointerup", { clientX: 60, clientY: 60 });
    });

    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.x").value).toBe("0.2");
    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.y").value).toBe("0.2");
  });

  it("passes live render source composition into the preview pipeline", async () => {
    const sourceComposition = {
      kind: "mixer",
      stage: { width: 1200, height: 900 },
      layers: [],
      blendMode: "normal",
      opacity: 100,
      overlayX: 0,
      overlayY: 0,
      overlayWidth: 1,
      overlayHeight: 1,
      cropLeft: 0,
      cropTop: 0,
      cropRight: 0,
      cropBottom: 0,
    } satisfies NonNullable<RenderPreviewInput["sourceComposition"]>;
    mocks.resolveRenderPreviewInputFromGraph.mockReturnValue({
      sourceUrl: null,
      sourceComposition,
      steps: [
        {
          nodeId: "crop-1",
          type: "crop",
          params: {
            crop: { x: 0.1, y: 0, width: 0.8, height: 1 },
          },
        },
      ],
    });

    await renderNode({
      crop: { x: 0.1, y: 0, width: 0.8, height: 1 },
      resize: { mode: "custom", width: 1080, height: 1350, fit: "cover", keepAspect: true },
    });

    const calls = mocks.usePipelinePreview.mock.calls;
    const previewOptions = (calls[calls.length - 1] as unknown[] | undefined)?.[0];

    expect(previewOptions).toMatchObject({
      sourceUrl: null,
      sourceComposition,
      steps: [],
    });
  });

  it("uses full source quality and high preview quality for high-zoom crop previews", async () => {
    mocks.useZoomAwarePreviewQuality.mockReturnValue({
      previewQuality: "high",
      sourceQuality: "full",
      zoom: 2,
    });

    await renderNode({
      crop: { x: 0.1, y: 0, width: 0.8, height: 1 },
      resize: { mode: "custom", width: 1080, height: 1350, fit: "cover", keepAspect: true },
    });

    expect(mocks.useZoomAwarePreviewQuality).toHaveBeenCalledWith({
      width: 1080,
      height: 1350,
    });
    expect(mocks.resolveRenderPreviewInputFromGraph).toHaveBeenCalledWith(
      expect.objectContaining({
        nodeId: "crop-1",
        sourceQuality: "full",
      }),
    );
    expect(mocks.usePipelinePreview).toHaveBeenCalledWith(
      expect.objectContaining({
        previewQuality: "high",
      }),
    );
  });

  it("uses preview source quality for medium crop previews", async () => {
    mocks.useZoomAwarePreviewQuality.mockReturnValue({
      previewQuality: "medium",
      sourceQuality: "preview",
      zoom: 1,
    });

    await renderNode({
      crop: { x: 0.1, y: 0, width: 0.8, height: 1 },
      resize: { mode: "source", fit: "cover", keepAspect: false },
    });

    expect(mocks.resolveRenderPreviewInputFromGraph).toHaveBeenCalledWith(
      expect.objectContaining({
        nodeId: "crop-1",
        sourceQuality: "preview",
      }),
    );
    expect(mocks.usePipelinePreview).toHaveBeenCalledWith(
      expect.objectContaining({
        previewQuality: "medium",
      }),
    );
  });

  it("resizes crop rect from corner and edge handles", async () => {
    await renderNode({
      crop: { x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
      resize: { mode: "source", fit: "cover", keepAspect: false },
    });
    setPreviewBounds();

    const eastHandle = container?.querySelector("[data-testid='crop-handle-e']");
    const southEastHandle = container?.querySelector("[data-testid='crop-handle-se']");
    if (!(eastHandle instanceof HTMLElement) || !(southEastHandle instanceof HTMLElement)) {
      throw new Error("Resize handles not found");
    }

    await act(async () => {
      dispatchPointerEvent(eastHandle, "pointerdown", { clientX: 100, clientY: 80 });
      dispatchPointerEvent(eastHandle, "pointermove", { clientX: 140, clientY: 80 });
      dispatchPointerEvent(eastHandle, "pointerup", { clientX: 140, clientY: 80 });
    });

    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.width").value).toBe("0.6");

    await act(async () => {
      dispatchPointerEvent(southEastHandle, "pointerdown", { clientX: 140, clientY: 140 });
      dispatchPointerEvent(southEastHandle, "pointermove", { clientX: 160, clientY: 180 });
      dispatchPointerEvent(southEastHandle, "pointerup", { clientX: 160, clientY: 180 });
    });

    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.width").value).toBe("0.7");
    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.height").value).toBe("0.6");
  });

  it("preserves aspect ratio while resizing when keepAspect is enabled", async () => {
    await renderNode({
      crop: { x: 0.1, y: 0.1, width: 0.4, height: 0.2 },
      resize: { mode: "source", fit: "cover", keepAspect: true },
    });
    setPreviewBounds();

    const southEastHandle = container?.querySelector("[data-testid='crop-handle-se']");
    if (!(southEastHandle instanceof HTMLElement)) {
      throw new Error("Corner handle not found");
    }

    await act(async () => {
      dispatchPointerEvent(southEastHandle, "pointerdown", { clientX: 100, clientY: 60 });
      dispatchPointerEvent(southEastHandle, "pointermove", { clientX: 140, clientY: 60 });
      dispatchPointerEvent(southEastHandle, "pointerup", { clientX: 140, clientY: 60 });
    });

    expect(Number(getNumberInput(container as HTMLElement, "adjustments.crop.fields.width").value)).toBeCloseTo(
      0.6,
      6,
    );
    expect(Number(getNumberInput(container as HTMLElement, "adjustments.crop.fields.height").value)).toBeCloseTo(
      0.3,
      6,
    );
  });

  it("clamps drag operations to image bounds", async () => {
    await renderNode({
      crop: { x: 0.7, y: 0.7, width: 0.3, height: 0.3 },
      resize: { mode: "source", fit: "cover", keepAspect: false },
    });
    setPreviewBounds();

    const overlay = container?.querySelector("[data-testid='crop-overlay']");
    if (!(overlay instanceof HTMLElement)) {
      throw new Error("Overlay not found");
    }

    await act(async () => {
      dispatchPointerEvent(overlay, "pointerdown", { clientX: 150, clientY: 150 });
      dispatchPointerEvent(overlay, "pointermove", { clientX: -50, clientY: -50 });
      dispatchPointerEvent(overlay, "pointerup", { clientX: -50, clientY: -50 });
    });

    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.x").value).toBe("0");
    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.y").value).toBe("0");
  });

  it("ignores drag starts outside overlay and handles", async () => {
    await renderNode({
      crop: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 },
      resize: { mode: "source", fit: "cover", keepAspect: false },
    });
    setPreviewBounds();

    const preview = container?.querySelector("[data-testid='crop-preview-area']");
    if (!(preview instanceof HTMLElement)) {
      throw new Error("Preview not found");
    }

    await act(async () => {
      dispatchPointerEvent(preview, "pointerdown", { clientX: 10, clientY: 10 });
      dispatchPointerEvent(preview, "pointermove", { clientX: 120, clientY: 120 });
      dispatchPointerEvent(preview, "pointerup", { clientX: 120, clientY: 120 });
    });

    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.x").value).toBe("0.2");
    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.y").value).toBe("0.2");
    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.width").value).toBe("0.4");
    expect(getNumberInput(container as HTMLElement, "adjustments.crop.fields.height").value).toBe("0.4");
    expect(mocks.setPreviewNodeDataOverride).not.toHaveBeenCalled();
  });
});
