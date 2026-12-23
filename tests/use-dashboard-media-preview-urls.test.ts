/* @vitest-environment jsdom */

import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const resolveMock = vi.hoisted(() => vi.fn());

vi.mock("convex/react", () => ({
  useMutation: () => resolveMock,
}));

vi.mock("@/convex/_generated/api", () => ({
  api: {
    storage: { batchGetUrlsForUserMedia: "storage.batchGetUrlsForUserMedia" },
  },
}));

import {
  useDashboardMediaPreviewUrls,
  type DashboardMediaPreviewUrls,
} from "@/hooks/use-dashboard-media-preview-urls";
import type { DashboardSnapshot } from "@/hooks/use-dashboard-snapshot";

const latest: { current: DashboardMediaPreviewUrls | null } = { current: null };

function makeSnapshot(ids: string[], available = 100): DashboardSnapshot {
  return {
    balance: { available },
    subscription: null,
    usageStats: null,
    recentTransactions: [],
    canvases: [],
    mediaPreview: ids.map((storageId) => ({
      kind: "image",
      storageId,
      filename: `${storageId}.jpg`,
      createdAt: 1,
    })),
  } as unknown as DashboardSnapshot;
}

function Harness({ snapshot }: { snapshot: DashboardSnapshot | undefined }) {
  const value = useDashboardMediaPreviewUrls(snapshot, "fallback");
  useEffect(() => {
    latest.current = value;
  }, [value]);
  return null;
}

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useDashboardMediaPreviewUrls", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  async function render(snapshot: DashboardSnapshot | undefined) {
    await act(async () => {
      root?.render(React.createElement(Harness, { snapshot }));
    });
  }

  function mount() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    latest.current = null;
    resolveMock.mockReset();
  });

  it("does not resolve again when the snapshot object changes but the storage ids are the same", async () => {
    resolveMock.mockResolvedValue({ a: "url_a", b: "url_b" });
    mount();

    await render(makeSnapshot(["a", "b"], 100));
    await render(makeSnapshot(["a", "b"], 50));

    expect(resolveMock).toHaveBeenCalledTimes(1);
    expect(latest.current?.urlMap).toEqual({ a: "url_a", b: "url_b" });
  });

  it("resolves again when the storage id set changes", async () => {
    resolveMock.mockResolvedValue({});
    mount();

    await render(makeSnapshot(["a"]));
    await render(makeSnapshot(["a", "c"]));

    expect(resolveMock).toHaveBeenCalledTimes(2);
    expect(resolveMock).toHaveBeenLastCalledWith({ storageIds: ["a", "c"] });
  });

  it("keeps the previous url map while a new resolution is in flight", async () => {
    resolveMock.mockResolvedValueOnce({ a: "url_a" });
    mount();
    await render(makeSnapshot(["a"]));
    expect(latest.current?.urlMap).toEqual({ a: "url_a" });

    let finish: (value: Record<string, string>) => void = () => {};
    resolveMock.mockReturnValueOnce(
      new Promise<Record<string, string>>((resolve) => {
        finish = resolve;
      }),
    );
    await render(makeSnapshot(["a", "b"]));

    expect(latest.current?.isResolving).toBe(true);
    expect(latest.current?.urlMap).toEqual({ a: "url_a" });

    await act(async () => {
      finish({ a: "url_a", b: "url_b" });
    });
    expect(latest.current?.urlMap).toEqual({ a: "url_a", b: "url_b" });
    expect(latest.current?.isResolving).toBe(false);
  });

  it("retries a failed resolution on the next input change with identical ids", async () => {
    resolveMock.mockRejectedValueOnce(new Error("boom"));
    resolveMock.mockResolvedValueOnce({ a: "url_a" });
    mount();

    await render(makeSnapshot(["a"], 100));
    expect(resolveMock).toHaveBeenCalledTimes(1);
    expect(latest.current?.error).toBe("boom");

    await render(makeSnapshot(["a"], 50));
    expect(resolveMock).toHaveBeenCalledTimes(2);
    expect(latest.current?.error).toBeNull();
    expect(latest.current?.urlMap).toEqual({ a: "url_a" });

    await render(makeSnapshot(["a"], 10));
    expect(resolveMock).toHaveBeenCalledTimes(2);
  });

  it("resolves the earlier id set again after a failed resolution of another one", async () => {
    resolveMock.mockResolvedValueOnce({ a: "url_a" });
    resolveMock.mockRejectedValueOnce(new Error("boom"));
    resolveMock.mockResolvedValueOnce({ a: "url_a" });
    mount();

    await render(makeSnapshot(["a"]));
    await render(makeSnapshot(["a", "b"]));
    expect(latest.current?.error).toBe("boom");
    expect(latest.current?.urlMap).toEqual({});

    await render(makeSnapshot(["a"]));
    expect(resolveMock).toHaveBeenCalledTimes(3);
    expect(latest.current?.error).toBeNull();
    expect(latest.current?.urlMap).toEqual({ a: "url_a" });
  });

  it("stops resolving when the id set changes back while another request is in flight", async () => {
    resolveMock.mockResolvedValueOnce({ a: "url_a" });
    mount();
    await render(makeSnapshot(["a"]));

    let finish: (value: Record<string, string>) => void = () => {};
    resolveMock.mockReturnValueOnce(
      new Promise<Record<string, string>>((resolve) => {
        finish = resolve;
      }),
    );
    await render(makeSnapshot(["a", "b"]));
    expect(latest.current?.isResolving).toBe(true);

    resolveMock.mockResolvedValueOnce({ a: "url_a" });
    await render(makeSnapshot(["a"]));
    await act(async () => {
      finish({ a: "url_a", b: "url_b" });
    });

    expect(latest.current?.isResolving).toBe(false);
    expect(latest.current?.urlMap).toEqual({ a: "url_a" });
  });
});
