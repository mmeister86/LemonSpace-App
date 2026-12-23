"use client";

/**
 * Onboarding note:
 * Supports the Canvas editor workflow for connection banner. Preserve the boundary between React Flow interaction state, Convex persistence, and local optimistic state.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useConvexConnectionState } from "convex/react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { toast, toastDuration } from "@/lib/toast";

type BannerState = "hidden" | "reconnecting" | "disconnected" | "reconnected";

const RECONNECTED_HIDE_DELAY_MS = 1800;
const UNLOAD_CANCELLED_AFTER_MS = 10_000;

export default function ConnectionBanner() {
  const t = useTranslations('toasts');
  const connectionState = useConvexConnectionState();
  const previousConnectedRef = useRef(connectionState.isWebSocketConnected);
  const disconnectToastIdRef = useRef<string | number | undefined>(undefined);
  const [showReconnected, setShowReconnected] = useState(false);
  const [isBrowserOnline, setIsBrowserOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  // A reload or navigation closes the WebSocket before the page is gone. That
  // is not a lost connection, so it must not raise the connection-lost alert.
  const [isPageUnloading, setIsPageUnloading] = useState(false);
  const reloadingToastShownRef = useRef(false);

  useEffect(() => {
    let resetTimeoutId: number | undefined;
    const handleUnloadStart = () => {
      setIsPageUnloading(true);
      // If the page is still here after a while, the navigation was cancelled.
      window.clearTimeout(resetTimeoutId);
      resetTimeoutId = window.setTimeout(
        () => setIsPageUnloading(false),
        UNLOAD_CANCELLED_AFTER_MS,
      );
    };
    // Fires when the page is shown again, e.g. restored from the back/forward cache.
    const handlePageShow = () => {
      window.clearTimeout(resetTimeoutId);
      setIsPageUnloading(false);
    };

    window.addEventListener("beforeunload", handleUnloadStart);
    window.addEventListener("pagehide", handleUnloadStart);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.clearTimeout(resetTimeoutId);
      window.removeEventListener("beforeunload", handleUnloadStart);
      window.removeEventListener("pagehide", handleUnloadStart);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsBrowserOnline(true);
    const handleOffline = () => setIsBrowserOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    const wasConnected = previousConnectedRef.current;
    const isConnected = connectionState.isWebSocketConnected;
    const didReconnect =
      !wasConnected && isConnected && connectionState.connectionCount > 1;

    if (didReconnect) {
      queueMicrotask(() => {
        setShowReconnected(true);
      });
    }

    if (!isConnected) {
      queueMicrotask(() => {
        setShowReconnected(false);
      });
    }

    previousConnectedRef.current = isConnected;
  }, [connectionState.connectionCount, connectionState.isWebSocketConnected]);

  useEffect(() => {
    if (!showReconnected) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setShowReconnected(false);
    }, RECONNECTED_HIDE_DELAY_MS);

    return () => window.clearTimeout(timeoutId);
  }, [showReconnected]);

  useEffect(() => {
    const connected = connectionState.isWebSocketConnected;
    const shouldAlertDisconnect =
      !connected &&
      (!isBrowserOnline ||
        connectionState.hasEverConnected ||
        connectionState.connectionRetries > 0);

    if (shouldAlertDisconnect && isPageUnloading) {
      if (!reloadingToastShownRef.current) {
        reloadingToastShownRef.current = true;
        toast.warning(t('system.reloadingTitle'), undefined, {
          duration: Number.POSITIVE_INFINITY,
        });
      }
      return;
    }

    reloadingToastShownRef.current = false;

    if (shouldAlertDisconnect) {
      if (disconnectToastIdRef.current === undefined) {
        disconnectToastIdRef.current = toast.error(
          t('system.connectionLostTitle'),
          t('system.connectionLostDesc'),
          { duration: Number.POSITIVE_INFINITY },
        );
      }
      return;
    }

    if (connected && disconnectToastIdRef.current !== undefined) {
      toast.dismiss(disconnectToastIdRef.current);
      disconnectToastIdRef.current = undefined;
      toast.success(t('system.reconnected'), undefined, {
        duration: toastDuration.successShort,
      });
    }
  }, [
    t,
    connectionState.connectionRetries,
    connectionState.hasEverConnected,
    connectionState.isWebSocketConnected,
    isBrowserOnline,
    isPageUnloading,
  ]);

  const bannerState = useMemo<BannerState>(() => {
    if (isPageUnloading && !connectionState.isWebSocketConnected) {
      return "hidden";
    }

    if (connectionState.isWebSocketConnected) {
      return showReconnected ? "reconnected" : "hidden";
    }

    // Streng `=== false`, damit kein undefined/SSR-Artefakt wie „offline“ wird.
    if (isBrowserOnline === false) {
      return "disconnected";
    }

    if (connectionState.hasEverConnected || connectionState.connectionRetries > 0) {
      return "reconnecting";
    }

    return "hidden";
  }, [
    connectionState.connectionRetries,
    connectionState.hasEverConnected,
    connectionState.isWebSocketConnected,
    isBrowserOnline,
    isPageUnloading,
    showReconnected,
  ]);

  // WebSocket/Convex-Verbindung gibt es im Browser; SSR soll keinen Banner rendern,
  // sonst weicht die Geschwister-Reihenfolge vom ersten Client-Render ab (Hydration).
  if (typeof window === "undefined") {
    return null;
  }

  if (bannerState === "hidden") {
    return null;
  }

  const contentByState: Record<Exclude<BannerState, "hidden">, { dotClass: string; text: string }> = {
    reconnecting: {
      dotClass: "bg-amber-500",
      text: "Verbindung wird wiederhergestellt…",
    },
    disconnected: {
      dotClass: "bg-destructive",
      text: "Keine Verbindung. Wir verbinden uns automatisch erneut.",
    },
    reconnected: {
      dotClass: "bg-emerald-500",
      text: "Verbindung wiederhergestellt",
    },
  };

  const content = contentByState[bannerState];

  return (
    <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2">
      <div className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-card/90 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-sm">
        <span className={cn("h-1.5 w-1.5 rounded-full", content.dotClass)} aria-hidden="true" />
        <span>{content.text}</span>
      </div>
    </div>
  );
}
