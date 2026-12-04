import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_STATIC_FILE_BYTES, StaticFileManager } from "./static-file-manager";

const local = vi.hoisted(() => {
  type Entry = { value: ArrayBuffer; metadata?: unknown; expirationTtl?: number };
  const entries = new Map<string, Entry>();
  const getWithMetadata = vi.fn(async (key: string, _options: { type: string }) => {
    const entry = entries.get(key);
    return entry ? { value: entry.value, metadata: entry.metadata ?? null } : { value: null, metadata: null };
  });
  const put = vi.fn(
    async (key: string, value: ArrayBuffer, options: { metadata?: unknown; expirationTtl?: number }) => {
      entries.set(key, { value, ...options });
    },
  );
  return { entries, getWithMetadata, put };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    GITHUB_PROXY: "",
    kv: { getWithMetadata: local.getWithMetadata, put: local.put },
  },
}));

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

const id = "static-file-id";
const key = `static-file:${id}`;
const now = "2026-12-04T00:00:00.000Z";
const ref = { id, url: "https://example.com/file.dat", expire: 60 };

beforeEach(() => {
  local.entries.clear();
  local.getWithMetadata.mockClear();
  local.put.mockClear();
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
    expect(local.put).toHaveBeenCalledWith(key, expect.any(ArrayBuffer), {
      metadata: refreshed.cacheStatus,
      expirationTtl: 60,
    });

    const cached = await new StaticFileManager(ref).get();
    expect(await cached.response.text()).toBe("file body");
    expect(cached.cacheStatus).toEqual(refreshed.cacheStatus);
    expect(fetchMock).toHaveBeenCalledOnce();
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
    expect(local.put).toHaveBeenCalledOnce();

    fetchMock.mockResolvedValueOnce(new Response("failed", { status: 503 }));
    await expect(manager.get({ forceReload: true })).rejects.toMatchObject({ category: "http-status", status: 503 });
    fetchMock.mockResolvedValueOnce(new Response("retry body"));
    await expect(manager.get({ forceReload: true })).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(local.put).toHaveBeenCalledTimes(2);
  });

  it("cancels a non-OK upstream body without writing KV", async () => {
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
    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.has(key)).toBe(false);
  });

  it("cancels a streaming body over 32MiB without writing KV", async () => {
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
    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.has(key)).toBe(false);
  });

  it("times out an upstream after 30 seconds without writing KV", async () => {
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

    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.has(key)).toBe(false);
  });
});
