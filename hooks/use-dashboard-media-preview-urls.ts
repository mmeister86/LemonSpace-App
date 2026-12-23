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

  // Key of the last successful resolution, the in-flight one and the latest
  // requested one. A failed resolution is never recorded as resolved, so the
  // next change of the inputs (e.g. a new snapshot with identical ids) retries.
  const resolvedKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const currentKeyRef = useRef(storageIdsKey);

  useEffect(() => {
    currentKeyRef.current = storageIdsKey;
    if (resolvedKeyRef.current === storageIdsKey || inFlightKeyRef.current === storageIdsKey) {
      return;
    }

    async function run() {
      const key = storageIdsKey;
      const isStale = () => currentKeyRef.current !== key;
      // An undefined snapshot yields no ids, so it takes the empty branch.
      const storageIds = storageIdsRef.current;

      if (storageIds.length === 0) {
        resolvedKeyRef.current = key;
        setUrlMap({});
        setError(null);
        setIsResolving(false);
        return;
      }

      // From here on the url map no longer belongs to the previously resolved
      // key, so returning to that key must resolve again.
      resolvedKeyRef.current = null;
      inFlightKeyRef.current = key;
      setIsResolving(true);
      setError(null);

      try {
        const resolved = await resolveMediaPreviewUrls({ storageIds });
        if (isStale()) {
          return;
        }
        resolvedKeyRef.current = key;
        setUrlMap(resolved);
      } catch (caughtError) {
        if (isStale()) {
          return;
        }
        setUrlMap({});
        setError(caughtError instanceof Error ? caughtError.message : errorFallback);
      } finally {
        if (inFlightKeyRef.current === key) {
          inFlightKeyRef.current = null;
        }
        if (!isStale()) {
          setIsResolving(false);
        }
      }
    }

    void run();
  }, [errorFallback, storageIdsKey, mediaPreview, resolveMediaPreviewUrls]);

  return { urlMap, isResolving, error };
}
