import { describe, expect, it } from "vitest";

import { buildGraphSnapshot, resolveRenderPreviewInputFromGraph } from "@/lib/canvas-render-preview";
import { resolveMixerPreviewFromGraph } from "@/lib/canvas-mixer-preview";

describe("resolveMixerPreviewFromGraph", () => {
  it("resolves v2 mixer layers in persisted z-order", () => {
    const richText = {
      format: "editorjs",
      version: 1,
      time: 42,
      blocks: [{ type: "paragraph", data: { text: "Caption" } }],
    };
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-bg",
          type: "image",
          data: { url: "https://cdn.example.com/bg.png" },
        },
        {
          id: "asset-logo",
          type: "asset",
          data: { url: "https://cdn.example.com/logo.png" },
        },
        {
          id: "text-caption",
          type: "text",
          data: { content: "Caption", richText },
          width: 320,
          height: 120,
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            mixerVersion: 2,
            stage: { width: 1024, height: 768 },
            layers: [
              {
                id: "background",
                handleId: "layer-in",
                x: 0,
                y: 0,
                width: 1,
                height: 1,
              },
              {
                id: "caption",
                handleId: "layer-in-3",
                x: 0.1,
                y: 0.75,
                width: 0.8,
                height: 0.18,
              },
              {
                id: "logo",
                handleId: "layer-in-2",
                x: 0.68,
                y: 0.08,
                width: 0.22,
                height: 0.22,
                rotation: 12,
                opacity: 84,
              },
            ],
          },
        },
      ],
      [
        { source: "image-bg", target: "mixer-1", targetHandle: "layer-in" },
        { source: "asset-logo", target: "mixer-1", targetHandle: "layer-in-2" },
        { source: "text-caption", target: "mixer-1", targetHandle: "layer-in-3" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toMatchObject({
      status: "ready",
      stage: { width: 1024, height: 768 },
      layers: [
        {
          id: "background",
          handleId: "layer-in",
          source: { kind: "image", url: "https://cdn.example.com/bg.png" },
        },
        {
          id: "caption",
          handleId: "layer-in-3",
          source: {
            kind: "text",
            content: "Caption",
            richText,
            width: 320,
            height: 120,
          },
        },
        {
          id: "logo",
          handleId: "layer-in-2",
          source: { kind: "image", url: "https://cdn.example.com/logo.png" },
          rotation: 12,
          opacity: 84,
        },
      ],
    });
  });

  it("derives the v2 mixer stage from the layer-in source when no stage is persisted", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-bg",
          type: "image",
          data: {
            url: "https://cdn.example.com/bg.png",
            intrinsicWidth: 2048,
            intrinsicHeight: 1536,
          },
        },
        {
          id: "asset-logo",
          type: "asset",
          data: {
            url: "https://cdn.example.com/logo.png",
            intrinsicWidth: 500,
            intrinsicHeight: 200,
          },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            mixerVersion: 2,
            stage: null,
            layers: [
              {
                id: "background",
                handleId: "layer-in",
                x: 0,
                y: 0,
                width: 1,
                height: 1,
              },
              {
                id: "logo",
                handleId: "layer-in-2",
                x: 0.1,
                y: 0.1,
                width: 0.3,
                height: 0.2,
              },
            ],
          },
        },
      ],
      [
        { source: "image-bg", target: "mixer-1", targetHandle: "layer-in" },
        { source: "asset-logo", target: "mixer-1", targetHandle: "layer-in-2" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toMatchObject({
      status: "ready",
      stage: { width: 2048, height: 1536 },
      layers: [
        { id: "background", handleId: "layer-in" },
        { id: "logo", handleId: "layer-in-2" },
      ],
    });
  });

  it("preserves source aspect ratio for preview-only overlay layer frames", () => {
    const richText = {
      format: "editorjs",
      version: 1,
      blocks: [{ type: "paragraph", data: { text: "Caption" } }],
    };
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-bg",
          type: "image",
          data: {
            url: "https://cdn.example.com/bg.png",
            intrinsicWidth: 700,
            intrinsicHeight: 1000,
          },
        },
        {
          id: "asset-logo",
          type: "asset",
          data: {
            url: "https://cdn.example.com/logo.png",
            intrinsicWidth: 500,
            intrinsicHeight: 500,
          },
        },
        {
          id: "text-caption",
          type: "text",
          data: { content: "Caption", richText },
          width: 240,
          height: 120,
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            mixerVersion: 2,
            stage: null,
            layers: [],
          },
        },
      ],
      [
        { source: "image-bg", target: "mixer-1", targetHandle: "layer-in" },
        { source: "asset-logo", target: "mixer-1", targetHandle: "layer-in-2" },
        { source: "text-caption", target: "mixer-1", targetHandle: "layer-in-3" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toMatchObject({
      status: "ready",
      stage: { width: 700, height: 1000 },
      layers: [
        { handleId: "layer-in", width: 1, height: 1 },
        { handleId: "layer-in-2", width: 1, height: 0.7 },
        { handleId: "layer-in-3", width: 1, height: 0.35 },
      ],
    });
  });

  it("does not derive a v2 mixer stage from overlay-only inputs", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "asset-logo",
          type: "asset",
          data: {
            url: "https://cdn.example.com/logo.png",
            intrinsicWidth: 500,
            intrinsicHeight: 200,
          },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            mixerVersion: 2,
            stage: null,
            layers: [
              {
                id: "logo",
                handleId: "layer-in-2",
                x: 0.1,
                y: 0.1,
                width: 0.3,
                height: 0.2,
              },
            ],
          },
        },
      ],
      [{ source: "asset-logo", target: "mixer-1", targetHandle: "layer-in-2" }],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toMatchObject({
      status: "ready",
      stage: null,
      layers: [{ id: "logo", handleId: "layer-in-2" }],
    });
  });

  it("resolves base and overlay URLs by target handle while keeping frame and crop trims independent", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "asset-source",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay.png" },
        },
        {
          id: "render-overlay",
          type: "render",
          data: {},
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            blendMode: "screen",
            opacity: 70,
            overlayX: 0.12,
            overlayY: 0.2,
            overlayWidth: 0.6,
            overlayHeight: 0.5,
            cropLeft: 0.08,
            cropTop: 0.15,
            cropRight: 0.22,
            cropBottom: 0.1,
          },
        },
      ],
      [
        { source: "asset-source", target: "render-overlay" },
        { source: "image-base", target: "mixer-1", targetHandle: "base" },
        { source: "render-overlay", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "ready",
      baseUrl: "https://cdn.example.com/base.png",
      overlayUrl: "https://cdn.example.com/overlay.png",
      blendMode: "screen",
      opacity: 70,
      overlayX: 0.12,
      overlayY: 0.2,
      overlayWidth: 0.6,
      overlayHeight: 0.5,
      cropLeft: 0.08,
      cropTop: 0.15,
      cropRight: 0.22,
      cropBottom: 0.1,
    });
  });

  it("can resolve mixer preview display sources through preview-quality URLs", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: {
            url: "https://cdn.example.com/base-full.png",
            previewUrl: "https://cdn.example.com/base-preview.webp",
          },
        },
        {
          id: "asset-overlay",
          type: "asset",
          data: {
            url: "https://cdn.example.com/overlay-full.png",
            previewUrl: "https://cdn.example.com/overlay-preview.webp",
          },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {},
        },
      ],
      [
        { source: "image-base", target: "mixer-1", targetHandle: "base" },
        { source: "asset-overlay", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toMatchObject({
      baseUrl: "https://cdn.example.com/base-full.png",
      overlayUrl: "https://cdn.example.com/overlay-full.png",
    });
    expect(
      resolveMixerPreviewFromGraph({
        nodeId: "mixer-1",
        graph,
        sourceQuality: "preview",
      }),
    ).toMatchObject({
      baseUrl: "https://cdn.example.com/base-preview.webp",
      overlayUrl: "https://cdn.example.com/overlay-preview.webp",
    });
  });

  it("resolves text nodes as rich-text mixer layer sources", () => {
    const richText = {
      format: "editorjs",
      version: 1,
      time: 42,
      blocks: [{ type: "header", data: { text: "Rich headline", level: 2 } }],
    };
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "text-overlay",
          type: "text",
          data: { content: "Plain fallback", richText },
          width: 300,
          height: 140,
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {},
        },
      ],
      [
        { source: "image-base", target: "mixer-1", targetHandle: "base" },
        { source: "text-overlay", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toMatchObject({
      status: "ready",
      baseUrl: "https://cdn.example.com/base.png",
      overlaySource: {
        kind: "text",
        content: "Plain fallback",
        richText,
        width: 300,
        height: 140,
      },
    });
  });

  it("preserves crop trims when frame resize data changes", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            overlayX: 0.2,
            overlayY: 0.1,
            overlayWidth: 0.6,
            overlayHeight: 0.3,
            cropLeft: 0.15,
            cropTop: 0.05,
            cropRight: 0.4,
            cropBottom: 0.25,
          },
        },
      ],
      [
        { source: "image-base", target: "mixer-1", targetHandle: "base" },
        { source: "overlay-asset", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual(
      expect.objectContaining({
        overlayX: 0.2,
        overlayY: 0.1,
        overlayWidth: 0.6,
        overlayHeight: 0.3,
        cropLeft: 0.15,
        cropTop: 0.05,
        cropRight: 0.4,
        cropBottom: 0.25,
      }),
    );
  });

  it("preserves overlayWidth and overlayHeight when crop trims change", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            overlayX: 0.05,
            overlayY: 0.25,
            overlayWidth: 0.55,
            overlayHeight: 0.35,
            cropLeft: 0.4,
            cropTop: 0.1,
            cropRight: 0.3,
            cropBottom: 0.1,
          },
        },
      ],
      [
        { source: "image-base", target: "mixer-1", targetHandle: "base" },
        { source: "overlay-asset", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual(
      expect.objectContaining({
        overlayX: 0.05,
        overlayY: 0.25,
        overlayWidth: 0.55,
        overlayHeight: 0.35,
        cropLeft: 0.4,
        cropTop: 0.1,
        cropRight: 0.3,
        cropBottom: 0.1,
      }),
    );
  });

  it("prefers live render preview URL over stale baked render output", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "image-upstream",
          type: "image",
          data: { url: "https://cdn.example.com/upstream.png" },
        },
        {
          id: "render-overlay",
          type: "render",
          data: {
            lastUploadUrl: "https://cdn.example.com/render-output.png",
          },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {},
        },
      ],
      [
        { source: "image-upstream", target: "render-overlay" },
        { source: "image-base", target: "mixer-1", targetHandle: "base" },
        { source: "render-overlay", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "ready",
      baseUrl: "https://cdn.example.com/base.png",
      overlayUrl: "https://cdn.example.com/upstream.png",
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
    });
  });

  it("does not reuse stale baked render output when only live sourceComposition exists", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "base-image",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "overlay-base",
          type: "image",
          data: { url: "https://cdn.example.com/overlay-base.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay-asset.png" },
        },
        {
          id: "upstream-mixer",
          type: "mixer",
          data: {},
        },
        {
          id: "render-overlay",
          type: "render",
          data: {
            lastUploadUrl: "https://cdn.example.com/stale-render-output.png",
          },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {},
        },
      ],
      [
        { source: "overlay-base", target: "upstream-mixer", targetHandle: "base" },
        { source: "overlay-asset", target: "upstream-mixer", targetHandle: "overlay" },
        { source: "upstream-mixer", target: "render-overlay" },
        { source: "base-image", target: "mixer-1", targetHandle: "base" },
        { source: "render-overlay", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "partial",
      baseUrl: "https://cdn.example.com/base.png",
      overlayUrl: undefined,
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
    });
  });

  it("returns partial when one input is missing", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-base",
          type: "image",
          data: { url: "https://cdn.example.com/base.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {},
        },
      ],
      [{ source: "image-base", target: "mixer-1", targetHandle: "base" }],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "partial",
      baseUrl: "https://cdn.example.com/base.png",
      overlayUrl: undefined,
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
    });
  });

  it("normalizes crop trims and clamps", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "base-ai",
          type: "ai-image",
          data: { url: "https://cdn.example.com/base-ai.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay-asset.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            blendMode: "unknown",
            opacity: 180,
            overlayX: -3,
            overlayY: "1.4",
            overlayWidth: 2,
            overlayHeight: 0,
            cropLeft: "0.95",
            cropTop: -2,
            cropRight: "4",
            cropBottom: "0",
          },
        },
      ],
      [
        { source: "base-ai", target: "mixer-1", targetHandle: "base" },
        { source: "overlay-asset", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "ready",
      baseUrl: "https://cdn.example.com/base-ai.png",
      overlayUrl: "https://cdn.example.com/overlay-asset.png",
      blendMode: "normal",
      opacity: 100,
      overlayX: 0,
      overlayY: 0.9,
      overlayWidth: 1,
      overlayHeight: 0.1,
      cropLeft: 0.9,
      cropTop: 0,
      cropRight: 0,
      cropBottom: 0,
    });
  });

  it("missing rect fields fallback to sensible defaults", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "base-ai",
          type: "ai-image",
          data: { url: "https://cdn.example.com/base-ai.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay-asset.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            blendMode: "multiply",
            opacity: 42,
          },
        },
      ],
      [
        { source: "base-ai", target: "mixer-1", targetHandle: "base" },
        { source: "overlay-asset", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "ready",
      baseUrl: "https://cdn.example.com/base-ai.png",
      overlayUrl: "https://cdn.example.com/overlay-asset.png",
      blendMode: "multiply",
      opacity: 42,
      overlayX: 0,
      overlayY: 0,
      overlayWidth: 1,
      overlayHeight: 1,
      cropLeft: 0,
      cropTop: 0,
      cropRight: 0,
      cropBottom: 0,
    });
  });

  it("maps legacy content rect fields into crop trims during normalization", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "base-ai",
          type: "ai-image",
          data: { url: "https://cdn.example.com/base-ai.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay-asset.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            contentX: 0.2,
            contentY: 0.1,
            contentWidth: 0.5,
            contentHeight: 0.6,
          },
        },
      ],
      [
        { source: "base-ai", target: "mixer-1", targetHandle: "base" },
        { source: "overlay-asset", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "ready",
      baseUrl: "https://cdn.example.com/base-ai.png",
      overlayUrl: "https://cdn.example.com/overlay-asset.png",
      blendMode: "normal",
      opacity: 100,
      overlayX: 0,
      overlayY: 0,
      overlayWidth: 1,
      overlayHeight: 1,
      cropLeft: 0.2,
      cropTop: 0.1,
      cropRight: 0.30000000000000004,
      cropBottom: 0.30000000000000004,
    });
  });

  it("legacy offset fields still yield visible overlay geometry", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "base-ai",
          type: "ai-image",
          data: { url: "https://cdn.example.com/base-ai.png" },
        },
        {
          id: "overlay-asset",
          type: "asset",
          data: { url: "https://cdn.example.com/overlay-asset.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {
            offsetX: 100,
            offsetY: -40,
          },
        },
      ],
      [
        { source: "base-ai", target: "mixer-1", targetHandle: "base" },
        { source: "overlay-asset", target: "mixer-1", targetHandle: "overlay" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "ready",
      baseUrl: "https://cdn.example.com/base-ai.png",
      overlayUrl: "https://cdn.example.com/overlay-asset.png",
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
    });
  });

  it("returns error when multiple edges target the same mixer handle", () => {
    const graph = buildGraphSnapshot(
      [
        {
          id: "image-a",
          type: "image",
          data: { url: "https://cdn.example.com/a.png" },
        },
        {
          id: "image-b",
          type: "image",
          data: { url: "https://cdn.example.com/b.png" },
        },
        {
          id: "mixer-1",
          type: "mixer",
          data: {},
        },
      ],
      [
        { source: "image-a", target: "mixer-1", targetHandle: "base" },
        { source: "image-b", target: "mixer-1", targetHandle: "base" },
      ],
    );

    expect(resolveMixerPreviewFromGraph({ nodeId: "mixer-1", graph })).toEqual({
      status: "error",
      baseUrl: undefined,
      overlayUrl: undefined,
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
      error: "duplicate-handle-edge",
    });
  });
});

describe("resolveMixerPreview layer visibility", () => {
  it("keeps hidden layers listed so they can be shown again", () => {
    const layer = (id: string, handleId: string, visible: boolean) => ({
      id,
      handleId,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      visible,
    });
    const state = resolveMixerPreviewFromGraph({
      nodeId: "mixer",
      graph: buildGraphSnapshot([
        { id: "base", type: "image", data: { url: "https://cdn.example.com/base.png" } },
        { id: "top", type: "image", data: { url: "https://cdn.example.com/top.png" } },
        {
          id: "mixer",
          type: "mixer",
          data: {
            mixerVersion: 2,
            stage: null,
            layers: [layer("a", "layer-in", true), layer("b", "layer-in-2", false)],
          },
        },
      ], [
        { source: "base", target: "mixer", targetHandle: "layer-in" },
        { source: "top", target: "mixer", targetHandle: "layer-in-2" },
      ]),
    });

    expect(state.status).toBe("ready");
    expect(state.layers?.map((entry) => [entry.id, entry.visible])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });
});

describe("mixer render inputs and stage", () => {
  const cropData = { crop: { x: 0, y: 0, width: 0.5, height: 1 } };
  const nodes = [
    {
      id: "asset",
      type: "asset",
      data: { url: "https://cdn.example.com/original.jpg", intrinsicWidth: 2000, intrinsicHeight: 1000 },
    },
    { id: "crop", type: "crop", data: cropData },
    { id: "curves", type: "curves", data: { preset: "x" } },
    { id: "render", type: "render", data: { lastUploadUrl: "https://cdn.example.com/rendered.png" } },
    {
      id: "mixer",
      type: "mixer",
      data: { mixerVersion: 2, stage: { width: 3000, height: 600 }, layers: [] },
    },
  ];
  const edges = [
    { source: "asset", target: "crop" },
    { source: "crop", target: "curves" },
    { source: "curves", target: "render" },
    { source: "render", target: "mixer", targetHandle: "layer-in" },
  ];
  const expectedSource = {
    kind: "image",
    url: "https://cdn.example.com/original.jpg",
    width: 1000,
    height: 1000,
    steps: [
      { nodeId: "crop", type: "crop", params: cropData },
      { nodeId: "curves", type: "curves", params: { preset: "x" } },
    ],
  };

  it("feeds a render input with its pipeline and output size", () => {
    const state = resolveMixerPreviewFromGraph({
      nodeId: "mixer",
      graph: buildGraphSnapshot(nodes, edges),
    });

    expect(state.layers?.[0]?.source).toEqual(expectedSource);
  });

  it("lets the layer-in source override a stale persisted stage", () => {
    const state = resolveMixerPreviewFromGraph({
      nodeId: "mixer",
      graph: buildGraphSnapshot(nodes, edges),
    });

    expect(state.stage).toEqual({ width: 1000, height: 1000 });
  });

  it("keeps the persisted stage while nothing is connected to layer-in", () => {
    const state = resolveMixerPreviewFromGraph({
      nodeId: "mixer",
      graph: buildGraphSnapshot(
        [nodes[0]!, nodes[4]!],
        [{ source: "asset", target: "mixer", targetHandle: "layer-in-2" }],
      ),
    });

    expect(state.stage).toEqual({ width: 3000, height: 600 });
  });

  it("gives render and export the same layer source and stage", () => {
    const input = resolveRenderPreviewInputFromGraph({
      nodeId: "export",
      graph: buildGraphSnapshot(
        [...nodes, { id: "export", type: "render", data: {} }],
        [...edges, { source: "mixer", target: "export" }],
      ),
    });

    expect(input.sourceComposition?.stage).toEqual({ width: 1000, height: 1000 });
    expect(input.sourceComposition?.layers?.[0]?.source).toEqual(expectedSource);
  });
});

describe("resolveMixerPreview with every layer hidden", () => {
  it("is not ready, because there is nothing to show", () => {
    const state = resolveMixerPreviewFromGraph({
      nodeId: "mixer",
      graph: buildGraphSnapshot(
        [
          { id: "base", type: "image", data: { url: "https://cdn.example.com/base.png" } },
          {
            id: "mixer",
            type: "mixer",
            data: {
              mixerVersion: 2,
              stage: null,
              layers: [{ id: "a", handleId: "layer-in", x: 0, y: 0, width: 1, height: 1, visible: false }],
            },
          },
        ],
        [{ source: "base", target: "mixer", targetHandle: "layer-in" }],
      ),
    });

    expect(state.status).toBe("partial");
  });
});
