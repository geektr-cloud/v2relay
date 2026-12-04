import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_STATIC_FILE_BYTES, StaticFileManager } from "./static-file-manager";

const local = vi.hoisted(() => {
  const cacheEntries = new Map<string, Response>();
  const cacheMatch = vi.fn(async (request: Request) => cacheEntries.get(request.url)?.clone());
  const cachePut = vi.fn(async (request: Request, response: Response) => {
    cacheEntries.set(request.url, response.clone());
  });
  const kvGet = vi.fn();
  const kvPut = vi.fn();
  const r2Get = vi.fn();
  const r2Put = vi.fn();
  const waitUntil = vi.fn();
  return { cacheEntries, cacheMatch, cachePut, kvGet, kvPut, r2Get, r2Put, waitUntil };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    GITHUB_PROXY: "",
    PUBLIC_ORIGIN: "https://v2relay.test",
    kv: { getWithMetadata: local.kvGet, put: local.kvPut },
    blobs: { get: local.r2Get, put: local.r2Put },
  },
  waitUntil: local.waitUntil,
}));
vi.stubGlobal("caches", { default: { match: local.cacheMatch, put: local.cachePut } });

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

const id = "static-file-id";
const now = "2026-12-04T00:00:00.000Z";
const ref = { id, url: "https://example.com/file.dat", expire: 60 };

beforeEach(() => {
  local.cacheEntries.clear();
  local.cacheMatch.mockReset().mockImplementation(async (request) => local.cacheEntries.get(request.url)?.clone());
  local.cachePut.mockReset().mockImplementation(async (request, response) => {
    local.cacheEntries.set(request.url, response.clone());
  });
  local.kvGet.mockClear();
  local.kvPut.mockClear();
  local.r2Get.mockClear();
  local.r2Put.mockClear();
  local.waitUntil.mockClear();
  fetchMock.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("StaticFileManager bounded cache refresh", () => {
  it("writes SHA-256 metadata with the resource TTL and reuses the cached representation", async () => {
    fetchMock.mockResolvedValue(new Response("file body", { headers: { "content-type": "application/octet-stream" } }));

    const refreshed = await new StaticFileManager(ref).get({ forceReload: true });

    expect(await refreshed.response.text()).toBe("file body");
    expect(refreshed.response.headers.get("etag")).toBe(`"${refreshed.cacheStatus.sha256}"`);
    expect(refreshed.cacheStatus).toMatchObject({
      sourceUrl: ref.url,
      size: 9,
      cachedAt: now,
      contentType: "application/octet-stream",
    });
    expect(local.cachePut).toHaveBeenCalledOnce();
    const [request, response] = local.cachePut.mock.calls[0]!;
    expect(request.url).toMatch(/^https:\/\/v2relay\.test\/__v2relay_internal_cache\/static-file\/[a-f0-9]{64}$/);
    expect(request.method).toBe("GET");
    expect(request.headers.get("authorization")).toBeNull();
    expect(request.headers.get("cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");

    const cached = await new StaticFileManager(ref).get();
    expect(await cached.response.text()).toBe("file body");
    expect(cached.cacheStatus).toEqual(refreshed.cacheStatus);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(local.kvGet).not.toHaveBeenCalled();
    expect(local.kvPut).not.toHaveBeenCalled();
    expect(local.r2Get).not.toHaveBeenCalled();
    expect(local.r2Put).not.toHaveBeenCalled();
  });

  it("coalesces same-ID refreshes, gives callers independent bodies, and cleans success and failure", async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const manager = new StaticFileManager(ref);

    const first = manager.get({ forceReload: true });
    const second = new StaticFileManager(ref).get({ forceReload: true });
    expect(fetchMock).toHaveBeenCalledOnce();
    resolveFetch?.(new Response("shared body"));
    const results = await Promise.all([first, second]);
    expect(await Promise.all(results.map((result) => result.response.text()))).toEqual(["shared body", "shared body"]);
    expect(local.cachePut).toHaveBeenCalledOnce();

    fetchMock.mockResolvedValueOnce(new Response("failed", { status: 503 }));
    await expect(manager.get({ forceReload: true })).rejects.toMatchObject({ category: "http-status", status: 503 });
    fetchMock.mockResolvedValueOnce(new Response("retry body"));
    await expect(manager.get({ forceReload: true })).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(local.cachePut).toHaveBeenCalledTimes(2);
  });

  it("force reload bypasses a cached response and overwrites the same ID key", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("old body"))
      .mockResolvedValueOnce(new Response("forced body", { headers: { "content-type": "text/plain" } }));
    const manager = new StaticFileManager(ref);
    await manager.get();
    local.cacheMatch.mockClear();

    const forced = await manager.get({ forceReload: true });

    expect(await forced.response.text()).toBe("forced body");
    expect(local.cacheMatch).not.toHaveBeenCalled();
    expect(local.cachePut).toHaveBeenCalledTimes(2);
    expect(local.cachePut.mock.calls[0]?.[0].url).toBe(local.cachePut.mock.calls[1]?.[0].url);
    const cached = await manager.get();
    expect(await cached.response.text()).toBe("forced body");
  });

  it("expires by the stored absolute deadline and fetches again", async () => {
    fetchMock.mockImplementation(async () => new Response("file body"));
    const manager = new StaticFileManager(ref);
    await manager.get();
    vi.setSystemTime("2026-12-04T00:01:00.000Z");

    await manager.get();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to upstream on Cache API failures without losing the fresh response", async () => {
    local.cacheMatch.mockRejectedValue(new Error("cache unavailable"));
    local.cachePut.mockRejectedValue(new Error("cache read only"));
    fetchMock.mockResolvedValue(new Response("fresh body"));

    const result = await new StaticFileManager(ref).get();

    expect(await result.response.text()).toBe("fresh body");
    expect(local.kvPut).not.toHaveBeenCalled();
    expect(local.r2Put).not.toHaveBeenCalled();
  });

  it("cancels a non-OK upstream body without writing cache", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull() {},
      cancel() {
        cancelled = true;
      },
    });
    fetchMock.mockResolvedValue(new Response(body, { status: 503 }));

    await expect(new StaticFileManager(ref).get({ forceReload: true })).rejects.toMatchObject({
      category: "http-status",
      status: 503,
    });
    expect(cancelled).toBe(true);
    expect(local.cachePut).not.toHaveBeenCalled();
    expect(local.cacheEntries.size).toBe(0);
  });

  it("cancels a streaming body over 32MiB without writing cache", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_STATIC_FILE_BYTES + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    fetchMock.mockResolvedValue(new Response(body));

    await expect(new StaticFileManager(ref).get({ forceReload: true })).rejects.toMatchObject({
      category: "body-too-large",
    });
    expect(cancelled).toBe(true);
    expect(local.cachePut).not.toHaveBeenCalled();
    expect(local.cacheEntries.size).toBe(0);
  });

  it("times out an upstream after 30 seconds without writing cache", async () => {
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("sensitive upstream failure")));
        }),
    );

    const pending = new StaticFileManager(ref).get({ forceReload: true });
    const assertion = expect(pending).rejects.toMatchObject({ category: "timeout" });
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;

    expect(local.cachePut).not.toHaveBeenCalled();
    expect(local.cacheEntries.size).toBe(0);
  });
});
