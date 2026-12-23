import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/convex/helpers", () => ({
  requireAuth: vi.fn(),
  optionalAuth: vi.fn(),
}));

import { listActivity } from "@/convex/credits";
import { optionalAuth } from "@/convex/helpers";

type MockCreditTransaction = {
  _id: string;
  _creationTime: number;
  userId: string;
  amount: number;
  type: "subscription" | "topup" | "usage" | "reservation" | "refund";
  status: "committed" | "reserved" | "released" | "failed";
  description: string;
  model?: string;
  videoMeta?: {
    model: string;
    durationSeconds: number;
    hasAudio: boolean;
  };
};

type ListActivityArgs = {
  page: number;
  pageSize?: number;
  dateRange: "all" | "7d" | "30d" | "month" | "custom";
  startDate?: string;
  endDate?: string;
  model?: string;
  sortBy: "date" | "amount" | "model";
  sortDirection: "asc" | "desc";
};

type RangeOp = { op: string; field: string; value: unknown };

function createListActivityCtx(
  transactions: MockCreditTransaction[],
  rangeOps: RangeOp[] = [],
) {
  return {
    db: {
      query: vi.fn((table: string) => {
        expect(table).toBe("creditTransactions");

        return {
          withIndex: vi.fn(
            (
              index: "by_user",
              apply: (q: { eq: (field: string, value: unknown) => unknown }) => unknown,
            ) => {
              expect(index).toBe("by_user");

              const clauses: Array<{ field: string; value: unknown }> = [];
              const queryBuilder = {
                eq(field: string, value: unknown) {
                  clauses.push({ field, value });
                  rangeOps.push({ op: "eq", field, value });
                  return this;
                },
                gte(field: string, value: unknown) {
                  rangeOps.push({ op: "gte", field, value });
                  return this;
                },
                lte(field: string, value: unknown) {
                  rangeOps.push({ op: "lte", field, value });
                  return this;
                },
              };

              apply(queryBuilder);
              const ownerId = clauses.find((clause) => clause.field === "userId")?.value;
              const lower = rangeOps.find((op) => op.op === "gte")?.value as number | undefined;
              const upper = rangeOps.find((op) => op.op === "lte")?.value as number | undefined;
              const filtered = transactions
                .filter((transaction) => transaction.userId === ownerId)
                .filter((transaction) => lower === undefined || transaction._creationTime >= lower)
                .filter((transaction) => upper === undefined || transaction._creationTime <= upper)
                .sort((left, right) => right._creationTime - left._creationTime);

              return {
                order: vi.fn((direction: "desc") => {
                  expect(direction).toBe("desc");
                  return {
                    collect: vi.fn(async () => filtered),
                  };
                }),
              };
            },
          ),
        };
      }),
    },
  };
}

async function runListActivity(
  ctx: unknown,
  args: ListActivityArgs,
) {
  return await (listActivity as unknown as {
    _handler: (ctx: unknown, args: ListActivityArgs) => Promise<unknown>;
  })._handler(ctx, args);
}

describe("credits.listActivity", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns an empty paginated response without auth", async () => {
    vi.mocked(optionalAuth).mockResolvedValue(null);

    const result = await runListActivity(createListActivityCtx([]), {
      page: 1,
      dateRange: "all",
      sortBy: "date",
      sortDirection: "desc",
    });

    expect(result).toMatchObject({
      items: [],
      page: 1,
      pageSize: 25,
      totalPages: 0,
      totalCount: 0,
      modelOptions: [],
      summary: {
        netCredits: 0,
        usageCredits: 0,
        entryCount: 0,
      },
    });
  });

  it("filters by custom date range and model, then sorts by absolute amount", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);

    const transactions: MockCreditTransaction[] = [
      {
        _id: "tx_old",
        _creationTime: Date.UTC(2026, 3, 1, 10),
        userId: "user_1",
        amount: -99,
        type: "usage",
        status: "committed",
        description: "Old usage",
        model: "gpt-5.4-mini",
      },
      {
        _id: "tx_a",
        _creationTime: Date.UTC(2026, 3, 9, 10),
        userId: "user_1",
        amount: -15,
        type: "usage",
        status: "committed",
        description: "Text usage",
        model: "gpt-5.4-mini",
      },
      {
        _id: "tx_b",
        _creationTime: Date.UTC(2026, 3, 10, 11),
        userId: "user_1",
        amount: -38,
        type: "usage",
        status: "committed",
        description: "Text usage",
        model: "gpt-5.4-mini",
      },
      {
        _id: "tx_c",
        _creationTime: Date.UTC(2026, 3, 10, 12),
        userId: "user_1",
        amount: -4,
        type: "usage",
        status: "committed",
        description: "Image usage",
        model: "gemini-2.5-flash",
      },
      {
        _id: "tx_other_user",
        _creationTime: Date.UTC(2026, 3, 10, 13),
        userId: "user_2",
        amount: -500,
        type: "usage",
        status: "committed",
        description: "Other user",
        model: "gpt-5.4-mini",
      },
    ];

    const result = await runListActivity(createListActivityCtx(transactions), {
      page: 1,
      pageSize: 10,
      dateRange: "custom",
      startDate: "2026-04-09",
      endDate: "2026-04-10",
      model: "gpt-5.4-mini",
      sortBy: "amount",
      sortDirection: "desc",
    });

    expect(result).toMatchObject({
      page: 1,
      pageSize: 10,
      totalPages: 1,
      totalCount: 2,
      modelOptions: ["gemini-2.5-flash", "gpt-5.4-mini"],
      summary: {
        netCredits: -53,
        usageCredits: 53,
        entryCount: 2,
      },
    });
    expect((result as { items: MockCreditTransaction[] }).items.map((item) => item._id)).toEqual([
      "tx_b",
      "tx_a",
    ]);
  });

  it("paginates sorted activity rows", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);

    const transactions: MockCreditTransaction[] = Array.from({ length: 12 }, (_, index) => ({
      _id: `tx_${index + 1}`,
      _creationTime: Date.UTC(2026, 3, 1, 10 + index),
      userId: "user_1",
      amount: -(index + 1),
      type: "usage",
      status: "committed",
      description: `Usage ${index + 1}`,
      model: "gpt-5.4-mini",
    }));

    const result = await runListActivity(createListActivityCtx(transactions), {
      page: 2,
      pageSize: 5,
      dateRange: "all",
      sortBy: "date",
      sortDirection: "desc",
    });

    expect(result).toMatchObject({
      page: 2,
      pageSize: 5,
      totalPages: 3,
      totalCount: 12,
    });
    expect((result as { items: MockCreditTransaction[] }).items.map((item) => item._id)).toEqual([
      "tx_7",
      "tx_6",
      "tx_5",
      "tx_4",
      "tx_3",
    ]);
  });

  it("bounds the query by the requested date range", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);
    const rangeOps: RangeOp[] = [];
    const startMs = Date.UTC(2026, 3, 9);
    const endMs = Date.UTC(2026, 3, 10, 23, 59, 59, 999);
    const transactions: MockCreditTransaction[] = [
      { _id: "before", _creationTime: startMs - 1 },
      { _id: "at_start", _creationTime: startMs },
      { _id: "at_end", _creationTime: endMs },
      { _id: "after", _creationTime: endMs + 1 },
    ].map((base) => ({
      ...base,
      userId: "user_1",
      amount: -1,
      type: "usage" as const,
      status: "committed" as const,
      description: "Usage",
    }));

    const result = await runListActivity(createListActivityCtx(transactions, rangeOps), {
      page: 1,
      dateRange: "custom",
      startDate: "2026-04-09",
      endDate: "2026-04-10",
      sortBy: "date",
      sortDirection: "desc",
    });

    expect(rangeOps).toEqual([
      { op: "eq", field: "userId", value: "user_1" },
      { op: "gte", field: "_creationTime", value: startMs },
      { op: "lte", field: "_creationTime", value: endMs },
    ]);
    expect((result as { items: MockCreditTransaction[] }).items.map((item) => item._id)).toEqual([
      "at_end",
      "at_start",
    ]);
  });

  it("applies only the lower bound for open-ended ranges", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);
    const rangeOps: RangeOp[] = [];

    await runListActivity(createListActivityCtx([], rangeOps), {
      page: 1,
      dateRange: "7d",
      sortBy: "date",
      sortDirection: "desc",
    });

    expect(rangeOps.map((op) => op.op)).toEqual(["eq", "gte"]);
    expect(rangeOps[1].field).toBe("_creationTime");
  });

  it("applies no time bound for dateRange all", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);
    const rangeOps: RangeOp[] = [];

    await runListActivity(createListActivityCtx([], rangeOps), {
      page: 1,
      dateRange: "all",
      sortBy: "date",
      sortDirection: "desc",
    });

    expect(rangeOps).toEqual([{ op: "eq", field: "userId", value: "user_1" }]);
  });

  it("does not send an inverted time range to the index", async () => {
    vi.mocked(optionalAuth).mockResolvedValue({ userId: "user_1" } as never);
    const rangeOps: RangeOp[] = [];
    const transactions: MockCreditTransaction[] = [
      {
        _id: "tx_1",
        _creationTime: Date.UTC(2026, 3, 9, 10),
        userId: "user_1",
        amount: -1,
        type: "usage",
        status: "committed",
        description: "Usage",
      },
    ];

    const result = await runListActivity(createListActivityCtx(transactions, rangeOps), {
      page: 1,
      dateRange: "custom",
      startDate: "2026-04-10",
      endDate: "2026-04-09",
      sortBy: "date",
      sortDirection: "desc",
    });

    expect(rangeOps).toEqual([{ op: "eq", field: "userId", value: "user_1" }]);
    expect(result).toMatchObject({ totalCount: 0, items: [] });
  });
});
