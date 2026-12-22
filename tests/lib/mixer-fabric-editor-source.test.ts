// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ renderPreview: vi.fn() }));

vi.mock("@/lib/image-pipeline/worker-client", () => ({
  renderPreviewWithWorkerFallback: mocks.renderPreview,
}));

import {
  buildMixerFabricLayerBuildKey,
  loadMixerFabricImage,
} from "@/components/canvas/nodes/mixer-fabric-editor";

const cropStep = { nodeId: "crop", type: "crop", params: { crop: { x: 0, y: 0, width: 0.5, height: 1 } } };

describe("mixer fabric layer image", () => {
  const fromURL = vi.fn();
  class FabricImage {
    static fromURL = fromURL;
    constructor(readonly element: HTMLCanvasElement) {}
  }
  const fabric = { FabricImage } as never;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData: vi.fn(),
    } as never);
    mocks.renderPreview.mockResolvedValue({ width: 360, height: 360, imageData: {} });
  });

  it("shows a render input with its pipeline applied", async () => {
    const image = await loadMixerFabricImage({
      fabric,
      source: { kind: "image", url: "https://cdn.example.com/original.png", steps: [cropStep] },
      previewWidth: 360,
    });

    expect(mocks.renderPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceUrl: "https://cdn.example.com/original.png",
        steps: [cropStep],
        previewWidth: 360,
      }),
    );
    expect((image as unknown as FabricImage).element).toMatchObject({ width: 360, height: 360 });
    expect(fromURL).not.toHaveBeenCalled();
  });

  it("loads a plain image source directly", async () => {
    await loadMixerFabricImage({
      fabric,
      source: { kind: "image", url: "https://cdn.example.com/plain.png" },
      previewWidth: 360,
    });

    expect(fromURL).toHaveBeenCalledWith("https://cdn.example.com/plain.png");
    expect(mocks.renderPreview).not.toHaveBeenCalled();
  });

  it("rebuilds the editor objects when the render pipeline changes", () => {
    const layer = (width: number) =>
      ({
        id: "a",
        handleId: "layer-in",
        source: {
          kind: "image",
          url: "u",
          steps: [{ ...cropStep, params: { crop: { x: 0, y: 0, width, height: 1 } } }],
        },
      }) as never;

    expect(buildMixerFabricLayerBuildKey([layer(0.5)])).not.toBe(
      buildMixerFabricLayerBuildKey([layer(0.6)]),
    );
  });
});
