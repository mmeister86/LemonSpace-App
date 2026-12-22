/**
 * Full-resolution pipeline run onto a canvas. Used where a processed image is an
 * input to further compositing, like a render node feeding a mixer layer.
 */

import { runFullPipelineWithBackendRouter } from "@/lib/image-pipeline/backend/backend-router";
import type { PipelineStep } from "@/lib/image-pipeline/contracts";
import {
  applyGeometryStepsToSource,
  partitionPipelineSteps,
} from "@/lib/image-pipeline/geometry-transform";

export function renderPipelineToCanvas(
  bitmap: ImageBitmap,
  steps: readonly PipelineStep[],
  signal?: AbortSignal,
): HTMLCanvasElement | OffscreenCanvas {
  const { geometrySteps, tonalSteps } = partitionPipelineSteps(steps);
  const { canvas, context, width, height } = applyGeometryStepsToSource({
    source: bitmap,
    sourceWidth: bitmap.width,
    sourceHeight: bitmap.height,
    steps: geometrySteps,
    signal,
  });

  if (tonalSteps.length > 0) {
    const imageData = context.getImageData(0, 0, width, height);
    runFullPipelineWithBackendRouter({
      pixels: imageData.data,
      steps: tonalSteps,
      width,
      height,
      executionOptions: { shouldAbort: () => Boolean(signal?.aborted) },
    });
    context.putImageData(imageData, 0, 0);
  }

  return canvas;
}
