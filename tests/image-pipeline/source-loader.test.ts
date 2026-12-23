// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });

  return { promise, resolve, reject };
}

async function importSubject() {
  vi.resetModules();
  return await import("@/lib/image-pipeline/source-loader");
}

describe("loadSourceBitmap", () => {
  const bitmap = { width: 64, height: 64 } as ImageBitmap;
  const blob = new Blob(["source"]);

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reuses one fetch/decode pipeline for concurrent abortable callers", async () => {
    const response = {
      ok: true,
      status: 200,
      blob: vi.fn().mockResolvedValue(blob),
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const { loadSourceBitmap } = await importSubject();

    const first = loadSourceBitmap("https://cdn.example.com/source.png", {
      signal: new AbortController().signal,
    });
    const second = loadSourceBitmap("https://cdn.example.com/source.png", {
      signal: new AbortController().signal,
    });

    await expect(first).resolves.toBe(bitmap);
    await expect(second).resolves.toBe(bitmap);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(response.blob).toHaveBeenCalledTimes(1);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: "upgrades stored http URLs on an https page",
      pageOrigin: "https://app.lemonspace.io",
      sourceUrl: "http://img.b2bpic.net/free-photo/asset.jpg",
      fetchedUrl: "https://img.b2bpic.net/free-photo/asset.jpg",
    },
    {
      name: "keeps http URLs on an http page for local development",
      pageOrigin: "http://localhost:3000",
      sourceUrl: "http://127.0.0.1:3210/api/storage/asset",
      fetchedUrl: "http://127.0.0.1:3210/api/storage/asset",
    },
  ])("$name", async ({ pageOrigin, sourceUrl, fetchedUrl }) => {
    vi.stubGlobal("location", { origin: pageOrigin });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, blob: vi.fn().mockResolvedValue(blob) }),
    );

    const { loadSourceBitmap } = await importSubject();

    await expect(loadSourceBitmap(sourceUrl)).resolves.toBe(bitmap);
    expect(fetch).toHaveBeenCalledWith(fetchedUrl);
  });

  it("does not start fetch/decode work or cache when the signal is already aborted", async () => {
    const response = {
      ok: true,
      status: 200,
      blob: vi.fn().mockResolvedValue(blob),
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const { loadSourceBitmap } = await importSubject();
    const controller = new AbortController();
    controller.abort();

    await expect(
      loadSourceBitmap("https://cdn.example.com/source.png", {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(fetch).not.toHaveBeenCalled();
    expect(response.blob).not.toHaveBeenCalled();
    expect(createImageBitmap).not.toHaveBeenCalled();

    await expect(loadSourceBitmap("https://cdn.example.com/source.png")).resolves.toBe(bitmap);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(response.blob).toHaveBeenCalledTimes(1);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
  });

  it("lets a later consumer succeed after an earlier caller aborts", async () => {
    const responseDeferred = createDeferred<{
      ok: boolean;
      status: number;
      blob: () => Promise<Blob>;
    }>();
    const blobDeferred = createDeferred<Blob>();

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => responseDeferred.promise));

    const { loadSourceBitmap } = await importSubject();
    const controller = new AbortController();

    const abortedPromise = loadSourceBitmap("https://cdn.example.com/source.png", {
      signal: controller.signal,
    });

    controller.abort();

    const laterPromise = loadSourceBitmap("https://cdn.example.com/source.png");

    responseDeferred.resolve({
      ok: true,
      status: 200,
      blob: vi.fn().mockImplementation(() => blobDeferred.promise),
    });
    blobDeferred.resolve(blob);

    await expect(abortedPromise).rejects.toMatchObject({ name: "AbortError" });
    await expect(laterPromise).resolves.toBe(bitmap);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
  });

  it("clears a failed fetch from cache so the next attempt retries", async () => {
    const failingResponse = {
      ok: false,
      status: 503,
      blob: vi.fn(),
    };
    const succeedingResponse = {
      ok: true,
      status: 200,
      blob: vi.fn().mockResolvedValue(blob),
    };

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(failingResponse)
        .mockResolvedValueOnce(succeedingResponse),
    );

    const { loadSourceBitmap } = await importSubject();

    await expect(
      loadSourceBitmap("https://cdn.example.com/source.png", {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("Render source failed: 503");

    await expect(
      loadSourceBitmap("https://cdn.example.com/source.png", {
        signal: new AbortController().signal,
      }),
    ).resolves.toBe(bitmap);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(succeedingResponse.blob).toHaveBeenCalledTimes(1);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
  });

  it("evicts the least-recently-used bitmap once the cache limit is exceeded", async () => {
    const subject = (await importSubject()) as typeof import("@/lib/image-pipeline/source-loader") & {
      SOURCE_BITMAP_CACHE_MAX_ENTRIES?: number;
    };
    const { SOURCE_BITMAP_CACHE_MAX_ENTRIES, loadSourceBitmap } = subject;

    expect(SOURCE_BITMAP_CACHE_MAX_ENTRIES).toBeTypeOf("number");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => ({
        ok: true,
        status: 200,
        blob: vi.fn().mockResolvedValue(new Blob([String(input)])),
      })),
    );

    const urls = Array.from(
      { length: SOURCE_BITMAP_CACHE_MAX_ENTRIES! + 1 },
      (_, index) => `https://cdn.example.com/source-${index}.png`,
    );

    for (const url of urls) {
      await expect(loadSourceBitmap(url)).resolves.toBe(bitmap);
    }

    expect(fetch).toHaveBeenCalledTimes(urls.length);

    await expect(loadSourceBitmap(urls[urls.length - 1])).resolves.toBe(bitmap);
    expect(fetch).toHaveBeenCalledTimes(urls.length);

    await expect(loadSourceBitmap(urls[0])).resolves.toBe(bitmap);
    expect(fetch).toHaveBeenCalledTimes(urls.length + 1);
  });

  it("evicts least recently used bitmaps when the byte budget is exceeded", async () => {
    const subject = await importSubject();
    const { SOURCE_BITMAP_CACHE_MAX_BYTES, SOURCE_BITMAP_CACHE_MAX_ENTRIES, loadSourceBitmap } =
      subject;

    expect(SOURCE_BITMAP_CACHE_MAX_BYTES).toBe(384 * 1024 * 1024);

    // 4096 x 4096 x 4 bytes = 64 MiB each: six fit, the seventh exceeds the budget.
    const bitmaps = Array.from(
      { length: 7 },
      () => ({ width: 4096, height: 4096, close: vi.fn() }) as unknown as ImageBitmap,
    );
    expect(bitmaps.length).toBeLessThan(SOURCE_BITMAP_CACHE_MAX_ENTRIES);
    let bitmapIndex = 0;

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async () => bitmaps[bitmapIndex++] ?? bitmaps[0]),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => ({
        ok: true,
        status: 200,
        blob: vi.fn().mockResolvedValue(new Blob([String(input)])),
      })),
    );

    const urls = bitmaps.map((_, index) => `https://cdn.example.com/big-${index}.png`);
    for (const url of urls) {
      await loadSourceBitmap(url);
    }

    expect(bitmaps[0].close).toHaveBeenCalledTimes(1);
    for (const evictionSurvivor of bitmaps.slice(1)) {
      expect(evictionSurvivor.close).not.toHaveBeenCalled();
    }

    expect(fetch).toHaveBeenCalledTimes(7);
    await loadSourceBitmap(urls[1]);
    expect(fetch).toHaveBeenCalledTimes(7);
    await loadSourceBitmap(urls[0]);
    expect(fetch).toHaveBeenCalledTimes(8);
  });

  it("keeps a single bitmap that is larger than the whole budget", async () => {
    const { loadSourceBitmap } = await importSubject();
    const huge = { width: 16384, height: 16384, close: vi.fn() } as unknown as ImageBitmap;

    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(huge));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, blob: vi.fn().mockResolvedValue(blob) }),
    );

    await expect(loadSourceBitmap("https://cdn.example.com/huge.png")).resolves.toBe(huge);
    await expect(loadSourceBitmap("https://cdn.example.com/huge.png")).resolves.toBe(huge);

    expect(huge.close).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("closes evicted bitmaps and disposes the remaining cache explicitly", async () => {
    const subject = (await importSubject()) as typeof import("@/lib/image-pipeline/source-loader") & {
      SOURCE_BITMAP_CACHE_MAX_ENTRIES?: number;
      clearSourceBitmapCache?: () => void;
    };
    const { SOURCE_BITMAP_CACHE_MAX_ENTRIES, clearSourceBitmapCache, loadSourceBitmap } = subject;

    expect(SOURCE_BITMAP_CACHE_MAX_ENTRIES).toBeGreaterThanOrEqual(2);
    expect(clearSourceBitmapCache).toBeTypeOf("function");

    const bitmaps = Array.from(
      { length: SOURCE_BITMAP_CACHE_MAX_ENTRIES! + 1 },
      () => ({ close: vi.fn() }) as unknown as ImageBitmap,
    );
    let bitmapIndex = 0;

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async () => bitmaps[bitmapIndex++]),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => ({
        ok: true,
        status: 200,
        blob: vi.fn().mockResolvedValue(new Blob([String(input)])),
      })),
    );

    const urls = Array.from(
      { length: SOURCE_BITMAP_CACHE_MAX_ENTRIES! + 1 },
      (_, index) => `https://cdn.example.com/source-${index}.png`,
    );

    for (const [index, url] of urls.entries()) {
      await expect(loadSourceBitmap(url)).resolves.toBe(bitmaps[index]);
    }

    expect(bitmaps[0].close).toHaveBeenCalledTimes(1);
    for (const bitmap of bitmaps.slice(1)) {
      expect(bitmap.close).not.toHaveBeenCalled();
    }

    clearSourceBitmapCache!();

    expect(bitmaps[0].close).toHaveBeenCalledTimes(1);
    for (const bitmap of bitmaps.slice(1)) {
      expect(bitmap.close).toHaveBeenCalledTimes(1);
    }
  });

  it("closes a decoded bitmap that resolves after its cache entry was cleared in flight", async () => {
    const subject = (await importSubject()) as typeof import("@/lib/image-pipeline/source-loader") & {
      clearSourceBitmapCache?: () => void;
    };
    const { clearSourceBitmapCache, loadSourceBitmap } = subject;

    expect(clearSourceBitmapCache).toBeTypeOf("function");

    const firstBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const secondBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const decodeDeferred = createDeferred<ImageBitmap>();

    vi.stubGlobal(
      "createImageBitmap",
      vi
        .fn()
        .mockImplementationOnce(async () => await decodeDeferred.promise)
        .mockResolvedValueOnce(secondBitmap),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => ({
        ok: true,
        status: 200,
        blob: vi.fn().mockResolvedValue(new Blob([String(input)])),
      })),
    );

    const sourceUrl = "https://cdn.example.com/source-in-flight.png";
    const pendingLoad = loadSourceBitmap(sourceUrl);

    await vi.waitFor(() => {
      expect(createImageBitmap).toHaveBeenCalledTimes(1);
    });

    clearSourceBitmapCache!();
    decodeDeferred.resolve(firstBitmap);

    await expect(pendingLoad).resolves.toBe(firstBitmap);
    expect(firstBitmap.close).toHaveBeenCalledTimes(1);

    await expect(loadSourceBitmap(sourceUrl)).resolves.toBe(secondBitmap);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("extracts the first decodable frame for video sources", async () => {
    const response = {
      ok: true,
      status: 200,
      headers: {
        get: vi.fn().mockReturnValue("video/mp4"),
      },
      blob: vi.fn().mockResolvedValue(blob),
    };

    const fakeVideo: Partial<HTMLVideoElement> & {
      onloadeddata: ((event: Event) => void) | null;
      onerror: ((event: Event) => void) | null;
      load: () => void;
    } = {
      muted: false,
      playsInline: false,
      preload: "none",
      onloadeddata: null,
      onerror: null,
      load() {
        this.onloadeddata?.(new Event("loadeddata"));
      },
      pause: vi.fn(),
      removeAttribute: vi.fn(),
    };

    const createObjectUrl = vi.fn().mockReturnValue("blob:video-source");
    const revokeObjectUrl = vi.fn();
    const nativeCreateElement = document.createElement.bind(document);

    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: createObjectUrl,
        revokeObjectURL: revokeObjectUrl,
      }),
    );
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "video") {
        return fakeVideo as HTMLVideoElement;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const { loadSourceBitmap } = await importSubject();
    await expect(loadSourceBitmap("https://cdn.example.com/video.mp4")).resolves.toBe(bitmap);

    expect(response.headers.get).toHaveBeenCalledWith("content-type");
    expect(createObjectUrl).toHaveBeenCalledWith(blob);
    expect(createImageBitmap).toHaveBeenCalledWith(fakeVideo);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:video-source");
  });

  it("renders non-square mixer overlays with width-priority AR preservation", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 100, height: 100 } as ImageBitmap;
    const overlayBitmap = { width: 200, height: 100 } as ImageBitmap;
    const composedBitmap = { width: 100, height: 100 } as ImageBitmap;

    const drawImage = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("base.png")) {
          return {
            ok: true,
            status: 200,
            headers: { get: vi.fn().mockReturnValue("image/png") },
            blob: vi.fn().mockResolvedValue(baseBlob),
          };
        }

        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in mixer contain-fit test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          baseUrl: "https://cdn.example.com/base.png",
          overlayUrl: "https://cdn.example.com/overlay.png",
          blendMode: "overlay",
          opacity: 80,
          overlayX: 0.1,
          overlayY: 0.2,
          overlayWidth: 0.25,
          overlayHeight: 0.5,
          cropLeft: 0,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        },
      }),
    ).resolves.toBe(composedBitmap);

    expect(drawImage).toHaveBeenNthCalledWith(1, baseBitmap, 0, 0, 100, 100);
    const overlayDrawArgs = drawImage.mock.calls[1];
    expect(overlayDrawArgs?.[0]).toBe(overlayBitmap);
    expect(overlayDrawArgs?.[1]).toBe(0);
    expect(overlayDrawArgs?.[2]).toBe(0);
    expect(overlayDrawArgs?.[3]).toBe(200);
    expect(overlayDrawArgs?.[4]).toBe(100);
    expect(overlayDrawArgs?.[5]).toBe(10);
    expect(overlayDrawArgs?.[6]).toBeCloseTo(38.75, 10);
    expect(overlayDrawArgs?.[7]).toBe(25);
    expect(overlayDrawArgs?.[8]).toBeCloseTo(12.5, 10);
  });

  it("rasterizes rich text mixer layers before compositing", async () => {
    const overlayBlob = new Blob(["overlay"]);
    const textBitmap = { width: 180, height: 90 } as ImageBitmap;
    const overlayBitmap = { width: 100, height: 100 } as ImageBitmap;
    const composedBitmap = { width: 180, height: 90 } as ImageBitmap;

    const fillText = vi.fn();
    const textContext = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      fillText,
      measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
      fillStyle: "",
      font: "",
      textBaseline: "alphabetic" as CanvasTextBaseline,
    };
    const drawImage = vi.fn();
    const compositionContext = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const textCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(textContext),
    } as unknown as HTMLCanvasElement;
    const compositionCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(compositionContext),
    } as unknown as HTMLCanvasElement;
    const canvases = [textCanvas, compositionCanvas];

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvases.shift() ?? compositionCanvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: vi.fn().mockReturnValue("image/png") },
        blob: vi.fn().mockResolvedValue(overlayBlob),
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === textCanvas) {
          return textBitmap;
        }
        if (input === compositionCanvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in mixer text-layer test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          baseSource: {
            kind: "text",
            content: "Launch headline",
            richText: {
              format: "editorjs",
              version: 1,
              blocks: [{ type: "header", data: { text: "Launch <b>headline</b>" } }],
            },
            width: 180,
            height: 90,
          },
          overlayUrl: "https://cdn.example.com/overlay.png",
          blendMode: "normal",
          opacity: 100,
          overlayX: 0,
          overlayY: 0,
          overlayWidth: 1,
          overlayHeight: 1,
          cropLeft: 0,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        },
      }),
    ).resolves.toBe(composedBitmap);

    expect(fillText).toHaveBeenCalledWith("Launch headline", 12, 12);
    expect(textContext.fillRect).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenNthCalledWith(1, textBitmap, 0, 0, 180, 90);
    expect(drawImage.mock.calls[1]?.[0]).toBe(overlayBitmap);
  });

  it("applies mixer crop framing by trimming source edges while leaving the displayed frame size untouched", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 100, height: 100 } as ImageBitmap;
    const overlayBitmap = { width: 200, height: 100 } as ImageBitmap;
    const composedBitmap = { width: 100, height: 100 } as ImageBitmap;

    const drawImage = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    const beginPath = vi.fn();
    const rect = vi.fn();
    const clip = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save,
      restore,
      beginPath,
      rect,
      clip,
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("base.png")) {
          return {
            ok: true,
            status: 200,
            headers: { get: vi.fn().mockReturnValue("image/png") },
            blob: vi.fn().mockResolvedValue(baseBlob),
          };
        }

        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in mixer content framing test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          baseUrl: "https://cdn.example.com/base.png",
          overlayUrl: "https://cdn.example.com/overlay.png",
          blendMode: "overlay",
          opacity: 80,
          overlayX: 0.1,
          overlayY: 0.2,
          overlayWidth: 0.4,
          overlayHeight: 0.4,
          cropLeft: 0.5,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        },
      }),
    ).resolves.toBe(composedBitmap);

    expect(drawImage).toHaveBeenNthCalledWith(1, baseBitmap, 0, 0, 100, 100);
    expect(save).toHaveBeenCalledTimes(1);
    expect(beginPath).toHaveBeenCalledTimes(1);
    expect(rect).toHaveBeenCalledWith(10, 20, 40, 40);
    expect(clip).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenNthCalledWith(
      2,
      overlayBitmap,
      100,
      0,
      100,
      100,
      10,
      20,
      40,
      40,
    );
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("keeps overlayWidth and overlayHeight fixed while crop framing trims the sampled source region", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 100, height: 100 } as ImageBitmap;
    const overlayBitmap = { width: 200, height: 100 } as ImageBitmap;
    const composedBitmap = { width: 100, height: 100 } as ImageBitmap;

    const drawImage = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("base.png")) {
          return {
            ok: true,
            status: 200,
            headers: { get: vi.fn().mockReturnValue("image/png") },
            blob: vi.fn().mockResolvedValue(baseBlob),
          };
        }

        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in overlay size preservation test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          baseUrl: "https://cdn.example.com/base.png",
          overlayUrl: "https://cdn.example.com/overlay.png",
          blendMode: "overlay",
          opacity: 80,
          overlayX: 0.15,
          overlayY: 0.25,
          overlayWidth: 0.5,
          overlayHeight: 0.3,
          cropLeft: 0.25,
          cropTop: 0.1,
          cropRight: 0.25,
          cropBottom: 0.3,
        },
      }),
    ).resolves.toBe(composedBitmap);

    const overlayDrawArgs = drawImage.mock.calls[1];
    expect(overlayDrawArgs?.[0]).toBe(overlayBitmap);
    expect(overlayDrawArgs?.[1]).toBe(50);
    expect(overlayDrawArgs?.[2]).toBe(10);
    expect(overlayDrawArgs?.[3]).toBe(100);
    expect(overlayDrawArgs?.[4]).toBeCloseTo(60, 10);
    expect(overlayDrawArgs?.[5]).toBeCloseTo(15, 10);
    expect(overlayDrawArgs?.[6]).toBeCloseTo(25, 10);
    expect(overlayDrawArgs?.[7]).toBeCloseTo(50, 10);
    expect(overlayDrawArgs?.[8]).toBeCloseTo(30, 10);
  });

  it("uses width-priority placement for cropped wide sources during bake", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 100, height: 100 } as ImageBitmap;
    const overlayBitmap = { width: 200, height: 100 } as ImageBitmap;
    const composedBitmap = { width: 100, height: 100 } as ImageBitmap;

    const drawImage = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("base.png")) {
          return {
            ok: true,
            status: 200,
            headers: { get: vi.fn().mockReturnValue("image/png") },
            blob: vi.fn().mockResolvedValue(baseBlob),
          };
        }

        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in aspect-aware crop bake test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          baseUrl: "https://cdn.example.com/base.png",
          overlayUrl: "https://cdn.example.com/overlay.png",
          blendMode: "overlay",
          opacity: 80,
          overlayX: 0.1,
          overlayY: 0.2,
          overlayWidth: 0.4,
          overlayHeight: 0.4,
          cropLeft: 0,
          cropTop: 0.25,
          cropRight: 0,
          cropBottom: 0.25,
        },
      }),
    ).resolves.toBe(composedBitmap);

    const overlayDrawArgs = drawImage.mock.calls[1];
    expect(overlayDrawArgs?.[0]).toBe(overlayBitmap);
    expect(overlayDrawArgs?.[1]).toBe(0);
    expect(overlayDrawArgs?.[2]).toBe(25);
    expect(overlayDrawArgs?.[3]).toBe(200);
    expect(overlayDrawArgs?.[4]).toBe(50);
    expect(overlayDrawArgs?.[5]).toBe(10);
    expect(overlayDrawArgs?.[6]).toBeCloseTo(35, 10);
    expect(overlayDrawArgs?.[7]).toBe(40);
    expect(overlayDrawArgs?.[8]).toBeCloseTo(10, 10);
  });

  it("renders v2 mixer layers onto the persisted stage with crop and rotation", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 200, height: 100 } as ImageBitmap;
    const overlayBitmap = { width: 100, height: 50 } as ImageBitmap;
    const composedBitmap = { width: 120, height: 80 } as ImageBitmap;

    const drawImage = vi.fn();
    const translate = vi.fn();
    const rotate = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      translate,
      rotate,
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(url.includes("base.png") ? baseBlob : overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in v2 mixer layer test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          stage: { width: 120, height: 80 },
          layers: [
            {
              id: "base",
              handleId: "layer-in",
              source: { kind: "image", url: "https://cdn.example.com/base.png" },
              x: 0,
              y: 0,
              width: 1,
              height: 1,
              rotation: 0,
              crop: { left: 0, top: 0, right: 0, bottom: 0 },
              opacity: 100,
              blendMode: "normal",
              visible: true,
              locked: false,
            },
            {
              id: "overlay",
              handleId: "layer-in-2",
              source: { kind: "image", url: "https://cdn.example.com/overlay.png" },
              x: 0.5,
              y: 0.25,
              width: 0.25,
              height: 0.5,
              rotation: 90,
              crop: { left: 0.1, top: 0.2, right: 0.3, bottom: 0.1 },
              opacity: 40,
              blendMode: "multiply",
              visible: true,
              locked: false,
            },
          ],
          blendMode: "normal",
          opacity: 100,
          overlayX: 0,
          overlayY: 0,
          overlayWidth: 1,
          overlayHeight: 1,
          cropLeft: 0,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        },
      }),
    ).resolves.toBe(composedBitmap);

    expect(canvas.width).toBe(120);
    expect(canvas.height).toBe(80);
    expect(drawImage).toHaveBeenNthCalledWith(1, baseBitmap, 0, 0, 200, 100, -60, -40, 120, 80);
    expect(translate).toHaveBeenNthCalledWith(1, 60, 40);
    expect(translate).toHaveBeenNthCalledWith(2, 75, 40);
    expect(rotate).toHaveBeenNthCalledWith(2, Math.PI / 2);
    expect(drawImage).toHaveBeenNthCalledWith(2, overlayBitmap, 10, 10, 60, 35, -15, -20, 30, 40);
  });

  it("renders v2 mixer exports at the base layer bitmap size when persisted stage is stale and smaller", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 896, height: 1200 } as ImageBitmap;
    const overlayBitmap = { width: 3000, height: 588 } as ImageBitmap;
    const composedBitmap = { width: 896, height: 1200 } as ImageBitmap;

    const drawImage = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(url.includes("base.png") ? baseBlob : overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in stale-stage mixer layer test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          stage: { width: 240, height: 320 },
          layers: [
            {
              id: "base",
              handleId: "layer-in",
              source: { kind: "image", url: "https://cdn.example.com/base.png" },
              x: 0,
              y: 0,
              width: 1,
              height: 1,
              rotation: 0,
              crop: { left: 0, top: 0, right: 0, bottom: 0 },
              opacity: 100,
              blendMode: "normal",
              visible: true,
              locked: false,
            },
            {
              id: "logo",
              handleId: "layer-in-2",
              source: { kind: "image", url: "https://cdn.example.com/logo.png" },
              x: 0,
              y: 0.85,
              width: 0.5,
              height: 0.15,
              rotation: 0,
              crop: { left: 0, top: 0, right: 0, bottom: 0 },
              opacity: 100,
              blendMode: "normal",
              visible: true,
              locked: false,
            },
          ],
          blendMode: "normal",
          opacity: 100,
          overlayX: 0,
          overlayY: 0,
          overlayWidth: 1,
          overlayHeight: 1,
          cropLeft: 0,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        },
      }),
    ).resolves.toBe(composedBitmap);

    expect(canvas.width).toBe(896);
    expect(canvas.height).toBe(1200);
    expect(drawImage).toHaveBeenNthCalledWith(1, baseBitmap, 0, 0, 896, 1200, -448, -600, 896, 1200);
  });

  it("renders v2 mixer layers without a persisted stage at the first layer bitmap size", async () => {
    const baseBlob = new Blob(["base"]);
    const overlayBlob = new Blob(["overlay"]);
    const baseBitmap = { width: 200, height: 100 } as ImageBitmap;
    const overlayBitmap = { width: 100, height: 50 } as ImageBitmap;
    const composedBitmap = { width: 200, height: 100 } as ImageBitmap;

    const drawImage = vi.fn();
    const context = {
      clearRect: vi.fn(),
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      globalAlpha: 1,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(context),
    } as unknown as HTMLCanvasElement;

    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }

      return nativeCreateElement(tagName);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        return {
          ok: true,
          status: 200,
          headers: { get: vi.fn().mockReturnValue("image/png") },
          blob: vi.fn().mockResolvedValue(url.includes("base.png") ? baseBlob : overlayBlob),
        };
      }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) => {
        if (input === baseBlob) {
          return baseBitmap;
        }
        if (input === overlayBlob) {
          return overlayBitmap;
        }
        if (input === canvas) {
          return composedBitmap;
        }

        throw new Error("Unexpected createImageBitmap input in v2 mixer no-stage test.");
      }),
    );

    const { loadRenderSourceBitmap } = await importSubject();

    await expect(
      loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          stage: null,
          layers: [
            {
              id: "base",
              handleId: "layer-in",
              source: { kind: "image", url: "https://cdn.example.com/base.png" },
              x: 0,
              y: 0,
              width: 1,
              height: 1,
              rotation: 0,
              crop: { left: 0, top: 0, right: 0, bottom: 0 },
              opacity: 100,
              blendMode: "normal",
              visible: true,
              locked: false,
            },
            {
              id: "overlay",
              handleId: "layer-in-2",
              source: { kind: "image", url: "https://cdn.example.com/overlay.png" },
              x: 0.25,
              y: 0.25,
              width: 0.5,
              height: 0.5,
              rotation: 0,
              crop: { left: 0, top: 0, right: 0, bottom: 0 },
              opacity: 100,
              blendMode: "normal",
              visible: true,
              locked: false,
            },
          ],
          blendMode: "normal",
          opacity: 100,
          overlayX: 0,
          overlayY: 0,
          overlayWidth: 1,
          overlayHeight: 1,
          cropLeft: 0,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        },
      }),
    ).resolves.toBe(composedBitmap);

    expect(canvas.width).toBe(200);
    expect(canvas.height).toBe(100);
    expect(drawImage).toHaveBeenNthCalledWith(1, baseBitmap, 0, 0, 200, 100, -100, -50, 200, 100);
    expect(drawImage).toHaveBeenNthCalledWith(2, overlayBitmap, 0, 0, 100, 50, -50, -25, 100, 50);
  });

  it("applies the pipeline of a render input to its mixer layer", async () => {
    const applyTonalSteps = vi.fn();
    vi.doMock("@/lib/image-pipeline/backend/backend-router", () => ({
      runFullPipelineWithBackendRouter: applyTonalSteps,
    }));
    const sourceBitmap = { width: 200, height: 100 } as ImageBitmap;
    const contexts: Array<{ drawImage: ReturnType<typeof vi.fn> }> = [];
    const nativeCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() !== "canvas") {
        return nativeCreateElement(tagName);
      }

      const context = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        getImageData: vi.fn().mockReturnValue({ data: new Uint8ClampedArray(4) }),
        putImageData: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        rect: vi.fn(),
        clip: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
      };
      contexts.push(context);
      return { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => "image/png" },
        blob: vi.fn().mockResolvedValue(new Blob(["original"])),
      }),
    );
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockImplementation(async (input: unknown) =>
        input instanceof Blob
          ? sourceBitmap
          : { width: (input as HTMLCanvasElement).width, height: (input as HTMLCanvasElement).height },
      ),
    );

    const { loadRenderSourceBitmap } = await importSubject();
    const tonalStep = { nodeId: "curves", type: "curves", params: {} };

    const result = await loadRenderSourceBitmap({
      sourceComposition: {
        kind: "mixer",
        stage: null,
        layers: [
          {
            id: "base",
            handleId: "layer-in",
            source: {
              kind: "image",
              url: "https://cdn.example.com/original.png",
              steps: [
                { nodeId: "crop", type: "crop", params: { crop: { x: 0, y: 0, width: 0.5, height: 1 } } },
                tonalStep,
              ],
            },
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            rotation: 0,
            crop: { left: 0, top: 0, right: 0, bottom: 0 },
            opacity: 100,
            blendMode: "normal",
            visible: true,
            locked: false,
          },
        ],
        blendMode: "normal",
        opacity: 100,
        overlayX: 0,
        overlayY: 0,
        overlayWidth: 1,
        overlayHeight: 1,
        cropLeft: 0,
        cropTop: 0,
        cropRight: 0,
        cropBottom: 0,
      },
    });

    expect(result).toMatchObject({ width: 100, height: 100 });
    expect(applyTonalSteps).toHaveBeenCalledWith(
      expect.objectContaining({ steps: [tonalStep], width: 100, height: 100 }),
    );
    vi.doUnmock("@/lib/image-pipeline/backend/backend-router");
  });

  describe("transient bitmap ownership in mixer compositions", () => {
    async function composeWithProcessedAndTextLayers() {
      vi.doMock("@/lib/image-pipeline/backend/backend-router", () => ({
        runFullPipelineWithBackendRouter: vi.fn(),
      }));
      const sourceBitmap = { width: 200, height: 100, close: vi.fn() } as unknown as ImageBitmap;
      const created: Array<{ width: number; height: number; close: ReturnType<typeof vi.fn> }> = [];
      const nativeCreateElement = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
        if (tagName.toLowerCase() !== "canvas") {
          return nativeCreateElement(tagName);
        }

        const context = {
          clearRect: vi.fn(),
          drawImage: vi.fn(),
          getImageData: vi.fn().mockReturnValue({ data: new Uint8ClampedArray(4) }),
          putImageData: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
          beginPath: vi.fn(),
          rect: vi.fn(),
          clip: vi.fn(),
          translate: vi.fn(),
          rotate: vi.fn(),
        };
        return { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
      });
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          headers: { get: () => "image/png" },
          blob: vi.fn().mockResolvedValue(new Blob(["original"])),
        }),
      );
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn().mockImplementation(async (input: unknown) => {
          if (input instanceof Blob) {
            return sourceBitmap;
          }
          const canvas = input as HTMLCanvasElement;
          const next = { width: canvas.width, height: canvas.height, close: vi.fn() };
          created.push(next);
          return next as unknown as ImageBitmap;
        }),
      );

      const { loadRenderSourceBitmap } = await importSubject();
      const layerBase = {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        rotation: 0,
        crop: { left: 0, top: 0, right: 0, bottom: 0 },
        opacity: 100,
        blendMode: "normal" as const,
        visible: true,
        locked: false,
      };

      const result = await loadRenderSourceBitmap({
        sourceComposition: {
          kind: "mixer",
          stage: null,
          layers: [
            {
              ...layerBase,
              id: "plain",
              handleId: "layer-in",
              source: { kind: "image", url: "https://cdn.example.com/original.png" },
            },
            {
              ...layerBase,
              id: "processed",
              handleId: "layer-in-2",
              source: {
                kind: "image",
                url: "https://cdn.example.com/original.png",
                steps: [{ nodeId: "curves", type: "curves", params: {} }],
              },
            },
            {
              ...layerBase,
              id: "text",
              handleId: "layer-in-3",
              source: {
                kind: "text",
                content: "",
                richText: { format: "editorjs", blocks: [] },
                width: 50,
                height: 50,
              },
            },
          ],
          blendMode: "normal",
          opacity: 100,
          overlayX: 0,
          overlayY: 0,
          overlayWidth: 1,
          overlayHeight: 1,
          cropLeft: 0,
          cropTop: 0,
          cropRight: 0,
          cropBottom: 0,
        } as never,
      });

      vi.doUnmock("@/lib/image-pipeline/backend/backend-router");
      return { result, sourceBitmap, created };
    }

    it("closes per-layer processed bitmaps after composing", async () => {
      const { result, created } = await composeWithProcessedAndTextLayers();

      // Created in order: processed layer, text layer, composed result.
      expect(created).toHaveLength(3);
      const [processed, text, composed] = created;
      expect(result).toBe(composed);
      expect(processed.close).toHaveBeenCalledTimes(1);
      expect(text.close).toHaveBeenCalledTimes(1);
      expect(composed.close).not.toHaveBeenCalled();
    });

    it("does not close cached source bitmaps after composing", async () => {
      const { sourceBitmap } = await composeWithProcessedAndTextLayers();

      expect(sourceBitmap.close).not.toHaveBeenCalled();
    });
  });

  describe("pinning composition sources against cache eviction", () => {
    const layerBase = {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      rotation: 0,
      crop: { left: 0, top: 0, right: 0, bottom: 0 },
      opacity: 100,
      blendMode: "normal" as const,
      visible: true,
      locked: false,
    };

    function imageLayer(id: string, url: string) {
      return { ...layerBase, id, handleId: id, source: { kind: "image" as const, url } };
    }

    function textLayer(id: string) {
      return {
        ...layerBase,
        id,
        handleId: id,
        source: {
          kind: "text" as const,
          content: "",
          richText: { format: "editorjs", blocks: [] },
          width: 50,
          height: 50,
        },
      };
    }

    function mixer(layers: unknown[]) {
      return {
        kind: "mixer",
        stage: { width: 64, height: 64 },
        layers,
        blendMode: "normal",
        opacity: 100,
        overlayX: 0,
        overlayY: 0,
        overlayWidth: 1,
        overlayHeight: 1,
        cropLeft: 0,
        cropTop: 0,
        cropRight: 0,
        cropBottom: 0,
      } as never;
    }

    // Each URL decodes to a bitmap of the given square size. `held` URLs block their fetch
    // until released. createImageBitmap(canvas) yields small tracked "created" bitmaps.
    async function setup(
      sizes: Record<string, number>,
      options: { held?: string[]; failing?: string[] } = {},
    ) {
      const bitmaps = new Map<string, ImageBitmap & { close: ReturnType<typeof vi.fn> }>();
      const blobToUrl = new Map<Blob, string>();
      const gates = new Map<string, Deferred<void>>();
      for (const url of options.held ?? []) {
        gates.set(url, createDeferred<void>());
      }
      for (const [url, size] of Object.entries(sizes)) {
        bitmaps.set(url, { width: size, height: size, close: vi.fn() } as never);
      }
      const created: Array<{ close: ReturnType<typeof vi.fn> }> = [];
      const closedWhenComposing: boolean[][] = [];

      const nativeCreateElement = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
        if (tagName.toLowerCase() !== "canvas") {
          return nativeCreateElement(tagName);
        }
        const context = {
          clearRect: vi.fn(),
          drawImage: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
          beginPath: vi.fn(),
          rect: vi.fn(),
          clip: vi.fn(),
          translate: vi.fn(),
          rotate: vi.fn(),
        };
        return { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
      });
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (input: string | URL | Request) => {
          const url = String(input);
          await gates.get(url)?.promise;
          if (options.failing?.includes(url)) {
            throw new Error("network down");
          }
          const fetchedBlob = new Blob([url]);
          blobToUrl.set(fetchedBlob, url);
          return {
            ok: true,
            status: 200,
            headers: { get: () => "image/png" },
            blob: vi.fn().mockResolvedValue(fetchedBlob),
          };
        }),
      );
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn().mockImplementation(async (input: unknown) => {
          if (input instanceof Blob) {
            return bitmaps.get(blobToUrl.get(input)!)!;
          }
          const next = { width: 1, height: 1, close: vi.fn() };
          created.push(next);
          closedWhenComposing.push([...bitmaps.values()].map((bitmap) => bitmap.close.mock.calls.length > 0));
          return next as unknown as ImageBitmap;
        }),
      );

      const subject = await importSubject();
      return {
        ...subject,
        bitmaps,
        gates,
        created,
        closedWhenComposing,
      };
    }

    const bigUrls = Array.from({ length: 7 }, (_, index) => `https://cdn.example.com/big-${index}.png`);
    const bigSizes = Object.fromEntries(bigUrls.map((url) => [url, 4096]));

    it("does not evict a cached layer source while its composition is in flight", async () => {
      const env = await setup(bigSizes);

      const result = await env.loadRenderSourceBitmap({
        sourceComposition: mixer(bigUrls.map((url, index) => imageLayer(`l${index}`, url))),
      });

      expect(result).toBe(env.created[0]);
      // 7 x 64 MiB exceeds the 384 MiB budget, yet nothing was closed when composing finished.
      expect(env.closedWhenComposing[0]).toEqual(bigUrls.map(() => false));
    });

    it("a concurrent load cannot evict a source pinned by an in-flight composition", async () => {
      const a = "https://cdn.example.com/a.png";
      const b = "https://cdn.example.com/b.png";
      const c = "https://cdn.example.com/c.png";
      const env = await setup({ [a]: 4096, [b]: 4096, [c]: 16384 }, { held: [b] });

      const composition = env.loadRenderSourceBitmap({
        sourceComposition: mixer([imageLayer("a", a), imageLayer("b", b)]),
      });
      await vi.waitFor(() => expect(env.bitmaps.get(a)).toBeDefined());
      await new Promise((resolve) => setTimeout(resolve, 0));

      await env.loadSourceBitmap(c);
      expect(env.bitmaps.get(a)!.close).not.toHaveBeenCalled();

      env.gates.get(b)!.resolve();
      const result = await composition;
      expect(result).toBe(env.created[0]);
      // a and b (pinned) are intact; the unpinned oversized c may be evicted meanwhile.
      expect(env.closedWhenComposing[0].slice(0, 2)).toEqual([false, false]);
    });

    it("re-establishes the byte budget after the composition finishes", async () => {
      const env = await setup(bigSizes);

      await env.loadRenderSourceBitmap({
        sourceComposition: mixer(bigUrls.map((url, index) => imageLayer(`l${index}`, url))),
      });

      const closed = bigUrls.filter((url) => env.bitmaps.get(url)!.close.mock.calls.length > 0);
      expect(closed).toEqual([bigUrls[0]]);
    });

    it("closes transient bitmaps of loaded layers when another layer fails", async () => {
      const failing = "https://cdn.example.com/broken.png";
      const env = await setup({ [failing]: 64 }, { failing: [failing] });

      await expect(
        env.loadRenderSourceBitmap({
          sourceComposition: mixer([textLayer("text"), imageLayer("broken", failing)]),
        }),
      ).rejects.toThrow("network down");

      expect(env.created).toHaveLength(1);
      expect(env.created[0].close).toHaveBeenCalledTimes(1);
    });
  });
});
