/**
 * Onboarding note:
 * Builds preview pipelines from Canvas graph structure so render and crop nodes can share traversal logic.
 */

import {
  hashPipeline,
  type PipelineStep,
} from "@/lib/image-pipeline/contracts";
import {
  editorJsDataToPlainText,
  normalizeTextNodeRichText,
  toPersistedEditorJsRichText,
  type EditorJsRichTextData,
} from "@/lib/canvas-rich-text";
import {
  buildMixerLayerHandleId,
  createDefaultMixerLayerData,
  MAX_MIXER_LAYERS,
  MIXER_SOURCE_NODE_TYPES,
  normalizeMixerLayerCompositionData,
  normalizeMixerLayerHandle,
  normalizeMixerCompositionData,
  type MixerBlendMode,
  type NormalizedMixerLayerData,
} from "@/lib/canvas-mixer-normalization";
import {
  resolveMixerBaseStageFromGraph,
  resolveMixerSourceStageSize,
} from "@/lib/canvas-mixer-stage";
import { readNodeBypassed } from "@/lib/canvas-node-favorite";
import type { CanvasPreviewSourceQuality } from "@/lib/canvas-preview-quality";

export type RenderPreviewGraphNode = {
  id: string;
  type: string;
  data?: unknown;
};

export type RenderPreviewGraphEdge = {
  source: string;
  target: string;
};

export type RenderPreviewInput = {
  sourceUrl: string | null;
  sourceComposition?: RenderPreviewSourceComposition;
  isAlphaBearing?: boolean;
  steps: PipelineStep[];
};

export type ResolvedPreviewSourceImage = {
  url: string;
  isAlphaBearing: boolean;
};

export type MixerImageLayerSource = {
  kind: "image";
  url: string;
  width?: number;
  height?: number;
  /** Pipeline of a render input, applied to `url` before compositing. */
  steps?: PipelineStep[];
};

export type MixerTextLayerSource = {
  kind: "text";
  content: string;
  richText: EditorJsRichTextData;
  width: number;
  height: number;
};

export type MixerLayerSource = MixerImageLayerSource | MixerTextLayerSource;

export type RenderPreviewMixerLayer = NormalizedMixerLayerData & {
  source: MixerLayerSource;
};

export type RenderPreviewSourceComposition = {
  kind: "mixer";
  stage?: { width: number; height: number } | null;
  layers?: RenderPreviewMixerLayer[];
  baseUrl?: string;
  overlayUrl?: string;
  baseSource?: MixerLayerSource;
  overlaySource?: MixerLayerSource;
  blendMode: MixerBlendMode;
  opacity: number;
  overlayX: number;
  overlayY: number;
  overlayWidth: number;
  overlayHeight: number;
  cropLeft: number;
  cropTop: number;
  cropRight: number;
  cropBottom: number;
};

export type CanvasGraphNodeLike = {
  id: string;
  type: string;
  data?: unknown;
  width?: number | null;
  height?: number | null;
  measured?: {
    width?: number | null;
    height?: number | null;
  } | null;
  style?: {
    width?: number | string | null;
    height?: number | string | null;
  } | null;
};

export type CanvasGraphEdgeLike = {
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  kind?: "data" | "provenance" | string | null;
  className?: string | null;
};

export type CanvasGraphSnapshot = {
  nodesById: ReadonlyMap<string, CanvasGraphNodeLike>;
  incomingEdgesByTarget: ReadonlyMap<string, readonly CanvasGraphEdgeLike[]>;
};

type RenderPreviewResolvedInput = RenderPreviewInput;

export type CanvasGraphNodeDataOverrides = ReadonlyMap<string, unknown>;

export type RenderPreviewSourceQuality = CanvasPreviewSourceQuality;

export function shouldFastPathPreviewPipeline(
  steps: readonly Pick<PipelineStep, "nodeId">[],
  overrides: CanvasGraphNodeDataOverrides,
): boolean {
  if (steps.length === 0 || overrides.size === 0) {
    return false;
  }

  return steps.some((step) => overrides.has(step.nodeId));
}

export type BuildGraphSnapshotOptions = {
  includeTempEdges?: boolean;
  nodeDataOverrides?: CanvasGraphNodeDataOverrides;
};

function hashNodeData(value: unknown): string {
  return JSON.stringify(value);
}

function pruneNodeDataOverride(data: unknown, override: unknown): unknown {
  return hashNodeData(data) === hashNodeData(override) ? undefined : override;
}

export function pruneCanvasGraphNodeDataOverrides(
  nodes: readonly CanvasGraphNodeLike[],
  overrides: CanvasGraphNodeDataOverrides,
): CanvasGraphNodeDataOverrides {
  if (overrides.size === 0) {
    return overrides;
  }

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  let nextOverrides: Map<string, unknown> | null = null;

  for (const [nodeId, override] of overrides) {
    const node = nodesById.get(nodeId);
    const nextOverride = node ? pruneNodeDataOverride(node.data, override) : undefined;

    if (nextOverride === undefined) {
      nextOverrides ??= new Map(overrides);
      nextOverrides.delete(nodeId);
      continue;
    }

    if (nextOverride !== override && !nextOverrides) {
      nextOverrides = new Map(overrides);
    }

    if (nextOverrides) {
      nextOverrides.set(nodeId, nextOverride);
    }
  }

  return nextOverrides ?? overrides;
}

type RenderResolutionOption = "original" | "2x" | "custom";
type RenderFormatOption = "png" | "jpeg" | "webp";

const DEFAULT_OUTPUT_RESOLUTION: RenderResolutionOption = "original";
const DEFAULT_FORMAT: RenderFormatOption = "png";
const DEFAULT_JPEG_QUALITY = 90;
const MIN_CUSTOM_DIMENSION = 1;
const MAX_CUSTOM_DIMENSION = 16_384;
const MIXER_RENDER_SIZING_HASH_VERSION = 3;

function sanitizeDimension(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined;
  }

  const rounded = Math.round(value);
  if (rounded < MIN_CUSTOM_DIMENSION || rounded > MAX_CUSTOM_DIMENSION) {
    return undefined;
  }

  return rounded;
}

const SOURCE_NODE_TYPES = new Set([
  "image",
  "ai-image",
  "asset",
  "bg-remove-output",
  "change-camera",
  "video",
  "asset-video",
  "ai-video",
]);

export const RENDER_PREVIEW_PIPELINE_TYPES = new Set([
  "crop",
  "curves",
  "color-adjust",
  "light-adjust",
  "detail-adjust",
]);

const DEFAULT_TEXT_SOURCE_WIDTH = 256;
const DEFAULT_TEXT_SOURCE_HEIGHT = 120;

function resolvePositiveDimension(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return value;
}

function resolveNodeDimension(
  node: CanvasGraphNodeLike,
  key: "width" | "height",
  fallback: number,
): number {
  return (
    resolvePositiveDimension(node[key]) ??
    resolvePositiveDimension(node.measured?.[key]) ??
    resolvePositiveDimension(node.style?.[key]) ??
    fallback
  );
}

function imageLayerSourceFromNode(
  node: CanvasGraphNodeLike,
  url: string,
  graph?: CanvasGraphSnapshot,
): MixerImageLayerSource {
  const dimensions = resolveMixerSourceStageSize(node, graph);
  return {
    kind: "image",
    url,
    ...(dimensions ? dimensions : {}),
  };
}

export function resolveTextLayerSource(node: CanvasGraphNodeLike): MixerTextLayerSource {
  const data = (node.data ?? {}) as { content?: string; richText?: unknown };
  const normalizedRichText = normalizeTextNodeRichText(data);
  const richText = toPersistedEditorJsRichText(normalizedRichText);
  const content =
    typeof data.content === "string" && data.content.length > 0
      ? data.content
      : editorJsDataToPlainText(normalizedRichText);

  return {
    kind: "text",
    content,
    richText,
    width: resolveNodeDimension(node, "width", DEFAULT_TEXT_SOURCE_WIDTH),
    height: resolveNodeDimension(node, "height", DEFAULT_TEXT_SOURCE_HEIGHT),
  };
}

export function resolveRenderFingerprint(data: unknown): {
  resolution: RenderResolutionOption;
  customWidth?: number;
  customHeight?: number;
  format: RenderFormatOption;
  jpegQuality?: number;
} {
  const record = (data ?? {}) as Record<string, unknown>;
  const resolution: RenderResolutionOption =
    record.outputResolution === "2x" || record.outputResolution === "custom"
      ? record.outputResolution
      : DEFAULT_OUTPUT_RESOLUTION;

  const format: RenderFormatOption =
    record.format === "jpeg" || record.format === "webp"
      ? record.format
      : DEFAULT_FORMAT;

  const jpegQuality =
    typeof record.jpegQuality === "number" && Number.isFinite(record.jpegQuality)
      ? Math.max(1, Math.min(100, Math.round(record.jpegQuality)))
      : DEFAULT_JPEG_QUALITY;

  return {
    resolution,
    customWidth: resolution === "custom" ? sanitizeDimension(record.customWidth) : undefined,
    customHeight: resolution === "custom" ? sanitizeDimension(record.customHeight) : undefined,
    format,
    jpegQuality: format === "jpeg" ? jpegQuality : undefined,
  };
}

export function resolveRenderPipelineHash(args: {
  sourceUrl: string | null;
  sourceComposition?: RenderPreviewSourceComposition;
  steps: PipelineStep[];
  data: unknown;
}): string | null {
  if (!args.sourceUrl && !args.sourceComposition) {
    return null;
  }

  return hashPipeline(
    {
      source:
        args.sourceComposition?.kind === "mixer"
          ? {
              ...args.sourceComposition,
              renderSizingVersion: MIXER_RENDER_SIZING_HASH_VERSION,
            }
          : args.sourceComposition ?? args.sourceUrl,
      render: resolveRenderFingerprint(args.data),
    },
    args.steps,
  );
}

export function resolveNodeImageUrl(
  data: unknown,
  options: { sourceQuality?: RenderPreviewSourceQuality } = {},
): string | null {
  const record = (data ?? {}) as Record<string, unknown>;
  const directUrl = typeof record.url === "string" ? record.url : null;
  const lastUploadUrl =
    typeof record.lastUploadUrl === "string" ? record.lastUploadUrl : null;
  const previewUrl =
    typeof record.previewUrl === "string" ? record.previewUrl : null;

  if (options.sourceQuality === "preview") {
    if (previewUrl && previewUrl.length > 0) {
      return previewUrl;
    }
    if (directUrl && directUrl.length > 0) {
      return directUrl;
    }
    if (lastUploadUrl && lastUploadUrl.length > 0) {
      return lastUploadUrl;
    }
    return null;
  }

  if (directUrl && directUrl.length > 0) {
    return directUrl;
  }

  if (lastUploadUrl && lastUploadUrl.length > 0) {
    return lastUploadUrl;
  }

  if (previewUrl && previewUrl.length > 0) {
    return previewUrl;
  }

  return null;
}

function resolveSourceNodeUrl(
  node: CanvasGraphNodeLike,
  options: { sourceQuality?: RenderPreviewSourceQuality } = {},
): string | null {
  if (readNodeBypassed(node.data)) {
    return null;
  }

  const data = (node.data ?? {}) as Record<string, unknown>;

  if (node.type === "bg-remove-output") {
    const transform = data.transform;
    const transformNodeId =
      transform && typeof transform === "object"
        ? (transform as Record<string, unknown>).transformNodeId
        : undefined;
    if (typeof transformNodeId === "string" && transformNodeId.length > 0) {
      return resolveNodeImageUrl(node.data, options);
    }
    return resolveNodeImageUrl(node.data, options);
  }

  if (node.type === "asset-video") {
    const mp4Url = typeof data.mp4Url === "string" ? data.mp4Url : null;
    if (mp4Url && mp4Url.length > 0) {
      return `/api/pexels-video?u=${encodeURIComponent(mp4Url)}`;
    }
  }

  if (node.type === "video" || node.type === "ai-video") {
    const directUrl = typeof data.url === "string" ? data.url : null;
    if (directUrl && directUrl.length > 0) {
      return directUrl;
    }
  }

  return resolveNodeImageUrl(node.data, options);
}

function isAlphaBearingSourceNode(node: CanvasGraphNodeLike): boolean {
  if (node.type === "bg-remove-output") {
    return true;
  }

  const data = (node.data ?? {}) as Record<string, unknown>;
  if (data.source === "freepik-bg-remove") {
    return true;
  }

  const transform = data.transform;
  if (transform && typeof transform === "object") {
    const operation = (transform as Record<string, unknown>).operation;
    if (operation === "bg-remove") {
      return true;
    }
  }

  return false;
}

function resolveBgRemoveOutputTransformNode(args: {
  node: CanvasGraphNodeLike;
  graph: CanvasGraphSnapshot;
}): CanvasGraphNodeLike | null {
  const data = (args.node.data ?? {}) as Record<string, unknown>;
  const transform = data.transform;
  const transformNodeId =
    transform && typeof transform === "object"
      ? (transform as Record<string, unknown>).transformNodeId
      : undefined;
  if (typeof transformNodeId !== "string" || transformNodeId.length === 0) {
    return null;
  }
  return args.graph.nodesById.get(transformNodeId) ?? null;
}

function resolveSourceNodeUrlFromGraph(
  node: CanvasGraphNodeLike,
  graph: CanvasGraphSnapshot,
  options: { sourceQuality?: RenderPreviewSourceQuality } = {},
): string | null {
  if (node.type === "bg-remove-output") {
    const transformNode = resolveBgRemoveOutputTransformNode({ node, graph });
    if (transformNode && readNodeBypassed(transformNode.data)) {
      return null;
    }
  }

  return resolveSourceNodeUrl(node, options);
}

export function resolvePreviewSourceImageFromGraph(
  node: CanvasGraphNodeLike,
  graph: CanvasGraphSnapshot,
  options: { sourceQuality?: RenderPreviewSourceQuality } = {},
): ResolvedPreviewSourceImage | null {
  const url = resolveSourceNodeUrlFromGraph(node, graph, options);
  if (!url) {
    return null;
  }

  return {
    url,
    isAlphaBearing: isAlphaBearingSourceNode(node),
  };
}

export function resolveRenderOutputUrl(
  node: CanvasGraphNodeLike,
  options: { sourceQuality?: RenderPreviewSourceQuality } = {},
): string | null {
  if (readNodeBypassed(node.data)) {
    return null;
  }

  const data = (node.data ?? {}) as Record<string, unknown>;

  const lastUploadUrl =
    typeof data.lastUploadUrl === "string" && data.lastUploadUrl.length > 0
      ? data.lastUploadUrl
      : null;

  if (options.sourceQuality === "preview") {
    return (
      resolveNodeImageUrl(node.data, { sourceQuality: options.sourceQuality }) ??
      lastUploadUrl
    );
  }

  if (lastUploadUrl) {
    return lastUploadUrl;
  }

  return resolveNodeImageUrl(node.data, options);
}

function resolveMixerHandleEdge(args: {
  incomingEdges: readonly CanvasGraphEdgeLike[];
  handle: "base" | "overlay";
}): CanvasGraphEdgeLike | null {
  const filtered = args.incomingEdges.filter((edge) => {
    if (args.handle === "base") {
      return edge.targetHandle === "base" || edge.targetHandle == null || edge.targetHandle === "";
    }

    return edge.targetHandle === "overlay";
  });

  if (filtered.length !== 1) {
    return null;
  }

  return filtered[0] ?? null;
}

function resolveMixerLayerSourceFromNode(args: {
  node: CanvasGraphNodeLike;
  graph: CanvasGraphSnapshot;
  sourceQuality?: RenderPreviewSourceQuality;
}): MixerLayerSource | null {
  if (readNodeBypassed(args.node.data)) {
    return null;
  }

  if (!MIXER_SOURCE_NODE_TYPES.has(args.node.type)) {
    return null;
  }

  if (args.node.type === "text") {
    return resolveTextLayerSource(args.node);
  }

  if (args.node.type === "render") {
    const preview = resolveRenderPreviewInputFromGraph({
      nodeId: args.node.id,
      graph: args.graph,
      sourceQuality: args.sourceQuality,
    });
    if (preview.sourceComposition) {
      return null;
    }
    if (preview.sourceUrl) {
      return {
        ...imageLayerSourceFromNode(args.node, preview.sourceUrl, args.graph),
        ...(preview.steps.length > 0 ? { steps: preview.steps } : {}),
      };
    }

    const directRenderUrl = resolveRenderOutputUrl(args.node, {
      sourceQuality: args.sourceQuality,
    });
    if (directRenderUrl) {
      return imageLayerSourceFromNode(args.node, directRenderUrl);
    }

    return null;
  }

  const url = resolveNodeImageUrl(args.node.data, {
    sourceQuality: args.sourceQuality,
  });
  return url ? imageLayerSourceFromNode(args.node, url) : null;
}

function resolveMixerLayerSourceFromEdge(args: {
  edge: CanvasGraphEdgeLike | null;
  graph: CanvasGraphSnapshot;
  sourceQuality?: RenderPreviewSourceQuality;
}): MixerLayerSource | null {
  if (!args.edge) {
    return null;
  }

  const sourceNode = args.graph.nodesById.get(args.edge.source);
  if (!sourceNode) {
    return null;
  }

  return resolveMixerLayerSourceFromNode({
    node: sourceNode,
    graph: args.graph,
    sourceQuality: args.sourceQuality,
  });
}

function isV2MixerData(data: unknown): boolean {
  const record = (data ?? {}) as Record<string, unknown>;
  return record.mixerVersion === 2 || Array.isArray(record.layers);
}

function isV2MixerHandle(handle: string | null | undefined): boolean {
  return typeof handle === "string" && (handle === "layer-in" || handle.startsWith("layer-in-"));
}

function mergeLayersWithIncomingHandles(args: {
  layers: readonly NormalizedMixerLayerData[];
  incomingEdges: readonly CanvasGraphEdgeLike[];
  graph: CanvasGraphSnapshot;
  stage: { width: number; height: number } | null;
}): NormalizedMixerLayerData[] {
  const layers = [...args.layers];
  const seen = new Set(layers.map((layer) => layer.handleId));

  for (let index = 0; index < MAX_MIXER_LAYERS; index += 1) {
    const handle = buildMixerLayerHandleId(index);
    if (seen.has(handle)) {
      continue;
    }

    const edge = args.incomingEdges.find(
      (candidate) => normalizeMixerLayerHandle(candidate.targetHandle) === handle,
    );
    if (!edge) {
      continue;
    }
    const sourceNode = args.graph.nodesById.get(edge.source);
    seen.add(handle);
    layers.push(createDefaultMixerLayerData(handle, layers.length, {
      stage: args.stage,
      sourceSize: sourceNode ? resolveMixerSourceStageSize(sourceNode, args.graph) : null,
    }));
  }

  return layers;
}

function resolveRenderMixerLayerSourcesFromGraph(args: {
  node: CanvasGraphNodeLike;
  graph: CanvasGraphSnapshot;
  sourceQuality?: RenderPreviewSourceQuality;
}): RenderPreviewSourceComposition | null {
  const normalized = normalizeMixerLayerCompositionData(args.node.data);
  const incomingEdges = args.graph.incomingEdgesByTarget.get(args.node.id) ?? [];
  // The persisted stage only caches the layer-in size, so the live source wins.
  const stage =
    resolveMixerBaseStageFromGraph({
      incomingEdges,
      graph: args.graph,
    }) ?? normalized.stage;
  const normalizedLayers = mergeLayersWithIncomingHandles({
    layers: normalized.layers,
    incomingEdges,
    graph: args.graph,
    stage,
  });
  const edgeByHandle = new Map<string, CanvasGraphEdgeLike>();

  for (const edge of incomingEdges) {
    const handle = normalizeMixerLayerHandle(edge.targetHandle);
    if (!handle || edgeByHandle.has(handle)) {
      continue;
    }
    edgeByHandle.set(handle, edge);
  }

  const layers: RenderPreviewMixerLayer[] = [];
  for (const layer of normalizedLayers) {
    if (!layer.visible) {
      continue;
    }

    const source = resolveMixerLayerSourceFromEdge({
      edge: edgeByHandle.get(layer.handleId) ?? null,
      graph: args.graph,
      sourceQuality: args.sourceQuality,
    });
    if (!source) {
      continue;
    }

    layers.push({ ...layer, source });
  }

  if (layers.length === 0) {
    return null;
  }

  return {
    kind: "mixer",
    stage,
    layers,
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
  };
}

function resolveRenderMixerCompositionFromGraph(args: {
  node: CanvasGraphNodeLike;
  graph: CanvasGraphSnapshot;
  sourceQuality?: RenderPreviewSourceQuality;
}): RenderPreviewSourceComposition | null {
  if (readNodeBypassed(args.node.data)) {
    return null;
  }

  const incomingEdges = args.graph.incomingEdgesByTarget.get(args.node.id) ?? [];
  if (isV2MixerData(args.node.data) || incomingEdges.some((edge) => isV2MixerHandle(edge.targetHandle))) {
    return resolveRenderMixerLayerSourcesFromGraph(args);
  }

  const baseEdge = resolveMixerHandleEdge({ incomingEdges, handle: "base" });
  const overlayEdge = resolveMixerHandleEdge({ incomingEdges, handle: "overlay" });
  const baseSource = resolveMixerLayerSourceFromEdge({
    edge: baseEdge,
    graph: args.graph,
    sourceQuality: args.sourceQuality,
  });
  const overlaySource = resolveMixerLayerSourceFromEdge({
    edge: overlayEdge,
    graph: args.graph,
    sourceQuality: args.sourceQuality,
  });

  if (!baseSource || !overlaySource) {
    return null;
  }

  const normalized = normalizeMixerCompositionData(args.node.data);

  return {
    kind: "mixer",
    ...(baseSource.kind === "image" ? { baseUrl: baseSource.url } : { baseSource }),
    ...(overlaySource.kind === "image"
      ? { overlayUrl: overlaySource.url }
      : { overlaySource }),
    ...normalized,
  };
}

export function buildGraphSnapshot(
  nodes: readonly CanvasGraphNodeLike[],
  edges: readonly CanvasGraphEdgeLike[],
  options: boolean | BuildGraphSnapshotOptions = false,
): CanvasGraphSnapshot {
  const includeTempEdges =
    typeof options === "boolean" ? options : (options.includeTempEdges ?? false);
  const nodeDataOverrides = typeof options === "boolean" ? undefined : options.nodeDataOverrides;
  const nodesById = new Map<string, CanvasGraphNodeLike>();
  for (const node of nodes) {
    const nextNode = nodeDataOverrides?.has(node.id)
      ? { ...node, data: nodeDataOverrides.get(node.id) }
      : node;
    nodesById.set(node.id, nextNode);
  }

  const incomingEdgesByTarget = new Map<string, CanvasGraphEdgeLike[]>();
  for (const edge of edges) {
    if (
      (!includeTempEdges && edge.className === "temp") ||
      edge.kind === "provenance" ||
      edge.className === "provenance"
    ) {
      continue;
    }

    const bucket = incomingEdgesByTarget.get(edge.target);
    if (bucket) {
      bucket.push(edge);
    } else {
      incomingEdgesByTarget.set(edge.target, [edge]);
    }
  }

  for (const edgesForTarget of incomingEdgesByTarget.values()) {
    edgesForTarget.sort((left, right) => {
      const sourceCompare = left.source.localeCompare(right.source);
      if (sourceCompare !== 0) return sourceCompare;
      const leftHandle = left.sourceHandle ?? "";
      const rightHandle = right.sourceHandle ?? "";
      const handleCompare = leftHandle.localeCompare(rightHandle);
      if (handleCompare !== 0) return handleCompare;
      return (left.targetHandle ?? "").localeCompare(right.targetHandle ?? "");
    });
  }

  return {
    nodesById,
    incomingEdgesByTarget,
  };
}

function getSortedIncomingEdge(
  incomingEdges: readonly CanvasGraphEdgeLike[] | undefined,
): CanvasGraphEdgeLike | null {
  if (!incomingEdges || incomingEdges.length === 0) {
    return null;
  }

  return incomingEdges[0] ?? null;
}

function walkUpstreamFromGraph(
  graph: CanvasGraphSnapshot,
  nodeId: string,
): { path: CanvasGraphNodeLike[]; selectedEdges: CanvasGraphEdgeLike[] } {
  const path: CanvasGraphNodeLike[] = [];
  const selectedEdges: CanvasGraphEdgeLike[] = [];
  const visiting = new Set<string>();

  const visit = (currentId: string): void => {
    if (visiting.has(currentId)) {
      throw new Error(`Cycle detected in pipeline graph at node '${currentId}'.`);
    }

    visiting.add(currentId);

    const incoming = getSortedIncomingEdge(graph.incomingEdgesByTarget.get(currentId));
    if (incoming) {
      selectedEdges.push(incoming);
      visit(incoming.source);
    }

    visiting.delete(currentId);

    const current = graph.nodesById.get(currentId);
    if (current) {
      path.push(current);
    }
  };

  visit(nodeId);

  return {
    path,
    selectedEdges,
  };
}

export function collectPipelineFromGraph(
  graph: CanvasGraphSnapshot,
  options: {
    nodeId: string;
    isPipelineNode: (node: CanvasGraphNodeLike) => boolean;
  },
): PipelineStep[] {
  const traversal = walkUpstreamFromGraph(graph, options.nodeId);

  const steps: PipelineStep[] = [];
  for (const node of traversal.path) {
    if (readNodeBypassed(node.data)) {
      continue;
    }

    if (!options.isPipelineNode(node)) {
      continue;
    }

    steps.push({
      nodeId: node.id,
      type: node.type,
      params: node.data,
    });
  }

  return steps;
}

export function getSourceImageFromGraph<TSourceImage>(
  graph: CanvasGraphSnapshot,
  options: {
    nodeId: string;
    isSourceNode: (node: CanvasGraphNodeLike) => boolean;
    getSourceImageFromNode: (node: CanvasGraphNodeLike) => TSourceImage | null | undefined;
  },
): TSourceImage | null {
  const traversal = walkUpstreamFromGraph(graph, options.nodeId);

  for (let index = traversal.path.length - 1; index >= 0; index -= 1) {
    const node = traversal.path[index];
    if (readNodeBypassed(node.data)) {
      continue;
    }

    if (!options.isSourceNode(node)) {
      continue;
    }

    const sourceImage = options.getSourceImageFromNode(node);
    if (sourceImage != null) {
      return sourceImage;
    }
  }

  return null;
}

export function getSourceImageFromGraphWithContext<TSourceImage>(
  graph: CanvasGraphSnapshot,
  options: {
    nodeId: string;
    isSourceNode: (node: CanvasGraphNodeLike) => boolean;
    getSourceImageFromNode: (
      node: CanvasGraphNodeLike,
      graph: CanvasGraphSnapshot,
    ) => TSourceImage | null | undefined;
  },
): TSourceImage | null {
  const traversal = walkUpstreamFromGraph(graph, options.nodeId);

  for (let index = traversal.path.length - 1; index >= 0; index -= 1) {
    const node = traversal.path[index];
    if (readNodeBypassed(node.data)) {
      continue;
    }

    if (!options.isSourceNode(node)) {
      continue;
    }

    const sourceImage = options.getSourceImageFromNode(node, graph);
    if (sourceImage != null) {
      return sourceImage;
    }
  }

  return null;
}

export function findSourceNodeFromGraph(
  graph: CanvasGraphSnapshot,
  options: {
    nodeId: string;
    isSourceNode: (node: CanvasGraphNodeLike) => boolean;
    getSourceImageFromNode: (node: CanvasGraphNodeLike) => unknown;
  },
): CanvasGraphNodeLike | null {
  const traversal = walkUpstreamFromGraph(graph, options.nodeId);

  for (let index = traversal.path.length - 1; index >= 0; index -= 1) {
    const node = traversal.path[index];
    if (readNodeBypassed(node.data)) {
      continue;
    }

    if (!options.isSourceNode(node)) {
      continue;
    }

    if (options.getSourceImageFromNode(node) != null) {
      return node;
    }
  }

  return null;
}

export function resolveRenderPreviewInputFromGraph(args: {
  nodeId: string;
  graph: CanvasGraphSnapshot;
  sourceQuality?: RenderPreviewSourceQuality;
}): RenderPreviewResolvedInput {
  const targetNode = args.graph.nodesById.get(args.nodeId);
  if (targetNode && readNodeBypassed(targetNode.data)) {
    return {
      sourceUrl: null,
      steps: [],
    };
  }

  const renderIncoming = getSortedIncomingEdge(
    args.graph.incomingEdgesByTarget.get(args.nodeId),
  );
  const renderInputNode = renderIncoming
    ? args.graph.nodesById.get(renderIncoming.source)
    : null;

  if (renderInputNode?.type === "render") {
    const renderPreviewInput = resolveRenderPreviewInputFromGraph({
      nodeId: renderInputNode.id,
      graph: args.graph,
      sourceQuality: args.sourceQuality,
    });
    const steps = collectPipelineFromGraph(args.graph, {
      nodeId: args.nodeId,
      isPipelineNode: (node) => RENDER_PREVIEW_PIPELINE_TYPES.has(node.type ?? ""),
    });
    if (renderPreviewInput.sourceUrl || renderPreviewInput.sourceComposition) {
      return {
        sourceUrl: renderPreviewInput.sourceUrl,
        sourceComposition: renderPreviewInput.sourceComposition,
        isAlphaBearing: renderPreviewInput.isAlphaBearing,
        steps,
      };
    }

    const directRenderUrl = resolveRenderOutputUrl(renderInputNode, {
      sourceQuality: args.sourceQuality,
    });
    return {
      sourceUrl: directRenderUrl,
      steps,
    };
  }

  if (renderInputNode?.type === "mixer") {
    const sourceComposition = resolveRenderMixerCompositionFromGraph({
      node: renderInputNode,
      graph: args.graph,
      sourceQuality: args.sourceQuality,
    });

    const steps = collectPipelineFromGraph(args.graph, {
      nodeId: args.nodeId,
      isPipelineNode: (node) => RENDER_PREVIEW_PIPELINE_TYPES.has(node.type ?? ""),
    });

    return {
      sourceUrl: null,
      sourceComposition: sourceComposition ?? undefined,
      steps,
    };
  }

  const sourceImage = getSourceImageFromGraphWithContext(args.graph, {
    nodeId: args.nodeId,
    isSourceNode: (node) => SOURCE_NODE_TYPES.has(node.type ?? ""),
    getSourceImageFromNode: (node, graph) =>
      resolvePreviewSourceImageFromGraph(node, graph, {
        sourceQuality: args.sourceQuality,
      }),
  });

  const steps = collectPipelineFromGraph(args.graph, {
    nodeId: args.nodeId,
    isPipelineNode: (node) => RENDER_PREVIEW_PIPELINE_TYPES.has(node.type ?? ""),
  });

  return {
    sourceUrl: sourceImage?.url ?? null,
    isAlphaBearing: sourceImage?.isAlphaBearing ?? false,
    steps,
  };
}

export function resolveImageTransformPreviewInputFromGraph(args: {
  nodeId: string;
  graph: CanvasGraphSnapshot;
  sourceQuality?: RenderPreviewSourceQuality;
}): RenderPreviewResolvedInput {
  const sourceImage = getSourceImageFromGraphWithContext(args.graph, {
    nodeId: args.nodeId,
    isSourceNode: (node) => SOURCE_NODE_TYPES.has(node.type ?? ""),
    getSourceImageFromNode: (node, graph) =>
      resolvePreviewSourceImageFromGraph(node, graph, {
        sourceQuality: args.sourceQuality,
      }),
  });

  const steps = collectPipelineFromGraph(args.graph, {
    nodeId: args.nodeId,
    isPipelineNode: (node) => RENDER_PREVIEW_PIPELINE_TYPES.has(node.type ?? ""),
  });

  return {
    sourceUrl: sourceImage?.url ?? null,
    isAlphaBearing: sourceImage?.isAlphaBearing ?? false,
    steps,
  };
}

export function resolveRenderPreviewInput(args: {
  nodeId: string;
  nodes: readonly RenderPreviewGraphNode[];
  edges: readonly RenderPreviewGraphEdge[];
  sourceQuality?: RenderPreviewSourceQuality;
}): RenderPreviewResolvedInput {
  return resolveRenderPreviewInputFromGraph({
    nodeId: args.nodeId,
    graph: buildGraphSnapshot(args.nodes, args.edges),
    sourceQuality: args.sourceQuality,
  });
}
