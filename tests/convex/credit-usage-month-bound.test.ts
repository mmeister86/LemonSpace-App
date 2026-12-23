import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/convex/helpers", () => ({
  requireAuth: vi.fn(),
  optionalAuth: vi.fn(),
}));

import { getUsageStats } from "@/convex/credits";
import { getSnapshot } from "@/convex/dashboard";
import { optionalAuth } from "@/convex/helpers";

type RangeOp = { op: string; field: string; value: unknown };

type Tx = {
  _creationTime: number;
  amount: number;
  status: "committed" | "reserved" | "released" | "failed";
};

function createCtx(usage: Tx[], rangeOps: RangeOp[]) {
  return {
    db: {
      query: vi.fn((table: string) => {
        if (table !== "creditTransactions") {
          return {
            withIndex: () => ({
              unique: async () => null,
              order: () => ({ first: async () => null, collect: async () => [], take: async () => [] }),
            }),
          };
        }

        return {
          withIndex: vi.fn(
            (
              index: string,
              apply: (q: Record<string, (...args: unknown[]) => unknown>) => unknown,
            ) => {
              const ops: RangeOp[] = [];
              const q = {
                eq(field: string, value: unknown) {
                  ops.push({ op: "eq", field, value });
                  return q;
                },
                gte(field: string, value: unknown) {
                  ops.push({ op: "gte", field, value });
                  return q;
                },
              };
              apply(q as never);
              const lower = ops.find((op) => op.op === "gte")?.value as number | undefined;
              const rows = usage
                .filter((tx) => lower === undefined || tx._creationTime >= lower)
                .sort((a, b) => b._creationTime - a._creationTime);

              if (index === "by_user_type") {
                rangeOps.push(...ops);
              }

              return {
                order: () => ({ collect: async () => rows, take: async () => [] }),
              };
            },
          ),
        };
      }),
    },
  };
}

const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();

const fixtures: Tx[] = [
  { _creationTime: monthStart - 1, amount: -100, status: "committed" },
  { _creationTime: monthStart, amount: -10, status: "committed" },
  { _creationTime: monthStart + 5, amount: -20, status: "failed" },
  { _creationTime: monthStart + 10, amount: -30, status: "committed" },
];

const expectedOps: RangeOp[] = [
  { op: "eq", field: "userId", value: "user_1" },
  { op: "eq", field: "type", value: "usage" },
  { op: "gte", field: "_creationTime", value: monthStart },
];

function run(fn: unknown, ctx: unknown) {
  return (fn as { _handler: (ctx: unknown, args: object) => Promise<{ monthlyUsage: number; totalGenerations: number; usageStats: unknown }> })._handler(ctx, {});
}

describe("usage queries bound reads to the current month", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("getUsageStats bounds the usage query to the current month", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);
    const rangeOps: RangeOp[] = [];

    const result = await run(getUsageStats, createCtx(fixtures, rangeOps));

    expect(rangeOps).toEqual(expectedOps);
    expect(result).toEqual({ monthlyUsage: 40, totalGenerations: 2 });
  });

  it("getSnapshot bounds the usage query to the current month", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);
    const rangeOps: RangeOp[] = [];

    const result = await run(getSnapshot, createCtx(fixtures, rangeOps));

    expect(rangeOps).toEqual(expectedOps);
    expect(result.usageStats).toMatchObject({ monthlyUsage: 40, totalGenerations: 2 });
  });
});
