import { describe, expect, it } from "vitest";

import { computeMixerNodeSizeFromStage } from "@/lib/canvas-mixer-stage";

// Header (33px) plus the layer controls with a full layer list (372px).
const MIXER_HEADER_AND_CONTROLS_HEIGHT = 405;

describe("computeMixerNodeSizeFromStage", () => {
  it.each([
    { width: 1920, height: 1080 },
    { width: 3000, height: 600 },
    { width: 900, height: 1200 },
  ])("leaves room for the editor above the layer controls ($width x $height)", (stage) => {
    const node = computeMixerNodeSizeFromStage(stage);

    expect(node.height - MIXER_HEADER_AND_CONTROLS_HEIGHT).toBeGreaterThanOrEqual(260);
  });
});
