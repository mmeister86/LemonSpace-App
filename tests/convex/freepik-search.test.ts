import { afterEach, describe, expect, it, vi } from "vitest";
import { searchFreepikAssets } from "@/convex/freepik_search";

describe("freepik asset search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("returns https preview URLs even when the API delivers http", async () => {
    vi.stubEnv("FREEPIK_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 1,
                url: "https://www.magnific.com/free-photo/asset.htm",
                image: { source: { url: "http://img.b2bpic.net/free-photo/asset.jpg" } },
              },
            ],
          }),
        ),
      ),
    );

    const { results } = await searchFreepikAssets({ term: "smoke", assetType: "photo" });

    expect(results[0]?.previewUrl).toBe("https://img.b2bpic.net/free-photo/asset.jpg");
  });
});
