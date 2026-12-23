/**
 * Onboarding note:
 * Supports the Canvas editor workflow for node types. Preserve the boundary between React Flow interaction state, Convex persistence, and local optimistic state.
 */

import { memo, type ComponentType } from "react";

import ImageNode from "./nodes/image-node";
import TextNode from "./nodes/text-node";
import PromptNode from "./nodes/prompt-node";
import VideoPromptNode from "./nodes/video-prompt-node";
import AiImageNode from "./nodes/ai-image-node";
import AiTextNode from "./nodes/ai-text-node";
import AiTextOutputNode from "./nodes/ai-text-output-node";
import AiVideoNode from "./nodes/ai-video-node";
import BgRemoveOutputNode from "./nodes/bg-remove-output-node";
import GroupNode from "./nodes/group-node";
import FrameNode from "./nodes/frame-node";
import NoteNode from "./nodes/note-node";
import CompareNode from "./nodes/compare-node";
import AssetNode from "./nodes/asset-node";
import AssetVideoNode from "./nodes/asset-video-node";
import VideoNode from "./nodes/video-node";
import CurvesNode from "./nodes/curves-node";
import ColorAdjustNode from "./nodes/color-adjust-node";
import LightAdjustNode from "./nodes/light-adjust-node";
import DetailAdjustNode from "./nodes/detail-adjust-node";
import MaskNode from "./nodes/mask-node";
import RenderNode from "./nodes/render-node";
import CropNode from "./nodes/crop-node";
import BgRemoveNode from "./nodes/bg-remove-node";
import UpscaleNode from "./nodes/upscale-node";
import StyleTransferNode from "./nodes/style-transfer-node";
import FaceRestoreNode from "./nodes/face-restore-node";
import ChangeCameraNode from "./nodes/change-camera-node";
import AgentNode from "./nodes/agent-node";
import AgentOutputNode from "./nodes/agent-output-node";
import InstagramPostMockupNode from "./nodes/instagram-post-mockup-node";
import MixerNode from "./nodes/mixer-node";
import CommentNode from "./nodes/comment-node";

/**
 * Wraps a node component in `React.memo`, so a node body only re-renders when
 * its React Flow props change (not whenever the wrapper re-renders).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function memoNode<C extends ComponentType<any>>(component: C) {
  return memo(component);
}

/**
 * Node-Type-Map für React Flow.
 *
 * WICHTIG: Diese Map MUSS außerhalb jeder React-Komponente definiert sein.
 * Sonst erstellt React bei jedem Render ein neues Objekt und React Flow
 * re-rendert alle Nodes.
 */
export const nodeTypes = {
  image: memoNode(ImageNode),
  text: memoNode(TextNode),
  prompt: memoNode(PromptNode),
  "video-prompt": memoNode(VideoPromptNode),
  "ai-image": memoNode(AiImageNode),
  "ai-text": memoNode(AiTextNode),
  "ai-text-output": memoNode(AiTextOutputNode),
  "ai-video": memoNode(AiVideoNode),
  "bg-remove-output": memoNode(BgRemoveOutputNode),
  group: memoNode(GroupNode),
  frame: memoNode(FrameNode),
  note: memoNode(NoteNode),
  compare: memoNode(CompareNode),
  asset: memoNode(AssetNode),
  "asset-video": memoNode(AssetVideoNode),
  video: memoNode(VideoNode),
  curves: memoNode(CurvesNode),
  "color-adjust": memoNode(ColorAdjustNode),
  "light-adjust": memoNode(LightAdjustNode),
  "detail-adjust": memoNode(DetailAdjustNode),
  mask: memoNode(MaskNode),
  crop: memoNode(CropNode),
  "bg-remove": memoNode(BgRemoveNode),
  upscale: memoNode(UpscaleNode),
  "style-transfer": memoNode(StyleTransferNode),
  "face-restore": memoNode(FaceRestoreNode),
  "change-camera": memoNode(ChangeCameraNode),
  render: memoNode(RenderNode),
  agent: memoNode(AgentNode),
  mixer: memoNode(MixerNode),
  "agent-output": memoNode(AgentOutputNode),
  "instagram-post-mockup": memoNode(InstagramPostMockupNode),
  comment: memoNode(CommentNode),
} as const;
