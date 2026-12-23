"use client";

/**
 * Onboarding note:
 * Reusable client hook for use dashboard media preview urls. Keep side effects explicit and expose a stable typed return shape for consuming components.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";

import { api } from "@/convex/_generated/api";
import type { DashboardSnapshot } from "@/hooks/use-dashboard-snapshot";
import { collectMediaStorageIdsForResolution } from "@/components/media/media-preview-utils";

export type DashboardMediaPreviewUrls = {
  urlMap: Record<string, string | undefined>;
  isResolving: boolean;
  error: string | null;
};

export function useDashboardMediaPreviewUrls(
  snapshot: DashboardSnapshot | undefined,
  errorFallback: string,
): DashboardMediaPreviewUrls {
  const resolveMediaPreviewUrls = useMutation(api.storage.batchGetUrlsForUserMedia);
  const mediaPreview = snapshot?.mediaPreview;
  const mediaPreviewStorageIds = useMemo(() => {
    return collectMediaStorageIdsForResolution(mediaPreview ?? []);
  }, [mediaPreview]);
  // Re-resolve only when the set of ids changes, not on every snapshot update.
  const storageIdsKey = useMemo(
    () => [...mediaPreviewStorageIds].sort().join("\n"),
    [mediaPreviewStorageIds],
  );
  const storageIdsRef = useRef(mediaPreviewStorageIds);
  useEffect(() => {
    storageIdsRef.current = mediaPreviewStorageIds;
  }, [mediaPreviewStorageIds]);
  const [urlMap, setUrlMap] = useState<Record<string, string | undefined>>({});
  const [isResolving, setIsResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    async function run() {
      // An undefined snapshot yields no ids, so it takes the empty branch.
      const storageIds = storageIdsRef.current;

      if (storageIds.length === 0) {
        setUrlMap({});
        setError(null);
        setIsResolving(false);
        return;
      }

      setIsResolving(true);
      setError(null);

      try {
        const resolved = await resolveMediaPreviewUrls({ storageIds });
        if (isCancelled) {
          return;
        }
        setUrlMap(resolved);
      } catch (caughtError) {
        if (isCancelled) {
          return;
        }
        setUrlMap({});
        setError(caughtError instanceof Error ? caughtError.message : errorFallback);
      } finally {
        if (!isCancelled) {
          setIsResolving(false);
        }
      }
    }

    void run();

    return () => {
      isCancelled = true;
    };
  }, [errorFallback, storageIdsKey, resolveMediaPreviewUrls]);

  return { urlMap, isResolving, error };
}
