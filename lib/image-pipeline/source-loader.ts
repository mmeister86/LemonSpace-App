/**
 * Onboarding note:
 * Image pipeline utility for source loader. Keep CPU/WebGL/worker behavior deterministic so preview and render tests can assert parity.
 */

import type { RenderSourceComposition } from "@/lib/image-pipeline/render-types";
import {
  isEditorJsDataEmpty,
  normalizeTextNodeRichText,
  stripInlineHtml,
  type EditorJsRichTextData,
} from "@/lib/canvas-rich-text";
import { computeVisibleMixerContentRect } from "@/lib/mixer-crop-layout";
import { renderPipelineToCanvas } from "@/lib/image-pipeline/pipeline-canvas";

export const SOURCE_BITMAP_CACHE_MAX_ENTRIES = 32;
// A decoded bitmap counts width * height * 4 bytes. Entries still loading count as 0.
export const SOURCE_BITMAP_CACHE_MAX_BYTES = 384 * 1024 * 1024;

type CacheEntry = {
  promise: Promise<ImageBitmap>;
  bitmap?: ImageBitmap;
  bytes?: number;
  released?: boolean;
};

const imageBitmapCache = new Map<string, CacheEntry>();

// URLs held by in-flight compositions. A pinned entry is never evicted (and so never closed)
// because the composition keeps drawing from its bitmap across awaits.
const pinnedSourceUrls = new Map<string, number>();

function pinSourceUrls(sourceUrls: readonly string[]): void {
  for (const sourceUrl of sourceUrls) {
    pinnedSourceUrls.set(sourceUrl, (pinnedSourceUrls.get(sourceUrl) ?? 0) + 1);
  }
}

function unpinSourceUrls(sourceUrls: readonly string[]): void {
  for (const sourceUrl of sourceUrls) {
    const count = (pinnedSourceUrls.get(sourceUrl) ?? 0) - 1;
    if (count > 0) {
      pinnedSourceUrls.set(sourceUrl, count);
    } else {
      pinnedSourceUrls.delete(sourceUrl);
    }
  }
}

type LoadSourceBitmapOptions = {
  signal?: AbortSignal;
};

type LoadRenderSourceBitmapOptions = {
  sourceUrl?: string;
  sourceComposition?: RenderSourceComposition;
  signal?: AbortSignal;
};

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function closeBitmap(bitmap: ImageBitmap | undefined): void {
  if (typeof bitmap?.close === "function") {
    bitmap.close();
  }
}

function deleteCacheEntry(sourceUrl: string): void {
  const entry = imageBitmapCache.get(sourceUrl);
  if (!entry) {
    return;
  }

  entry.released = true;
  imageBitmapCache.delete(sourceUrl);
  closeBitmap(entry.bitmap);
}

function touchCacheEntry(sourceUrl: string, entry: CacheEntry): void {
  imageBitmapCache.delete(sourceUrl);
  imageBitmapCache.set(sourceUrl, entry);
}

function estimateBitmapBytes(bitmap: ImageBitmap): number {
  const bytes = bitmap.width * bitmap.height * 4;
  return Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
}

function getCachedBytes(): number {
  let total = 0;
  for (const entry of imageBitmapCache.values()) {
    total += entry.bytes ?? 0;
  }
  return total;
}

function evictIfNeeded(excludeSourceUrl?: string): void {
  while (
    imageBitmapCache.size > SOURCE_BITMAP_CACHE_MAX_ENTRIES ||
    getCachedBytes() > SOURCE_BITMAP_CACHE_MAX_BYTES
  ) {
    const oldestSourceUrl = [...imageBitmapCache.entries()].find(
      ([key, entry]) => key !== excludeSourceUrl && !pinnedSourceUrls.has(key) && entry.bitmap,
    )?.[0];

    if (!oldestSourceUrl) {
      return;
    }

    deleteCacheEntry(oldestSourceUrl);
  }
}

function isLikelyVideoUrl(sourceUrl: string): boolean {
  try {
    const url = new URL(sourceUrl, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const pathname = url.pathname.toLowerCase();

    if (pathname.includes("/api/pexels-video")) {
      return true;
    }

    return /\.(mp4|webm|ogg|ogv|mov|m4v)$/.test(pathname);
  } catch {
    return /\.(mp4|webm|ogg|ogv|mov|m4v)(?:\?|$)/i.test(sourceUrl);
  }
}

// Browsers auto-upgrade <img> on https pages but block fetch() for http URLs as mixed content.
function toFetchableUrl(sourceUrl: string): string {
  if (!globalThis.location?.origin.startsWith("https:")) {
    return sourceUrl;
  }

  return sourceUrl.replace(/^http:/i, "https:");
}

async function decodeVideoFrameBitmap(blob: Blob): Promise<ImageBitmap> {
  if (typeof document === "undefined") {
    return await createImageBitmap(blob);
  }

  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  const objectUrl = URL.createObjectURL(blob);
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("Render source video decode failed."));
      video.load();
    });

    return await createImageBitmap(video);
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function decodeBitmapFromResponse(sourceUrl: string, response: Response): Promise<ImageBitmap> {
  const contentType = response.headers?.get("content-type")?.toLowerCase() ?? "";
  const blob = await response.blob();
  const isVideo = contentType.startsWith("video/") || blob.type.startsWith("video/") || isLikelyVideoUrl(sourceUrl);

  if (isVideo) {
    return await decodeVideoFrameBitmap(blob);
  }

  return await createImageBitmap(blob);
}

export function clearSourceBitmapCache(): void {
  for (const sourceUrl of [...imageBitmapCache.keys()]) {
    deleteCacheEntry(sourceUrl);
  }
  pinnedSourceUrls.clear();
}

function getOrCreateSourceBitmapPromise(sourceUrl: string): Promise<ImageBitmap> {
  const cached = imageBitmapCache.get(sourceUrl);
  if (cached) {
    touchCacheEntry(sourceUrl, cached);
    return cached.promise;
  }

  const entry: CacheEntry = {
    promise: Promise.resolve(undefined as never),
  };

  const promise = (async () => {
    const response = await fetch(toFetchableUrl(sourceUrl));
    if (!response.ok) {
      throw new Error(`Render source failed: ${response.status}`);
    }

    const bitmap = await decodeBitmapFromResponse(sourceUrl, response);

    if (entry.released || imageBitmapCache.get(sourceUrl) !== entry) {
      closeBitmap(bitmap);
      return bitmap;
    }

    entry.bitmap = bitmap;
    entry.bytes = estimateBitmapBytes(bitmap);
    evictIfNeeded(sourceUrl);
    return bitmap;
  })();

  entry.promise = promise;
  imageBitmapCache.set(sourceUrl, entry);

  void promise.catch(() => {
    if (imageBitmapCache.get(sourceUrl) === entry) {
      imageBitmapCache.delete(sourceUrl);
    }
  });

  return promise;
}

async function awaitWithLocalAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  throwIfAborted(signal);

  if (!signal) {
    return await promise;
  }

  return await new Promise<T>((resolve, reject) => {
    const abortError = () => new DOMException("The operation was aborted.", "AbortError");

    const cleanup = () => {
      signal.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(abortError());
    };

    signal.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (value) => {
        cleanup();
        if (signal.aborted) {
          reject(abortError());
          return;
        }
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

export async function loadSourceBitmap(
  sourceUrl: string,
  options: LoadSourceBitmapOptions = {},
): Promise<ImageBitmap> {
  if (!sourceUrl || sourceUrl.trim().length === 0) {
    throw new Error("Render sourceUrl is required.");
  }

  if (typeof createImageBitmap !== "function") {
    throw new Error("ImageBitmap is not available in this environment.");
  }

  throwIfAborted(options.signal);

  const promise = getOrCreateSourceBitmapPromise(sourceUrl);
  return await awaitWithLocalAbort(promise, options.signal);
}

function createWorkingCanvas(width: number, height: number):
  | HTMLCanvasElement
  | OffscreenCanvas {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }

  throw new Error("Canvas rendering is not available in this environment.");
}

type WorkingCanvas = HTMLCanvasElement | OffscreenCanvas;
type WorkingCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function getWorkingCanvasContext(canvas: WorkingCanvas): WorkingCanvasContext {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new Error("Render composition could not create a 2D context.");
  }

  return context;
}

function readRichTextHtml(data: unknown): string {
  if (typeof data === "object" && data !== null && "text" in data) {
    const text = (data as { text?: unknown }).text;
    return typeof text === "string" ? text : "";
  }

  return "";
}

function collectListItemLines(item: unknown, lines: string[]): void {
  if (typeof item === "string") {
    lines.push(stripInlineHtml(item));
    return;
  }

  if (typeof item !== "object" || item === null) {
    return;
  }

  const record = item as { content?: unknown; items?: unknown };
  if (typeof record.content === "string") {
    lines.push(stripInlineHtml(record.content));
  }

  if (Array.isArray(record.items)) {
    for (const nestedItem of record.items) {
      collectListItemLines(nestedItem, lines);
    }
  }
}

function wrapCanvasText(
  context: WorkingCanvasContext,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [""];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && context.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
      continue;
    }

    current = candidate;
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

function drawTextLines(args: {
  context: WorkingCanvasContext;
  lines: readonly string[];
  x: number;
  y: number;
  maxWidth: number;
  lineHeight: number;
}): number {
  let y = args.y;
  for (const line of args.lines) {
    const wrapped = wrapCanvasText(args.context, line, args.maxWidth);
    for (const wrappedLine of wrapped) {
      args.context.fillText(wrappedLine, args.x, y);
      y += args.lineHeight;
    }
  }

  return y;
}

async function createTextLayerBitmap(source: {
  content: string;
  richText: EditorJsRichTextData;
  width: number;
  height: number;
}): Promise<ImageBitmap> {
  const width = Math.max(1, Math.round(source.width));
  const height = Math.max(1, Math.round(source.height));
  const canvas = createWorkingCanvas(width, height);
  const context = getWorkingCanvasContext(canvas);
  const richText = normalizeTextNodeRichText({
    content: source.content,
    richText: source.richText,
  });

  context.clearRect(0, 0, width, height);

  if (isEditorJsDataEmpty(richText)) {
    return await createImageBitmap(canvas);
  }

  context.fillStyle = "#111827";
  context.textBaseline = "top";

  const padding = 12;
  const maxWidth = Math.max(1, width - padding * 2);
  let y = padding;

  for (const block of richText.blocks) {
    if (y >= height - padding) {
      break;
    }

    if (block.type === "header") {
      context.font = "600 14px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
      y = drawTextLines({
        context,
        lines: [stripInlineHtml(readRichTextHtml(block.data))],
        x: padding,
        y,
        maxWidth,
        lineHeight: 20,
      }) + 4;
      continue;
    }

    if (block.type === "list") {
      const data = block.data as { style?: unknown; items?: unknown };
      const lines: string[] = [];
      if (Array.isArray(data.items)) {
        for (const [index, item] of data.items.entries()) {
          const beforeLength = lines.length;
          collectListItemLines(item, lines);
          const marker = data.style === "ordered" ? `${index + 1}. ` : "- ";
          if (lines.length > beforeLength) {
            lines[beforeLength] = `${marker}${lines[beforeLength]}`;
          }
        }
      }

      context.font = "400 14px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
      y = drawTextLines({
        context,
        lines,
        x: padding,
        y,
        maxWidth,
        lineHeight: 20,
      }) + 4;
      continue;
    }

    context.font = "400 14px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
    y = drawTextLines({
      context,
      lines: [stripInlineHtml(readRichTextHtml(block.data))],
      x: padding,
      y,
      maxWidth,
      lineHeight: 20,
    }) + 4;
  }

  return await createImageBitmap(canvas);
}

function mixerBlendModeToCompositeOperation(
  blendMode: RenderSourceComposition["blendMode"],
): GlobalCompositeOperation {
  if (blendMode === "normal") {
    return "source-over";
  }

  return blendMode;
}

function normalizeCompositionOpacity(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }

  return Math.max(0, Math.min(100, value)) / 100;
}

function normalizeRatio(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return value;
}

function roundRenderNumber(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function normalizeMixerRect(source: RenderSourceComposition): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const overlayX = Math.max(0, Math.min(0.9, normalizeRatio(source.overlayX, 0)));
  const overlayY = Math.max(0, Math.min(0.9, normalizeRatio(source.overlayY, 0)));
  const overlayWidth = Math.max(
    0.1,
    Math.min(1, normalizeRatio(source.overlayWidth, 1), 1 - overlayX),
  );
  const overlayHeight = Math.max(
    0.1,
    Math.min(1, normalizeRatio(source.overlayHeight, 1), 1 - overlayY),
  );

  return {
    x: overlayX,
    y: overlayY,
    width: overlayWidth,
    height: overlayHeight,
  };
}

function normalizeMixerCropEdges(source: RenderSourceComposition): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  const legacySource = source as RenderSourceComposition & {
    contentX?: number;
    contentY?: number;
    contentWidth?: number;
    contentHeight?: number;
  };
  const hasLegacyContentRect =
    legacySource.contentX !== undefined ||
    legacySource.contentY !== undefined ||
    legacySource.contentWidth !== undefined ||
    legacySource.contentHeight !== undefined;

  if (hasLegacyContentRect) {
    const contentX = Math.max(
      0,
      Math.min(0.9, normalizeRatio(legacySource.contentX ?? Number.NaN, 0)),
    );
    const contentY = Math.max(
      0,
      Math.min(0.9, normalizeRatio(legacySource.contentY ?? Number.NaN, 0)),
    );
    const contentWidth = Math.max(
      0.1,
      Math.min(1, normalizeRatio(legacySource.contentWidth ?? Number.NaN, 1), 1 - contentX),
    );
    const contentHeight = Math.max(
      0.1,
      Math.min(1, normalizeRatio(legacySource.contentHeight ?? Number.NaN, 1), 1 - contentY),
    );

    return {
      left: contentX,
      top: contentY,
      right: 1 - (contentX + contentWidth),
      bottom: 1 - (contentY + contentHeight),
    };
  }

  const cropLeft = Math.max(0, Math.min(0.9, normalizeRatio(source.cropLeft, 0)));
  const cropTop = Math.max(0, Math.min(0.9, normalizeRatio(source.cropTop, 0)));
  const cropRight = Math.max(0, Math.min(1 - cropLeft - 0.1, normalizeRatio(source.cropRight, 0)));
  const cropBottom = Math.max(
    0,
    Math.min(1 - cropTop - 0.1, normalizeRatio(source.cropBottom, 0)),
  );

  return {
    left: cropLeft,
    top: cropTop,
    right: cropRight,
    bottom: cropBottom,
  };
}

type MixerLayerBitmap = {
  bitmap: ImageBitmap;
  // True when this module created the bitmap just for this composition (text raster or
  // pipeline output). False when it belongs to the URL cache and must not be closed.
  transient: boolean;
};

function closeTransientBitmaps(layers: readonly MixerLayerBitmap[]): void {
  for (const layer of layers) {
    if (layer.transient) {
      closeBitmap(layer.bitmap);
    }
  }
}

function getMixerLayerSourceUrl(
  source: RenderSourceComposition["baseSource"] | RenderSourceComposition["overlaySource"],
  legacyUrl: string | undefined,
): string | undefined {
  if (source?.kind === "text") {
    return undefined;
  }

  return source?.kind === "image" ? source.url : legacyUrl;
}

async function loadMixerLayerBitmap(
  source: RenderSourceComposition["baseSource"] | RenderSourceComposition["overlaySource"],
  legacyUrl: string | undefined,
  signal?: AbortSignal,
): Promise<MixerLayerBitmap> {
  if (source?.kind === "text") {
    throwIfAborted(signal);
    return { bitmap: await createTextLayerBitmap(source), transient: true };
  }

  const sourceUrl = getMixerLayerSourceUrl(source, legacyUrl);
  if (!sourceUrl) {
    throw new Error("Mixer composition source is required.");
  }

  const bitmap = await loadSourceBitmap(sourceUrl, { signal });
  if (source?.kind !== "image" || !source.steps?.length) {
    return { bitmap, transient: false };
  }

  return {
    bitmap: await createImageBitmap(renderPipelineToCanvas(bitmap, source.steps, signal)),
    transient: true,
  };
}

// Settles every layer load; if any fails, closes the transient bitmaps of the ones that
// succeeded (nobody else holds them) before rethrowing the first failure.
async function loadAllMixerLayerBitmaps(
  loaders: ReadonlyArray<Promise<MixerLayerBitmap>>,
): Promise<MixerLayerBitmap[]> {
  const settled = await Promise.allSettled(loaders);
  const loaded: MixerLayerBitmap[] = [];
  let failure: { reason: unknown } | undefined;

  for (const result of settled) {
    if (result.status === "fulfilled") {
      loaded.push(result.value);
    } else {
      failure ??= { reason: result.reason };
    }
  }

  if (failure) {
    closeTransientBitmaps(loaded);
    throw failure.reason;
  }

  return loaded;
}

type LoadedMixerLayer = {
  layer: NonNullable<RenderSourceComposition["layers"]>[number];
  bitmap: ImageBitmap;
  transient: boolean;
};

function normalizeLayerStageSize(
  sourceComposition: RenderSourceComposition,
  loadedLayers: readonly LoadedMixerLayer[],
): { width: number; height: number } {
  const fallbackBitmap = loadedLayers[0]!.bitmap;
  const width =
    sourceComposition.stage &&
    Number.isFinite(sourceComposition.stage.width) &&
    sourceComposition.stage.width > 0
      ? Math.round(sourceComposition.stage.width)
      : fallbackBitmap.width;
  const height =
    sourceComposition.stage &&
    Number.isFinite(sourceComposition.stage.height) &&
    sourceComposition.stage.height > 0
      ? Math.round(sourceComposition.stage.height)
      : fallbackBitmap.height;

  const baseLayer = loadedLayers.find(({ layer }) => layer.handleId === "layer-in");
  const baseBitmap = baseLayer?.bitmap ?? fallbackBitmap;
  const stageAspectRatio = width / height;
  const baseAspectRatio = baseBitmap.width / baseBitmap.height;
  const hasSameBaseAspectRatio = Math.abs(stageAspectRatio - baseAspectRatio) <= 0.01;
  const isSmallerThanBaseBitmap = width < baseBitmap.width && height < baseBitmap.height;

  if (sourceComposition.stage && hasSameBaseAspectRatio && isSmallerThanBaseBitmap) {
    return {
      width: Math.max(1, Math.round(baseBitmap.width)),
      height: Math.max(1, Math.round(baseBitmap.height)),
    };
  }

  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
  };
}

async function loadMixerLayerCompositionBitmap(
  sourceComposition: RenderSourceComposition,
  signal?: AbortSignal,
): Promise<ImageBitmap> {
  const layerInputs = (sourceComposition.layers ?? []).filter((layer) => layer.visible);
  if (layerInputs.length === 0) {
    throw new Error("Mixer composition layer is required.");
  }

  const pinnedUrls = layerInputs.flatMap((layer) => {
    const sourceUrl = getMixerLayerSourceUrl(layer.source, undefined);
    return sourceUrl ? [sourceUrl] : [];
  });
  pinSourceUrls(pinnedUrls);

  let loadedLayers: LoadedMixerLayer[] = [];
  try {
    const layerBitmaps = await loadAllMixerLayerBitmaps(
      layerInputs.map((layer) => loadMixerLayerBitmap(layer.source, undefined, signal)),
    );
    loadedLayers = layerInputs.map((layer, index) => ({
      layer,
      ...layerBitmaps[index]!,
    }));

    throwIfAborted(signal);
    return await composeMixerLayers(sourceComposition, loadedLayers);
  } finally {
    closeTransientBitmaps(loadedLayers);
    unpinSourceUrls(pinnedUrls);
    evictIfNeeded();
  }
}

async function composeMixerLayers(
  sourceComposition: RenderSourceComposition,
  loadedLayers: readonly LoadedMixerLayer[],
): Promise<ImageBitmap> {
  const stage = normalizeLayerStageSize(sourceComposition, loadedLayers);
  const canvas = createWorkingCanvas(stage.width, stage.height);
  const context = getWorkingCanvasContext(canvas);

  context.clearRect(0, 0, stage.width, stage.height);

  for (const { layer, bitmap } of loadedLayers) {
    const frameX = layer.x * stage.width;
    const frameY = layer.y * stage.height;
    const frameWidth = layer.width * stage.width;
    const frameHeight = layer.height * stage.height;
    const cropLeft = layer.crop.left;
    const cropTop = layer.crop.top;
    const cropRight = layer.crop.right;
    const cropBottom = layer.crop.bottom;
    const sourceX = roundRenderNumber(cropLeft * bitmap.width);
    const sourceY = roundRenderNumber(cropTop * bitmap.height);
    const sourceWidth = roundRenderNumber((1 - cropLeft - cropRight) * bitmap.width);
    const sourceHeight = roundRenderNumber((1 - cropTop - cropBottom) * bitmap.height);
    const centerX = frameX + frameWidth / 2;
    const centerY = frameY + frameHeight / 2;

    context.save();
    context.globalCompositeOperation = mixerBlendModeToCompositeOperation(layer.blendMode);
    context.globalAlpha = normalizeCompositionOpacity(layer.opacity);
    context.translate(centerX, centerY);
    context.rotate((layer.rotation * Math.PI) / 180);
    context.beginPath();
    context.rect(-frameWidth / 2, -frameHeight / 2, frameWidth, frameHeight);
    context.clip();
    context.drawImage(
      bitmap,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      -frameWidth / 2,
      -frameHeight / 2,
      frameWidth,
      frameHeight,
    );
    context.restore();
  }

  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;

  return await createImageBitmap(canvas);
}

async function loadMixerCompositionBitmap(
  sourceComposition: RenderSourceComposition,
  signal?: AbortSignal,
): Promise<ImageBitmap> {
  if (sourceComposition.layers && sourceComposition.layers.length > 0) {
    return await loadMixerLayerCompositionBitmap(sourceComposition, signal);
  }

  const pinnedUrls = [
    getMixerLayerSourceUrl(sourceComposition.baseSource, sourceComposition.baseUrl),
    getMixerLayerSourceUrl(sourceComposition.overlaySource, sourceComposition.overlayUrl),
  ].filter((sourceUrl): sourceUrl is string => Boolean(sourceUrl));
  pinSourceUrls(pinnedUrls);

  let layerBitmaps: MixerLayerBitmap[] = [];
  try {
    layerBitmaps = await loadAllMixerLayerBitmaps([
      loadMixerLayerBitmap(sourceComposition.baseSource, sourceComposition.baseUrl, signal),
      loadMixerLayerBitmap(sourceComposition.overlaySource, sourceComposition.overlayUrl, signal),
    ]);

    throwIfAborted(signal);
    return await composeMixerBaseOverlay(
      sourceComposition,
      layerBitmaps[0]!.bitmap,
      layerBitmaps[1]!.bitmap,
    );
  } finally {
    closeTransientBitmaps(layerBitmaps);
    unpinSourceUrls(pinnedUrls);
    evictIfNeeded();
  }
}

async function composeMixerBaseOverlay(
  sourceComposition: RenderSourceComposition,
  baseBitmap: ImageBitmap,
  overlayBitmap: ImageBitmap,
): Promise<ImageBitmap> {
  const canvas = createWorkingCanvas(baseBitmap.width, baseBitmap.height);
  const context = getWorkingCanvasContext(canvas);

  context.clearRect(0, 0, baseBitmap.width, baseBitmap.height);
  context.drawImage(baseBitmap, 0, 0, baseBitmap.width, baseBitmap.height);

  const rect = normalizeMixerRect(sourceComposition);
  const frameX = rect.x * baseBitmap.width;
  const frameY = rect.y * baseBitmap.height;
  const frameWidth = rect.width * baseBitmap.width;
  const frameHeight = rect.height * baseBitmap.height;
  const cropEdges = normalizeMixerCropEdges(sourceComposition);
  const sourceX = cropEdges.left * overlayBitmap.width;
  const sourceY = cropEdges.top * overlayBitmap.height;
  const sourceWidth = (1 - cropEdges.left - cropEdges.right) * overlayBitmap.width;
  const sourceHeight = (1 - cropEdges.top - cropEdges.bottom) * overlayBitmap.height;
  const visibleRect = computeVisibleMixerContentRect({
    frameAspectRatio: frameHeight > 0 ? frameWidth / frameHeight : 1,
    sourceWidth: overlayBitmap.width,
    sourceHeight: overlayBitmap.height,
    cropLeft: cropEdges.left,
    cropTop: cropEdges.top,
    cropRight: cropEdges.right,
    cropBottom: cropEdges.bottom,
    fit: "width",
  });
  const destX = frameX + (visibleRect?.x ?? 0) * frameWidth;
  const destY = frameY + (visibleRect?.y ?? 0) * frameHeight;
  const destWidth = (visibleRect?.width ?? 1) * frameWidth;
  const destHeight = (visibleRect?.height ?? 1) * frameHeight;

  context.globalCompositeOperation = mixerBlendModeToCompositeOperation(
    sourceComposition.blendMode,
  );
  context.globalAlpha = normalizeCompositionOpacity(sourceComposition.opacity);
  context.save();
  context.beginPath();
  context.rect(frameX, frameY, frameWidth, frameHeight);
  context.clip();
  context.drawImage(
    overlayBitmap,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    destX,
    destY,
    destWidth,
    destHeight,
  );
  context.restore();
  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;

  return await createImageBitmap(canvas);
}

export async function loadRenderSourceBitmap(
  options: LoadRenderSourceBitmapOptions,
): Promise<ImageBitmap> {
  if (options.sourceComposition) {
    if (options.sourceComposition.kind !== "mixer") {
      throw new Error(`Unsupported source composition '${options.sourceComposition.kind}'.`);
    }

    return await loadMixerCompositionBitmap(options.sourceComposition, options.signal);
  }

  if (!options.sourceUrl) {
    throw new Error("Render source is required.");
  }

  return await loadSourceBitmap(options.sourceUrl, { signal: options.signal });
}
