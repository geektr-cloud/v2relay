import { env, waitUntil } from "cloudflare:workers";

export const CACHE_MANIFEST_VERSION = 1 as const;
export const RULESET_PARSER_VERSION = "2";
export const RULESET_CACHE_TTL_SECONDS = 24 * 60 * 60;

export type CachedBodyStatus = {
  size: number;
  contentType: string;
};

export type VersionedCacheManifest<Status> = {
  version: typeof CACHE_MANIFEST_VERSION;
  contentHash: string;
  cacheStatus: Status;
  expiresAt: string | null;
  /** Hash and cache identity always refer to the uncompressed representation. */
  blobEncoding?: "gzip" | "identity";
};

export const cacheKeys = {
  subscription: {
    manifest: (id: string) => `subscription/${id}/current.json`,
    blob: (contentHash: string) => `subscription/blobs/${contentHash}`,
  },
  rulesetRaw: {
    manifest: (id: string) => `ruleset-raw/${id}/current.json`,
    blob: (contentHash: string) => `ruleset-raw/blobs/${contentHash}`,
  },
  rulesetParsed: {
    manifest: (id: string) => `ruleset-parsed/${id}/current.json`,
    blob: (contentHash: string) => `ruleset-parsed/blobs/${contentHash}`,
  },
} as const;

/** Internal GET-only Cache API key. No request credentials are copied. */
export function internalCacheRequest(namespace: string, deterministicHash: string): Request {
  const url = new URL(
    `/__v2relay_internal_cache/${encodeURIComponent(namespace)}/${encodeURIComponent(deterministicHash)}`,
    env.PUBLIC_ORIGIN,
  );
  return new Request(url, { method: "GET" });
}

export async function readCacheManifest<Manifest>(key: string): Promise<Manifest | null> {
  const object = await env.blobs.get(key);
  if (!object) return null;
  return JSON.parse(await object.text()) as Manifest;
}

/** Write the immutable generation first; the strong-consistent pointer is authoritative. */
export async function writeVersionedCache<Status>(options: {
  body: ArrayBuffer | string;
  contentType: string;
  manifestKey: string;
  blobKey: string;
  manifest: VersionedCacheManifest<Status>;
}): Promise<void> {
  const compressed = await transformBody(options.body, "compress");
  await env.blobs.put(`${options.blobKey}.gz`, compressed, {
    // Do not set Content-Encoding: some R2 paths transparently decompress it.
    // The manifest and .gz suffix own the storage encoding contract.
    httpMetadata: { contentType: options.contentType },
  });
  await env.blobs.put(options.manifestKey, JSON.stringify({ ...options.manifest, blobEncoding: "gzip" }), {
    httpMetadata: { contentType: "application/json" },
  });
}

export async function deleteCacheManifest(key: string): Promise<void> {
  await env.blobs.delete(key);
}

function defaultCache(): Cache {
  return (caches as unknown as { default: Cache }).default;
}

export async function matchInternalCache(request: Request): Promise<Response | null> {
  try {
    return (await defaultCache().match(request)) ?? null;
  } catch {
    return null;
  }
}

/** Cache API failures only reduce L1 performance. */
export async function putInternalCache(request: Request, response: Response): Promise<boolean> {
  try {
    await defaultCache().put(request, response);
    return true;
  } catch {
    return false;
  }
}

export function scheduleInternalCachePut(request: Request, response: Response): void {
  waitUntil(putInternalCache(request, response));
}

function remainingCacheSeconds(expiresAt: string | null): number {
  if (expiresAt === null) return 365 * 24 * 60 * 60;
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return 0;
  return Math.max(0, Math.floor((expires - Date.now()) / 1000));
}

function cachedBodyResponse<Status>(
  body: ArrayBuffer,
  manifest: VersionedCacheManifest<Status>,
  contentType: string,
): Response | null {
  const maxAge = remainingCacheSeconds(manifest.expiresAt);
  if (maxAge === 0) return null;
  return new Response(body, {
    headers: {
      "content-type": contentType,
      "content-length": String(body.byteLength),
      "cache-control": `public, max-age=${maxAge}`,
      "x-v2relay-content-hash": manifest.contentHash,
    },
  });
}

/**
 * Resolve the generation selected by a manifest through L1, then immutable R2.
 * Every invocation returns a new ArrayBuffer and never shares an R2/Response stream.
 */
export async function readVersionedCacheBody<Status>(options: {
  namespace: string;
  blobKey: string;
  contentType: string;
  cacheHash?: string;
  manifest: VersionedCacheManifest<Status>;
}): Promise<ArrayBuffer | null> {
  const request = internalCacheRequest(options.namespace, options.cacheHash ?? options.manifest.contentHash);
  const cached = await matchInternalCache(request);
  if (cached?.headers.get("x-v2relay-content-hash") === options.manifest.contentHash) {
    try {
      return await cached.arrayBuffer();
    } catch {
      // A failed L1 body read falls through to the authoritative immutable blob.
    }
  }

  const object = await env.blobs.get(
    options.manifest.blobEncoding === "gzip" ? `${options.blobKey}.gz` : options.blobKey,
  );
  if (!object) return null;
  const storedBody = await object.arrayBuffer();
  const body = options.manifest.blobEncoding === "gzip" ? await transformBody(storedBody, "decompress") : storedBody;
  const response = cachedBodyResponse(body, options.manifest, options.contentType);
  if (response) scheduleInternalCachePut(request, response);
  return body;
}

async function transformBody(body: ArrayBuffer | string, operation: "compress" | "decompress"): Promise<ArrayBuffer> {
  const stream = new Response(body).body;
  if (!stream) return new ArrayBuffer(0);
  const transformer = operation === "compress" ? new CompressionStream("gzip") : new DecompressionStream("gzip");
  return new Response(stream.pipeThrough(transformer)).arrayBuffer();
}
