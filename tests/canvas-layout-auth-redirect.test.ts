import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  isAuthenticated: vi.fn(),
}));

const navMocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("@/lib/auth-server", () => authMocks);
vi.mock("next/navigation", () => navMocks);

describe("canvas layout auth redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated visitors before rendering children", async () => {
    authMocks.isAuthenticated.mockResolvedValue(false);
    const { default: CanvasLayout } = await import("@/app/(app)/canvas/[canvasId]/layout");

    await expect(
      CanvasLayout({ children: React.createElement("main") }),
    ).rejects.toThrow("NEXT_REDIRECT:/auth/sign-in");
  });

  it("renders children for authenticated visitors", async () => {
    authMocks.isAuthenticated.mockResolvedValue(true);
    const { default: CanvasLayout } = await import("@/app/(app)/canvas/[canvasId]/layout");
    const children = React.createElement("main");

    await expect(CanvasLayout({ children })).resolves.toBe(children);
    expect(navMocks.redirect).not.toHaveBeenCalled();
  });
});
