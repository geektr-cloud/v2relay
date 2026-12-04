import { env } from "cloudflare:workers";
import { HttpErr } from "@acrux/server";
import { RuleCollection } from "@server/pkgs/rules";
import {
  fetchBounded,
  upstreamErrorCategory,
  UpstreamError,
  type UpstreamErrorCategory,
} from "@server/utils/bounded-fetch";
import { parsedRules, type ParsedRules, type RulesetCacheStatus } from "./schema";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36";

export const MAX_RULESET_BYTES = 8 * 1024 * 1024;

export type RulesetFailureCause = UpstreamErrorCategory | "kv-read-failed" | "invalid-json" | "schema-mismatch";

export type ParsedCacheStatus = {
  cachedAt: string;
  sourceFingerprint: string;
  counts: { classical: number; domain: number; ipcidr: number };
};

export type ParsedCollectionResult =
  | {
      ok: true;
      collection: RuleCollection;
      parsedCopy:
        { status: "hit" } | { status: "miss"; cacheStatus: RulesetCacheStatus; parsedStatus: ParsedCacheStatus };
    }
  | {
      ok: false;
      diagnostic: {
        rulesetId: string;
        reason: "unavailable" | "corrupt-parsed-copy";
        cause: RulesetFailureCause | "refresh-failed";
      };
    };

const kvKey = (id: string): string => `ruleset:${id}`;
const parsedKey = (id: string): string => `ruleset-parsed:${id}`;

type RulesetRef = { id: string; url: string; rules: string };
type StoredRulesetCacheStatus = RulesetCacheStatus & { sourceFingerprint?: string };
type RefreshResult = { response: Response; cacheStatus: RulesetCacheStatus };

const refreshes = new Map<string, Promise<RefreshResult>>();

export async function rulesetSourceFingerprint(ref: Pick<RulesetRef, "url" | "rules">): Promise<string> {
  const source = new TextEncoder().encode(JSON.stringify({ url: ref.url, rules: ref.rules }));
  const digest = await crypto.subtle.digest("SHA-256", source);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function rulesetErrorDiagnostic(error: unknown): {
  category: RulesetFailureCause | "refresh-failed";
  status?: number;
} {
  const category = upstreamErrorCategory(error);
  return error instanceof UpstreamError && error.status !== undefined
    ? { category, status: error.status }
    : { category };
}

export class RulesetManager {
  readonly id: string;
  readonly url: string;
  readonly rules: string;

  constructor(ref: RulesetRef);
  constructor(id: string, url: string, rules?: string);
  constructor(idOrRef: string | RulesetRef, url?: string, rules?: string) {
    if (typeof idOrRef === "string") {
      this.id = idOrRef;
      this.url = url ?? "";
      this.rules = rules ?? "";
    } else {
      this.id = idOrRef.id;
      this.url = idOrRef.url;
      this.rules = idOrRef.rules;
    }
  }

  private get inline(): boolean {
    return this.rules !== "";
  }

  async get(options: { maxAge?: number } = {}): Promise<RefreshResult> {
    if (this.inline) return this.buildInline();

    const cached = this.url && options.maxAge !== undefined && options.maxAge <= 0 ? null : await this.readCached();
    if (cached && RulesetManager.isFresh(cached.cacheStatus.cachedAt, options.maxAge)) return cached;

    if (!this.url) {
      if (cached) return cached; // 无法重新拉取时回退到（可能已过期的）缓存
      throw HttpErr(400, "Ruleset has neither url nor rules");
    }

    return this.refresh();
  }

  private async refresh(): Promise<RefreshResult> {
    const existing = refreshes.get(this.id);
    if (existing) return existing;

    const pending = (async () => {
      const upstream = await this.fetchUpstream();
      return this.write(upstream.body, upstream.contentType, this.url);
    })();
    refreshes.set(this.id, pending);

    try {
      return await pending;
    } finally {
      if (refreshes.get(this.id) === pending) refreshes.delete(this.id);
    }
  }

  /**
   * 缓存是否“足够新”以跳过上游重新拉取。
   *   maxAge undefined → 永远复用缓存
   *   maxAge <= 0      → 永不复用（强制刷新）
   *   否则             → 缓存年龄 < maxAge 秒才复用
   */
  private static isFresh(cachedAt: string, maxAge?: number): boolean {
    if (maxAge === undefined) return true;
    if (maxAge <= 0) return false;
    const ageSec = (Date.now() - new Date(cachedAt).getTime()) / 1000;
    return ageSec < maxAge;
  }

  /**
   * 拉取（受 maxAge 约束）→ 解析归类 → 把 `{classical,domain,ipcidr}` 副本写入 KV。
   * 返回归类结果（含 {@link RuleCollection}）及两个缓存状态。
   */
  async getParsed(options: { maxAge?: number } = {}): Promise<{
    parsed: ParsedRules;
    collection: RuleCollection;
    cacheStatus: RulesetCacheStatus;
    parsedStatus: ParsedCacheStatus;
  }> {
    const { response, cacheStatus } = await this.get(options);
    const text = await response.text();
    const collection = RuleCollection.fromRuleList(text);
    const parsed = collection.toGroups();

    const parsedStatus: ParsedCacheStatus = {
      cachedAt: new Date().toISOString(),
      sourceFingerprint: await rulesetSourceFingerprint(this),
      counts: {
        classical: parsed.classical.length,
        domain: parsed.domain.length,
        ipcidr: parsed.ipcidr.length,
      },
    };

    await env.kv.put(parsedKey(this.id), collection.toJSON(), {
      metadata: parsedStatus,
      expirationTtl: 86400,
    });

    return { parsed, collection, cacheStatus, parsedStatus };
  }

  /**
   * 读取已存的 parsed 副本（rule-providers 形态）。
   * KV 命中且来源指纹一致则直接反序列化（不打上游）；未命中或来源变化才即时计算并写回。
   * 订阅生成走这条路——“取 parsed 的结果”，新鲜度由全局 pull 维护。
   */
  async getParsedCollection(): Promise<ParsedCollectionResult> {
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    let stored: { value: string | null; metadata: ParsedCacheStatus | null };
    try {
      stored = await env.kv.getWithMetadata<ParsedCacheStatus>(parsedKey(this.id), { type: "text" });
    } catch {
      return this.parsedFailure("unavailable", "kv-read-failed");
    }

    if (stored.value && stored.metadata?.sourceFingerprint === sourceFingerprint) {
      try {
        const document: unknown = JSON.parse(stored.value);
        if (!parsedRules.safeParse(document).success) {
          return this.parsedFailure("corrupt-parsed-copy", "schema-mismatch");
        }
        return {
          ok: true,
          collection: RuleCollection.fromJson(stored.value),
          parsedCopy: { status: "hit" },
        };
      } catch (error) {
        if (error instanceof SyntaxError) return this.parsedFailure("corrupt-parsed-copy", "invalid-json");
        return this.parsedFailure("corrupt-parsed-copy", "schema-mismatch");
      }
    }

    try {
      const { collection, cacheStatus, parsedStatus } = await this.getParsed();
      return { ok: true, collection, parsedCopy: { status: "miss", cacheStatus, parsedStatus } };
    } catch (error) {
      return this.parsedFailure("unavailable", rulesetErrorDiagnostic(error).category);
    }
  }

  private parsedFailure(
    reason: "unavailable" | "corrupt-parsed-copy",
    cause: RulesetFailureCause | "refresh-failed",
  ): ParsedCollectionResult {
    return { ok: false, diagnostic: { rulesetId: this.id, reason, cause } };
  }

  private buildInline(): RefreshResult {
    const body = new TextEncoder().encode(this.rules).buffer as ArrayBuffer;
    const contentType = "text/plain; charset=utf-8";
    const cacheStatus: RulesetCacheStatus = {
      sourceUrl: "inline",
      size: body.byteLength,
      cachedAt: new Date().toISOString(),
      contentType,
    };
    const response = new Response(body, {
      headers: {
        "content-type": contentType,
        "content-length": String(body.byteLength),
      },
    });
    return { response, cacheStatus };
  }

  private async readCached(): Promise<RefreshResult | null> {
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    const { value, metadata } = await env.kv.getWithMetadata<StoredRulesetCacheStatus>(kvKey(this.id), {
      type: "arrayBuffer",
    });
    if (!value || !metadata) return null;

    // New entries carry an exact source fingerprint. Legacy entries can only be
    // reused when their stored URL still identifies the same remote source.
    if (metadata.sourceFingerprint) {
      if (metadata.sourceFingerprint !== sourceFingerprint) return null;
    } else if (metadata.sourceUrl !== this.url) {
      return null;
    }

    const response = new Response(value, {
      headers: {
        "content-type": metadata.contentType,
        "content-length": String(metadata.size),
      },
    });
    return { response, cacheStatus: metadata };
  }

  private async write(body: ArrayBuffer, contentType: string, sourceUrl: string): Promise<RefreshResult> {
    const status: StoredRulesetCacheStatus = {
      sourceUrl,
      sourceFingerprint: await rulesetSourceFingerprint(this),
      size: body.byteLength,
      cachedAt: new Date().toISOString(),
      contentType,
    };

    // Any upstream refresh, including an explicit maxAge=0 refresh, invalidates
    // the independent parsed snapshot before replacing the raw snapshot.
    await env.kv.delete(parsedKey(this.id));
    await env.kv.put(kvKey(this.id), body, { metadata: status, expirationTtl: 86400 });

    const response = new Response(body, {
      headers: {
        "content-type": contentType,
        "content-length": String(body.byteLength),
      },
    });
    return { response, cacheStatus: status };
  }

  private async fetchUpstream(): Promise<{ body: ArrayBuffer; contentType: string }> {
    let url = this.url;
    if (env.GITHUB_PROXY && url.includes("github")) {
      url = `${env.GITHUB_PROXY}${url}`;
    }

    return fetchBounded(url, {
      maxBytes: MAX_RULESET_BYTES,
      headers: { "user-agent": USER_AGENT },
    });
  }
}
