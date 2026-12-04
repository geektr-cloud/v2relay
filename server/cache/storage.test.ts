import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_MANIFEST_VERSION,
  cacheKeys,
  readVersionedCacheBody,
  sha256Hex,
  writeVersionedCache,
  type VersionedCacheManifest,
} from "./index";

const local = vi.hoisted(() => {
  const entries = new Map<string, ArrayBuffer | string>();
  const cacheEntries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const get = vi.fn(async (key: string) => {
    const value = entries.get(key);
    if (value === undefined) return null;
    return {
      arrayBuffer: async () =>
        typeof value === "string" ? (new TextEncoder().encode(value).buffer as ArrayBuffer) : value,
      text: async () => (typeof value === "string" ? value : new TextDecoder().decode(value)),
    };
  });
  const put = vi.fn(async (key: string, value: ArrayBuffer | string) => {
    entries.set(key, value);
  });
  const match = vi.fn(async (request: Request) => cacheEntries.get(request.url)?.clone());
  const cachePut = vi.fn(async (request: Request, response: Response) => {
    cacheEntries.set(request.url, response.clone());
  });
  const waitUntil = vi.fn((promise: Promise<unknown>) => {
    pending.push(promise);
  });
  return { entries, cacheEntries, pending, get, put, match, cachePut, waitUntil };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    PUBLIC_ORIGIN: "https://v2relay.test",
    blobs: { get: local.get, put: local.put },
  },
  waitUntil: local.waitUntil,
}));
vi.stubGlobal("caches", { default: { match: local.match, put: local.cachePut } });

beforeEach(() => {
  local.entries.clear();
  local.cacheEntries.clear();
  local.pending.length = 0;
  for (const mock of [local.get, local.put, local.match, local.cachePut, local.waitUntil]) mock.mockClear();
});

describe("versioned blob compression", () => {
  it("stores gzip in R2 but returns and caches the original uncompressed representation", async () => {
    const text = "DOMAIN,repeated.example\n".repeat(1000);
    const body = new TextEncoder().encode(text).buffer as ArrayBuffer;
    const contentHash = await sha256Hex(body);
    const manifest: VersionedCacheManifest<{ cachedAt: string }> = {
      version: CACHE_MANIFEST_VERSION,
      contentHash,
      cacheStatus: { cachedAt: "2026-12-05T00:00:00.000Z" },
      expiresAt: null,
    };
    const blobKey = cacheKeys.subscription.blob(contentHash);
    const manifestKey = cacheKeys.subscription.manifest("subscription-id");
    await writeVersionedCache({
      body,
      contentType: "text/plain; charset=utf-8",
      manifestKey,
      blobKey,
      manifest,
    });

    const compressed = local.entries.get(`${blobKey}.gz`);
    expect(compressed).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(compressed as ArrayBuffer).slice(0, 2)]).toEqual([0x1f, 0x8b]);
    expect((compressed as ArrayBuffer).byteLength).toBeLessThan(body.byteLength);
    expect(JSON.parse(String(local.entries.get(manifestKey)))).toMatchObject({ contentHash, blobEncoding: "gzip" });

    const read = await readVersionedCacheBody({
      namespace: "subscription",
      blobKey,
      contentType: "text/plain; charset=utf-8",
      manifest: { ...manifest, blobEncoding: "gzip" },
    });
    expect(new TextDecoder().decode(read!)).toBe(text);
    await Promise.all(local.pending);
    const cached = [...local.cacheEntries.values()][0];
    expect(await cached!.clone().text()).toBe(text);

    local.get.mockClear();
    const cacheHit = await readVersionedCacheBody({
      namespace: "subscription",
      blobKey,
      contentType: "text/plain; charset=utf-8",
      manifest: { ...manifest, blobEncoding: "gzip" },
    });
    expect(new TextDecoder().decode(cacheHit!)).toBe(text);
    expect(local.get).not.toHaveBeenCalled();
  });

  it("continues to read an identity blob from an older manifest", async () => {
    const body = new TextEncoder().encode("legacy").buffer as ArrayBuffer;
    const contentHash = await sha256Hex(body);
    const blobKey = cacheKeys.subscription.blob(contentHash);
    local.entries.set(blobKey, body);
    const manifest: VersionedCacheManifest<{ cachedAt: string }> = {
      version: CACHE_MANIFEST_VERSION,
      contentHash,
      cacheStatus: { cachedAt: "2026-12-05T00:00:00.000Z" },
      expiresAt: null,
    };

    const read = await readVersionedCacheBody({
      namespace: "subscription",
      blobKey,
      contentType: "text/plain; charset=utf-8",
      manifest,
    });
    expect(new TextDecoder().decode(read!)).toBe("legacy");
  });
});
