"use client";

/**
 * Onboarding note:
 * Supports the Canvas editor workflow for canvas sync context. Preserve the boundary between React Flow interaction state, Convex persistence, and local optimistic state.
 */

import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import type { Id } from "@/convex/_generated/dataModel";

export type CanvasSyncStatus = {
  pendingCount: number;
  isSyncing: boolean;
  isOffline: boolean;
};

export type CanvasSyncActions = {
  queueNodeDataUpdate: (args: { nodeId: Id<"nodes">; data: unknown }) => Promise<void>;
  queueNodeResize: (args: {
    nodeId: Id<"nodes">;
    width: number;
    height: number;
    skipHistory?: boolean;
  }) => Promise<void>;
  ungroupNodes?: (args: {
    groupNodeIds: Id<"nodes">[];
    childPositions: Array<{
      nodeId: Id<"nodes">;
      parentId?: Id<"nodes">;
      positionX: number;
      positionY: number;
    }>;
  }) => Promise<unknown>;
  notifyOfflineUnsupported?: (label: string) => void;
};

const CanvasSyncActionsContext = createContext<CanvasSyncActions | null>(null);
const CanvasSyncStatusContext = createContext<CanvasSyncStatus | null>(null);

export function CanvasSyncProvider({
  actions,
  status,
  children,
}: {
  actions: CanvasSyncActions;
  status: CanvasSyncStatus;
  children: ReactNode;
}) {
  return (
    <CanvasSyncActionsContext.Provider value={actions}>
      <CanvasSyncStatusContext.Provider value={status}>
        {children}
      </CanvasSyncStatusContext.Provider>
    </CanvasSyncActionsContext.Provider>
  );
}

export function useCanvasSync(): CanvasSyncActions {
  const context = useContext(CanvasSyncActionsContext);
  if (!context) {
    throw new Error("useCanvasSync must be used within CanvasSyncProvider");
  }
  return context;
}

export function useCanvasSyncStatus(): CanvasSyncStatus {
  const context = useContext(CanvasSyncStatusContext);
  if (!context) {
    throw new Error("useCanvasSyncStatus must be used within CanvasSyncProvider");
  }
  return context;
}
