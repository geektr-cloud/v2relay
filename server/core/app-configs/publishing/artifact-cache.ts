import { env, waitUntil } from "cloudflare:workers";
import { HttpErr } from "@acrux/server";

const CONTENT_TYPE = "text/yaml; charset=utf-8";
const IMMUTABLE_CACHE_SECONDS = 31_536_000;
const CLEANUP_GRACE_MS = 60 * 60 * 1000;

function defaultCache(): Cache {
  return (caches as unknown as { default: Cache }).default;
}

export type AppConfigCacheVisibility = "public" | "preview";

export interface StoredAppConfigArtifact {
  body: ArrayBuffer | null;
  sha256: string;
  expiresAt: string | null;
  size: number;
}

/** Read Cache API first, then immutable R2 metadata/body for a verified dependency hash. */
export async function readAppConfigArtifact(options: {
  appConfigId: string;
  dependencyHash: string;
  visibility: AppConfigCacheVisibility;
  includeBody: boolean;
}): Promise<StoredAppConfigArtifact | null> {
  const key = artifactKey(options.appConfigId, options.dependencyHash);
  const cached = await readCacheArtifact(cacheKey(key, options.visibility), options.includeBody);
  if (cached) return cached;
  try {
    return await readR2Artifact(key, options.includeBody, options.visibility);
  } catch {
    throw HttpErr(503, "AppConfig artifact storage unavailable");
  }
}

/** Persist an immutable artifact before allowing its Cache API copy to be used. */
export async function writeAppConfigArtifact(options: {
  appConfigId: string;
  dependencyHash: string;
  visibility: AppConfigCacheVisibility;
  body: ArrayBuffer;
  sha256: string;
  expiresAt: string | null;
}): Promise<StoredAppConfigArtifact> {
  const key = artifactKey(options.appConfigId, options.dependencyHash);
  const metadata = {
    sha256: options.sha256,
    expiresAt: options.expiresAt ?? "",
    size: String(options.body.byteLength),
  };
  const artifact = {
    body: options.body,
    sha256: options.sha256,
    expiresAt: options.expiresAt,
    size: options.body.byteLength,
  };

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const written = await env.blobs.put(key, options.body, {
        onlyIf: { etagDoesNotMatch: "*" },
        httpMetadata: { contentType: CONTENT_TYPE },
        customMetadata: metadata,
      });
      if (written) {
        writeCacheArtifact(key, options.visibility, artifact);
        scheduleArtifactCleanup(key);
        return artifact;
      }

      const existing = await readR2Artifact(key, true, options.visibility);
      if (existing?.body) return existing;
      // An invalid object at a deterministic key must not create a permanent
      // create-only failure. It is a derived cache and can be replaced safely.
      if (attempt === 0) await env.blobs.delete(key);
    }
  } catch {
    throw HttpErr(503, "AppConfig artifact storage unavailable");
  }
  throw HttpErr(503, "AppConfig artifact storage unavailable");
}

async function readR2Artifact(
  key: string,
  includeBody: boolean,
  visibility: AppConfigCacheVisibility,
): Promise<StoredAppConfigArtifact | null> {
  const head = await env.blobs.head(key);
  if (!head) return null;
  const artifact = metadataFromR2(head);
  if (!artifact || isExpired(artifact.expiresAt)) return null;
  if (includeBody) {
    const object = await env.blobs.get(key);
    if (!object) return null;
    const body = await object.arrayBuffer();
    if (body.byteLength !== artifact.size) return null;
    artifact.body = body;
    writeCacheArtifact(key, visibility, artifact);
  }
  return artifact;
}

function metadataFromR2(object: R2Object): StoredAppConfigArtifact | null {
  const sha256 = object.customMetadata?.sha256;
  const size = Number(object.customMetadata?.size);
  if (!sha256 || !/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size < 0) return null;
  const expiresAt = object.customMetadata?.expiresAt || null;
  if (expiresAt && !Number.isFinite(Date.parse(expiresAt))) return null;
  return { body: null, sha256, expiresAt, size };
}

async function readCacheArtifact(request: Request, includeBody: boolean): Promise<StoredAppConfigArtifact | null> {
  try {
    const response = await defaultCache().match(request);
    if (!response || response.status !== 200) return null;
    const sha256 = response.headers.get("etag")?.replace(/^"|"$/g, "");
    const expiresAt = response.headers.get("x-v2relay-artifact-expires-at") || null;
    const size = Number(response.headers.get("content-length"));
    if (!sha256 || !/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size < 0) return null;
    if (expiresAt && !Number.isFinite(Date.parse(expiresAt))) return null;
    if (isExpired(expiresAt)) return null;
    const body = includeBody ? await response.arrayBuffer() : null;
    if (body && body.byteLength !== size) return null;
    return { body, sha256, expiresAt, size };
  } catch {
    return null;
  }
}

function writeCacheArtifact(
  key: string,
  visibility: AppConfigCacheVisibility,
  artifact: StoredAppConfigArtifact & { body: ArrayBuffer | null },
): void {
  if (!artifact.body) return;
  const response = new Response(artifact.body, {
    status: 200,
    headers: {
      "content-type": CONTENT_TYPE,
      "content-length": String(artifact.size),
      etag: `"${artifact.sha256}"`,
      "cache-control": `public, max-age=${remainingSeconds(artifact.expiresAt)}`,
      ...(artifact.expiresAt ? { "x-v2relay-artifact-expires-at": artifact.expiresAt } : {}),
    },
  });
  waitUntil(
    defaultCache()
      .put(cacheKey(key, visibility), response)
      .catch(() => {
        // Cache API is an expendable L1; R2 remains authoritative for the artifact.
      }),
  );
}

function scheduleArtifactCleanup(currentKey: string): void {
  const prefix = currentKey.slice(0, currentKey.lastIndexOf("/") + 1);
  waitUntil(
    (async () => {
      let cursor: string | undefined;
      do {
        const page = await env.blobs.list({ prefix, cursor, limit: 1000 });
        const cutoff = Date.now() - CLEANUP_GRACE_MS;
        const stale = page.objects
          .filter((object) => object.key !== currentKey && object.uploaded.getTime() < cutoff)
          .map((object) => object.key);
        for (let offset = 0; offset < stale.length; offset += 100) {
          await env.blobs.delete(stale.slice(offset, offset + 100));
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    })().catch(() => {
      // Old derived objects only affect storage use; never fail the fresh response.
    }),
  );
}

function artifactKey(appConfigId: string, dependencyHash: string): string {
  return `app-configs/v1/${appConfigId}/${dependencyHash}.yaml`;
}

function cacheKey(key: string, visibility: AppConfigCacheVisibility): Request {
  const url = new URL(env.PUBLIC_ORIGIN);
  url.pathname = `/__v2relay_cache__/${visibility}/v1/${key}`;
  url.search = "";
  url.hash = "";
  return new Request(url.toString(), { method: "GET" });
}

function remainingSeconds(expiresAt: string | null): number {
  if (!expiresAt) return IMMUTABLE_CACHE_SECONDS;
  return Math.max(1, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
}

function isExpired(expiresAt: string | null): boolean {
  return expiresAt !== null && Date.parse(expiresAt) <= Date.now();
}
