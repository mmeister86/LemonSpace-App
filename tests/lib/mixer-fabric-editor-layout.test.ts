import { FabricImage, FabricObject } from "fabric";
import { describe, expect, it } from "vitest";

import {
  applyMixerFabricObjectLayout,
  readMixerFabricObjectTransform,
} from "@/components/canvas/nodes/mixer-fabric-editor";
import type { MixerPreviewLayer } from "@/lib/canvas-mixer-preview";

const editorSize = { width: 400, height: 200 };

function imageLayer(overrides: Partial<MixerPreviewLayer> = {}): MixerPreviewLayer {
  return {
    id: "layer-1",
    handleId: "layer-in",
    source: { kind: "image", url: "https://cdn.example.com/a.png" },
    x: 0.25,
    y: 0.5,
    width: 0.5,
    height: 0.25,
    rotation: 0,
    crop: { left: 0, top: 0, right: 0, bottom: 0 },
    opacity: 100,
    blendMode: "normal",
    visible: true,
    locked: false,
    ...overrides,
  };
}

function fabricImage(width: number, height: number) {
  return new FabricImage({ width, height, naturalWidth: width, naturalHeight: height } as HTMLImageElement);
}

describe("mixer fabric object layout", () => {
  it("rotates around the frame center, like the export does", () => {
    const layer = imageLayer({ rotation: 90 });
    const object = fabricImage(1000, 800);

    applyMixerFabricObjectLayout({ object, layer, editorSize });

    // export: center = ((x + width / 2) * stage, (y + height / 2) * stage)
    expect(object.getCenterPoint().x).toBeCloseTo(200);
    expect(object.getCenterPoint().y).toBeCloseTo(125);
  });

  it("reads back the unrotated frame after the user rotates a layer", () => {
    const layer = imageLayer();
    const object = fabricImage(1000, 800);
    applyMixerFabricObjectLayout({ object, layer, editorSize });

    object.rotate(90);
    const patch = readMixerFabricObjectTransform({ object, editorSize });

    expect(patch.x).toBeCloseTo(layer.x);
    expect(patch.y).toBeCloseTo(layer.y);
    expect(patch.width).toBeCloseTo(layer.width);
    expect(patch.height).toBeCloseTo(layer.height);
    expect(patch.rotation).toBeCloseTo(90);
  });

  it("does not grow a layer on read back because of a stroke", () => {
    const object = new FabricObject();
    const layer = imageLayer({
      source: { kind: "text", content: "Hi", richText: { blocks: [] }, width: 100, height: 40 } as never,
    });

    applyMixerFabricObjectLayout({ object, layer, editorSize });

    expect(readMixerFabricObjectTransform({ object, editorSize }).width).toBeCloseTo(layer.width);
  });

  it("crops the sampled source region and stretches it into the frame", () => {
    const object = fabricImage(1000, 800);

    applyMixerFabricObjectLayout({
      object,
      layer: imageLayer({ crop: { left: 0.1, top: 0.2, right: 0.3, bottom: 0.1 } }),
      editorSize,
    });

    expect((object as FabricImage).cropX).toBeCloseTo(100);
    expect((object as FabricImage).cropY).toBeCloseTo(160);
    expect(object.width).toBeCloseTo(600);
    expect(object.height).toBeCloseTo(560);
    expect(object.getScaledWidth()).toBeCloseTo(200);
    expect(object.getScaledHeight()).toBeCloseTo(50);
  });

  it("applies blend mode and visibility", () => {
    const object = fabricImage(1000, 800);

    applyMixerFabricObjectLayout({
      object,
      layer: imageLayer({ blendMode: "multiply", visible: false }),
      editorSize,
    });

    expect(object.globalCompositeOperation).toBe("multiply");
    expect(object.visible).toBe(false);
    expect(object.evented).toBe(false);

    applyMixerFabricObjectLayout({ object, layer: imageLayer(), editorSize });

    expect(object.globalCompositeOperation).toBe("source-over");
    expect(object.visible).toBe(true);
  });
});
