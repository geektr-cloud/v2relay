import { env } from "cloudflare:workers";
import { HttpErr } from "@geektr.cloud/acrux-server";
import { cacher, internalCacheRequest, matchInternalCache, putInternalCache, sha256Hex } from "@server/cache";
import { fetchBounded } from "@server/utils/bounded-fetch";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36";

export const MAX_STATIC_FILE_BYTES = 32 * 1024 * 1024;

export type StaticFileCacheStatus = {
  sourceUrl: string;
  size: number;
  cachedAt: string;
  contentType: string;
  sha256: string;
};

type RefreshResult = { response: Response; cacheStatus: StaticFileCacheStatus };
type StaticFileSnapshot = { body: ArrayBuffer; cacheStatus: StaticFileCacheStatus };
type StaticFileRef = { id: string; url: string; expire: number };
type InternalStaticFileMetadata = { cacheStatus: StaticFileCacheStatus; expiresAt: string };

const refreshStaticFiles = cacher<{ id: string; load: () => Promise<StaticFileSnapshot> }, StaticFileSnapshot>(
  (options) => options.id,
  (options) => options.load(),
);

function createRefreshResult(snapshot: StaticFileSnapshot): RefreshResult {
  const { body, cacheStatus } = snapshot;
  const response = new Response(body, {
    headers: {
      "content-type": cacheStatus.contentType,
      "content-length": String(cacheStatus.size),
      etag: `"${cacheStatus.sha256}"`,
    },
  });
  return { response, cacheStatus };
}

export class StaticFileManager {
  readonly id: string;
  readonly url: string;
  readonly expire: number;

  constructor(ref: StaticFileRef) {
    this.id = ref.id;
    this.url = ref.url;
    this.expire = ref.expire;
  }

  async get(options: { forceReload?: boolean } = {}): Promise<RefreshResult> {
    if (!options.forceReload) {
      const cached = await this.readCached();
      if (cached) return cached;
    }

    if (!this.url) throw HttpErr(400, "StaticFile has no url");

    return this.refresh();
  }

  private async cacheRequest(): Promise<Request> {
    return internalCacheRequest("static-file", await sha256Hex(this.id));
  }

  private async refresh(): Promise<RefreshResult> {
    const snapshot = await refreshStaticFiles({
      id: this.id,
      load: async () => {
        const upstream = await this.fetchUpstream();
        return this.write(upstream.body, upstream.contentType);
      },
    });
    return createRefreshResult(snapshot);
  }

  private async readCached(): Promise<RefreshResult | null> {
    const cached = await matchInternalCache(await this.cacheRequest());
    if (!cached) return null;

    try {
      const metadata = JSON.parse(
        decodeURIComponent(cached.headers.get("x-v2relay-static-file-cache") ?? "null"),
      ) as InternalStaticFileMetadata | null;
      if (
        !metadata ||
        !Number.isFinite(Date.parse(metadata.expiresAt)) ||
        Date.parse(metadata.expiresAt) <= Date.now() ||
        cached.headers.get("x-v2relay-content-hash") !== metadata.cacheStatus.sha256
      ) {
        return null;
      }
      const body = await cached.arrayBuffer();
      return createRefreshResult({ body, cacheStatus: metadata.cacheStatus });
    } catch {
      return null;
    }
  }

  private async write(body: ArrayBuffer, contentType: string): Promise<StaticFileSnapshot> {
    const cachedAt = new Date().toISOString();
    const cacheStatus: StaticFileCacheStatus = {
      sourceUrl: this.url,
      size: body.byteLength,
      cachedAt,
      contentType,
      sha256: await sha256Hex(body),
    };
    const metadata: InternalStaticFileMetadata = {
      cacheStatus,
      expiresAt: new Date(Date.parse(cachedAt) + this.expire * 1000).toISOString(),
    };
    const cachedResponse = new Response(body, {
      headers: {
        "content-type": contentType,
        "content-length": String(body.byteLength),
        "cache-control": `public, max-age=${this.expire}`,
        etag: `"${cacheStatus.sha256}"`,
        "x-v2relay-content-hash": cacheStatus.sha256,
        "x-v2relay-static-file-cache": encodeURIComponent(JSON.stringify(metadata)),
      },
    });

    // StaticFile has no R2/KV fallback. A failed overwrite must not suppress the fresh body.
    await putInternalCache(await this.cacheRequest(), cachedResponse);
    return { body, cacheStatus };
  }

  private async fetchUpstream(): Promise<{ body: ArrayBuffer; contentType: string }> {
    let url = this.url;
    if (env.GITHUB_PROXY && url.includes("github")) {
      url = `${env.GITHUB_PROXY}${url}`;
    }

    return fetchBounded(url, {
      maxBytes: MAX_STATIC_FILE_BYTES,
      headers: { "user-agent": USER_AGENT },
    });
  }
}
