import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/convex/helpers", () => ({
  requireAuth: vi.fn(),
  optionalAuth: vi.fn(),
}));

import type { Id } from "@/convex/_generated/dataModel";
import { requireAuth } from "@/convex/helpers";
import { batchGetUrlsForUserMedia } from "@/convex/storage";

type Row = {
  ownerId: string;
  storageId?: string;
  previewStorageId?: string;
};

const sid = (value: string) => value as Id<"_storage">;

function createCtx(rows: Row[]) {
  const indexesUsed: string[] = [];
  const lookups: Array<{ index: string; id: unknown }> = [];
  const collect = vi.fn();

  const ctx = {
    db: {
      query: (table: string) => {
        expect(table).toBe("mediaItems");
        return {
          withIndex: (
            index: string,
            apply: (q: { eq: (field: string, value: unknown) => unknown }) => unknown,
          ) => {
            indexesUsed.push(index);
            const clauses: Array<{ field: string; value: unknown }> = [];
            const q = {
              eq(field: string, value: unknown) {
                clauses.push({ field, value });
                return q;
              },
            };
            apply(q);
            const match = (row: Row) =>
              clauses.every(
                (clause) => (row as Record<string, unknown>)[clause.field] === clause.value,
              );
            const idClause = clauses.find((clause) => clause.field !== "ownerId");
            lookups.push({ index, id: idClause?.value });
            return {
              first: async () => rows.find(match) ?? null,
              collect,
            };
          },
        };
      },
    },
    storage: {
      getUrl: vi.fn(async (id: string) => `https://files.test/${id}`),
    },
  };

  return { ctx, indexesUsed, lookups, collect };
}

function run(ctx: unknown, storageIds: Array<Id<"_storage">>) {
  return (
    batchGetUrlsForUserMedia as unknown as {
      _handler: (ctx: unknown, args: object) => Promise<Record<string, string | undefined>>;
    }
  )._handler(ctx, { storageIds });
}

describe("batchGetUrlsForUserMedia", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const rows: Row[] = [
    { ownerId: "user_1", storageId: "s_orig", previewStorageId: "s_prev" },
    { ownerId: "user_1", storageId: "s_only" },
    { ownerId: "user_2", storageId: "s_other" },
  ];

  it("resolves an id owned through storageId", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ userId: "user_1" } as never);
    const { ctx } = createCtx(rows);

    const result = await run(ctx, [sid("s_orig")]);

    expect(result).toEqual({ s_orig: "https://files.test/s_orig" });
  });

  it("resolves an id owned only through previewStorageId", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ userId: "user_1" } as never);
    const { ctx } = createCtx(rows);

    const result = await run(ctx, [sid("s_prev")]);

    expect(result).toEqual({ s_prev: "https://files.test/s_prev" });
  });

  it("rejects an id the user does not own", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ userId: "user_1" } as never);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ctx } = createCtx(rows);

    const result = await run(ctx, [sid("s_other"), sid("s_only")]);

    expect(result).toEqual({ s_only: "https://files.test/s_only" });
    expect(warn).toHaveBeenCalledWith(
      "[storage.batchGetUrlsForUserMedia] rejected unowned storage ids",
      expect.objectContaining({ rejectedStorageIds: 1, requestedCount: 2 }),
    );
  });

  it("does not read the whole media table", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ userId: "user_1" } as never);
    const { ctx, indexesUsed, collect } = createCtx(rows);

    await run(ctx, [sid("s_orig"), sid("s_prev"), sid("s_missing")]);

    expect(indexesUsed).not.toContain("by_owner_updated");
    expect(collect).not.toHaveBeenCalled();
  });

  it("deduplicates repeated ids in the request", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ userId: "user_1" } as never);
    const { ctx, lookups } = createCtx(rows);

    await run(ctx, [sid("s_missing"), sid("s_missing"), sid("s_missing")]);

    expect(lookups).toEqual([
      { index: "by_owner_storage", id: "s_missing" },
      { index: "by_owner_preview_storage", id: "s_missing" },
    ]);
  });
});
