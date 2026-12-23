import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  getToken: vi.fn(),
  getAuthUser: vi.fn(),
  isAuthenticated: vi.fn(),
}));

const navMocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("@/lib/auth-server", () => authMocks);
vi.mock("next/navigation", () => navMocks);
vi.mock("@sentry/nextjs", () => ({ setUser: vi.fn() }));
vi.mock("@/components/providers", () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", null, children),
}));
vi.mock("@/components/init-user", () => ({
  InitUser: () => React.createElement("span"),
}));

describe("dashboard layout auth redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.getToken.mockResolvedValue("token-1");
    authMocks.getAuthUser.mockResolvedValue(null);
  });

  it("redirects unauthenticated visitors before rendering children", async () => {
    authMocks.isAuthenticated.mockResolvedValue(false);
    const { default: DashboardLayout } = await import("@/app/dashboard/layout");

    await expect(
      DashboardLayout({ children: React.createElement("main") }),
    ).rejects.toThrow("NEXT_REDIRECT:/auth/sign-in");
    expect(authMocks.getToken).not.toHaveBeenCalled();
    expect(authMocks.getAuthUser).not.toHaveBeenCalled();
  });

  it("renders children for authenticated visitors", async () => {
    authMocks.isAuthenticated.mockResolvedValue(true);
    const { default: DashboardLayout } = await import("@/app/dashboard/layout");

    await expect(
      DashboardLayout({ children: React.createElement("main") }),
    ).resolves.toMatchObject({ props: { initialToken: "token-1" } });
    expect(navMocks.redirect).not.toHaveBeenCalled();
  });
});
