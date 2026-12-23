// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ConnectionBanner from "@/components/canvas/connection-banner";

const mocks = vi.hoisted(() => ({
  connectionState: {
    isWebSocketConnected: true,
    hasEverConnected: true,
    connectionRetries: 0,
    connectionCount: 1,
  },
  toastError: vi.fn(() => "error-toast"),
  toastWarning: vi.fn(() => "warning-toast"),
  toastSuccess: vi.fn(),
  toastDismiss: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useConvexConnectionState: () => mocks.connectionState,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/toast", () => ({
  toast: {
    error: mocks.toastError,
    warning: mocks.toastWarning,
    success: mocks.toastSuccess,
    dismiss: mocks.toastDismiss,
  },
  toastDuration: { successShort: 1000 },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ConnectionBanner", () => {
  let container: HTMLDivElement;
  let root: Root;

  async function render() {
    await act(async () => {
      root.render(React.createElement(ConnectionBanner));
    });
  }

  async function disconnect() {
    mocks.connectionState = { ...mocks.connectionState, isWebSocketConnected: false };
    await render();
  }

  beforeEach(async () => {
    mocks.connectionState = {
      isWebSocketConnected: true,
      hasEverConnected: true,
      connectionRetries: 0,
      connectionCount: 1,
    };
    mocks.toastError.mockClear();
    mocks.toastWarning.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await render();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("shows the connection-lost error when the connection drops", async () => {
    await disconnect();

    expect(mocks.toastError).toHaveBeenCalledWith(
      "system.connectionLostTitle",
      "system.connectionLostDesc",
      expect.anything(),
    );
    expect(mocks.toastWarning).not.toHaveBeenCalled();
  });

  it("shows a reloading warning instead when the page is being unloaded", async () => {
    window.dispatchEvent(new Event("beforeunload"));
    await disconnect();

    expect(mocks.toastWarning).toHaveBeenCalledWith(
      "system.reloadingTitle",
      undefined,
      expect.anything(),
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
  });
});
