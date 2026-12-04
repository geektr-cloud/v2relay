import { env } from "cloudflare:workers";
import { HttpErr } from "@acrux/server";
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

const kvKey = (id: string): string => `static-file:${id}`;

const refreshes = new Map<string, Promise<StaticFileSnapshot>>();

type StaticFileRef = { id: string; url: string; expire: number };

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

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

  private async refresh(): Promise<RefreshResult> {
    const existing = refreshes.get(this.id);
    if (existing) return createRefreshResult(await existing);

    const pending = (async () => {
      const upstream = await this.fetchUpstream();
      return this.write(upstream.body, upstream.contentType);
    })();
    refreshes.set(this.id, pending);

    try {
      return createRefreshResult(await pending);
    } finally {
      if (refreshes.get(this.id) === pending) refreshes.delete(this.id);
    }
  }

  private async readCached(): Promise<RefreshResult | null> {
    const { value, metadata } = await env.kv.getWithMetadata<StaticFileCacheStatus>(kvKey(this.id), {
      type: "arrayBuffer",
    });
    if (!value || !metadata) return null;
    return createRefreshResult({ body: value, cacheStatus: metadata });
  }

  private async write(body: ArrayBuffer, contentType: string): Promise<StaticFileSnapshot> {
    const cacheStatus: StaticFileCacheStatus = {
      sourceUrl: this.url,
      size: body.byteLength,
      cachedAt: new Date().toISOString(),
      contentType,
      sha256: await sha256Hex(body),
    };

    await env.kv.put(kvKey(this.id), body, { metadata: cacheStatus, expirationTtl: this.expire });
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
