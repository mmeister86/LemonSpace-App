/**
 * Onboarding note:
 * Image pipeline utility for preview renderer. Keep CPU/WebGL/worker behavior deterministic so preview and render tests can assert parity.
 */

import type { PipelineStep } from "@/lib/image-pipeline/contracts";
import {
  getPreviewBackendHintForSteps,
  runPreviewStepWithBackendRouter,
} from "@/lib/image-pipeline/backend/backend-router";
import { computeHistogram, emptyHistogram, type HistogramData } from "@/lib/image-pipeline/histogram";
import {
  applyGeometryStepsToSource,
  partitionPipelineSteps,
} from "@/lib/image-pipeline/geometry-transform";
import { loadRenderSourceBitmap } from "@/lib/image-pipeline/source-loader";
import type { RenderSourceComposition } from "@/lib/image-pipeline/render-types";

export type PreviewRenderResult = {
  width: number;
  height: number;
  imageData: ImageData;
  histogram: HistogramData;
};

type PreviewCanvas = HTMLCanvasElement | OffscreenCanvas;
type PreviewContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function createPreviewContext(width: number, height: number): PreviewContext {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("Preview renderer could not create 2D context.");
    }

    return context;
  }

  if (typeof OffscreenCanvas !== "undefined") {
    const canvas: PreviewCanvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("Preview renderer could not create offscreen 2D context.");
    }

    return context;
  }

  throw new Error("Preview rendering is not available in this environment.");
}

// A macrotask never depends on rendering, so it works in workers and hidden tabs.
async function yieldToMainOrWorkerLoop(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(() => resolve(), 0);
  });
}

export async function renderPreview(options: {
  sourceUrl?: string;
  sourceComposition?: RenderSourceComposition;
  steps: readonly PipelineStep[];
  previewWidth: number;
  includeHistogram?: boolean;
  signal?: AbortSignal;
}): Promise<PreviewRenderResult> {
  const bitmap = await loadRenderSourceBitmap({
    sourceUrl: options.sourceUrl,
    sourceComposition: options.sourceComposition,
    signal: options.signal,
  });
  const { geometrySteps, tonalSteps } = partitionPipelineSteps(options.steps);
  let source: CanvasImageSource;
  let sourceWidth: number;
  let sourceHeight: number;

  if (geometrySteps.length === 0) {
    // Same validation and abort check as applyGeometryStepsToSource, without
    // allocating a source-sized copy. With no steps that copy is a 1:1 draw, so
    // drawing the bitmap straight into the preview context yields the same pixels.
    throwIfAborted(options.signal);
    if (
      !Number.isFinite(bitmap.width) ||
      bitmap.width <= 0 ||
      !Number.isFinite(bitmap.height) ||
      bitmap.height <= 0
    ) {
      throw new Error("Invalid sourceWidth. Expected a positive finite number.");
    }
    source = bitmap;
    sourceWidth = Math.max(1, Math.round(bitmap.width));
    sourceHeight = Math.max(1, Math.round(bitmap.height));
  } else {
    const geometryResult = applyGeometryStepsToSource({
      source: bitmap,
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
      steps: geometrySteps,
      signal: options.signal,
    });
    source = geometryResult.canvas;
    sourceWidth = geometryResult.width;
    sourceHeight = geometryResult.height;
  }

  const width = Math.max(1, Math.round(options.previewWidth));
  const height = Math.max(1, Math.round((sourceHeight / sourceWidth) * width));

  throwIfAborted(options.signal);

  const context = createPreviewContext(width, height);

  context.drawImage(source, 0, 0, width, height);
  const imageData = context.getImageData(0, 0, width, height);
  const backendHint = getPreviewBackendHintForSteps(tonalSteps);

  for (let index = 0; index < tonalSteps.length; index += 1) {
    runPreviewStepWithBackendRouter({
      pixels: imageData.data,
      step: tonalSteps[index]!,
      width,
      height,
      backendHint,
      executionOptions: {
        shouldAbort: () => Boolean(options.signal?.aborted),
      },
    });
    await yieldToMainOrWorkerLoop();

    throwIfAborted(options.signal);
  }

  throwIfAborted(options.signal);

  const histogram = options.includeHistogram === false
    ? emptyHistogram()
    : computeHistogram(imageData.data);

  return {
    width,
    height,
    imageData,
    histogram,
  };
}
