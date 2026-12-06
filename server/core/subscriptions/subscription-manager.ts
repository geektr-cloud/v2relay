import { waitUntil } from "cloudflare:workers";
import { NIL, v5 as uuidv5 } from "uuid";
import { HttpErr } from "@geektr.cloud/acrux-server";
import {
  CACHE_MANIFEST_VERSION,
  cacher,
  cacheKeys,
  readCacheManifest,
  readVersionedCacheBody,
  sha256Hex,
  writeVersionedCache,
  type VersionedCacheManifest,
} from "@server/cache";
import { isStructuredContentType, sniffContentType } from "@server/utils/sniff-content-type";
import { fetchBounded, upstreamErrorCategory, UpstreamError } from "@server/utils/bounded-fetch";
import { fromNodelist, fromYaml, type Protocol } from "@server/pkgs/protocols";
import { batchUpdate } from "@server/core/nodes/batch-update";
import type { Node } from "@server/core/nodes/schema";
import type { JsonValue } from "@server/schema";
import { dnsResolve } from "@server/utils/dns-resolve";
import { createNotices } from "../system-notices/create-notices";
import { tagMatcher } from "../tags/tag-matcher";
import type { AggregatedSubscription, SubscriptionCacheStatus } from "./schema";
import { getProviderHooks } from "./provider-hooks";

/** uuid v5 namespace for deterministic node ids (derived once from NIL UUID) */
const uuidNodeNS = uuidv5("nodes", NIL);

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36";

export const MAX_SUBSCRIPTION_BYTES = 16 * 1024 * 1024;

/** Well-known public DNS / placeholder IPs that providers sometimes use as bogus node addresses. */
const IGNORED_IPS = new Set([
  "0.0.0.0",
  "127.0.0.1",
  "1.1.1.1",
  "1.0.0.1",
  "8.8.8.8",
  "8.8.4.4",
  "9.9.9.9",
  "223.5.5.5",
  "223.6.6.6",
  "114.114.114.114",
  "114.114.115.115",
  "119.29.29.29",
  "180.76.76.76",
]);

type SubscriptionManifest = VersionedCacheManifest<SubscriptionCacheStatus>;
type SubscriptionSnapshot = { body: ArrayBuffer; cacheStatus: SubscriptionCacheStatus };
type RefreshResult = { response: Response; cacheStatus: SubscriptionCacheStatus };

const refreshSubscriptions = cacher<{ key: string; load: () => Promise<SubscriptionSnapshot> }, SubscriptionSnapshot>(
  (options) => options.key,
  (options) => options.load(),
);

function createRefreshResult(snapshot: SubscriptionSnapshot): RefreshResult {
  const { body, cacheStatus } = snapshot;
  const response = new Response(body, {
    status: 200,
    headers: {
      "content-type": cacheStatus.contentType,
      "content-length": String(cacheStatus.size),
    },
  });
  return { response, cacheStatus };
}

export class SubscriptionManager {
  readonly id: string;
  readonly urls: string[];
  readonly syncTags: boolean;
  readonly price: number;

  constructor(readonly sub: AggregatedSubscription) {
    this.id = sub.id;
    this.urls = sub.urls;
    this.syncTags = sub.provider.syncTags;
    this.price = sub.price;
  }

  async get(options: { forceReload?: boolean } = {}): Promise<RefreshResult> {
    if (!options.forceReload) {
      const cached = await this.readCached();
      if (cached) return cached;
    }

    if (this.urls.length === 0) {
      // 无 url：禁用同步。已有缓存可由 forceReload=false 命中（上方已处理），
      // 否则只能等手动 PUT /content。
      throw HttpErr(400, "Subscription has no urls; sync disabled");
    }

    return this.refresh();
  }

  private async refresh(): Promise<RefreshResult> {
    const snapshot = await refreshSubscriptions({
      key: JSON.stringify({ id: this.id, urls: this.urls }),
      load: async () => {
        const upstream = await this.fetchFirstWorking();
        if (!upstream) throw HttpErr(500, "All subscription URLs failed or returned unrecognized content");
        return this.write(upstream.body, upstream.contentType, upstream.url);
      },
    });
    return createRefreshResult(snapshot);
  }

  /**
   * 直接以传入内容覆盖缓存（用户手动上传场景）
   */
  async put(body: ArrayBuffer | string, contentType: string = "text/plain; charset=utf-8"): Promise<RefreshResult> {
    const buffer = toArrayBuffer(body);
    if (buffer.byteLength > MAX_SUBSCRIPTION_BYTES) {
      throw HttpErr(413, `Subscription content exceeds ${MAX_SUBSCRIPTION_BYTES} bytes`);
    }
    return createRefreshResult(await this.write(buffer, contentType, "manual:upload"));
  }

  private async readCached(): Promise<RefreshResult | null> {
    const manifest = await readCacheManifest<SubscriptionManifest>(cacheKeys.subscription.manifest(this.id));
    if (manifest?.version !== CACHE_MANIFEST_VERSION) return null;
    const body = await readVersionedCacheBody({
      namespace: "subscription",
      blobKey: cacheKeys.subscription.blob(manifest.contentHash),
      contentType: manifest.cacheStatus.contentType,
      manifest,
    });
    return body ? createRefreshResult({ body, cacheStatus: manifest.cacheStatus }) : null;
  }

  private async write(body: ArrayBuffer, contentType: string, sourceUrl: string): Promise<SubscriptionSnapshot> {
    await this.syncNodes(body, contentType);

    const cacheStatus: SubscriptionCacheStatus = {
      sourceUrl,
      size: body.byteLength,
      cachedAt: new Date().toISOString(),
      contentType,
    };
    const contentHash = await sha256Hex(body);
    const manifest: SubscriptionManifest = {
      version: CACHE_MANIFEST_VERSION,
      contentHash,
      cacheStatus,
      expiresAt: null,
    };
    await writeVersionedCache({
      body,
      contentType,
      manifestKey: cacheKeys.subscription.manifest(this.id),
      blobKey: cacheKeys.subscription.blob(contentHash),
      manifest,
    });

    return { body, cacheStatus };
  }

  /**
   * 按 content-type 从原始内容中提取协议节点，并整体替换该订阅在 Node 表里的记录。
   * 只处理 yaml / nodelist；json 与其他类型不动 Node 表。
   * 调用 batchUpdate 在 R2 写入之前完成，DB 写失败时整体抛错、R2 不会被覆盖。
   */
  private async syncNodes(body: ArrayBuffer, contentType: string): Promise<void> {
    const hook = getProviderHooks(this.sub.provider.name);

    const ct = contentType.toLowerCase();
    const diagnostics = new Set<string>();
    let protocols: Protocol[];
    let groupToProxy: Map<string, Set<string>> = new Map();

    if (ct.includes("nodelist")) {
      const result = fromNodelist(new TextDecoder().decode(body));
      protocols = result.protocols;
      for (const diagnostic of result.diagnostics) diagnostics.add(`subscription ${this.id}: ${diagnostic}`);
    } else if (ct.includes("yaml") || ct.includes("yml")) {
      const result = fromYaml(new TextDecoder().decode(body));
      protocols = result.protocols;
      groupToProxy = result.groupToProxy;
      for (const diagnostic of result.diagnostics) diagnostics.add(`subscription ${this.id}: ${diagnostic}`);
    } else {
      diagnostics.add(`subscription ${this.id}: reason=unrecognized-content-type`);
      this.scheduleNotices(diagnostics);
      return;
    }

    // Tag data is reloaded for every materialization; concurrent loads share one promise.
    await tagMatcher.ready();

    const nodeNameToTags = new Map<string, Set<string>>();
    if (this.syncTags) {
      for (const [groupIndex, [groupName, nodeNames]] of [...groupToProxy.entries()].entries()) {
        const tags = tagMatcher.match(groupName);
        if (tags.length === 0) {
          diagnostics.add(`subscription ${this.id}: groupIndex=${groupIndex}; reason=unrecognized-group`);
          continue;
        }

        for (const nodeName of nodeNames) {
          const set = nodeNameToTags.get(nodeName) ?? new Set<string>();
          for (const tag of tags) set.add(tag);
          nodeNameToTags.set(nodeName, set);
        }
      }
    }

    this.scheduleNotices(diagnostics);

    if (hook?.rewriteProtocols) protocols = hook.rewriteProtocols(this.sub, protocols);

    let nodes: Node[] = protocols.map((p) => {
      const { name, ip } = p.getServerInfo();
      const tagSet = new Set(nodeNameToTags.get(name) ?? []);
      for (const t of tagMatcher.match(name)) tagSet.add(t);
      // 从节点名提取倍率（"数字x" 或 "x数字"，如 "3x" / "1.5X"），无则默认 1
      const rateMatch = name.match(/(\d+(?:\.\d+)?)\s*[xX]|[xX]\s*(\d+(?:\.\d+)?)/);
      const rateRaw = rateMatch ? parseFloat(rateMatch[1] ?? rateMatch[2] ?? "1") : 1;
      const priceRate = Number.isFinite(rateRaw) && rateRaw >= 0 ? rateRaw : 1;
      const price = Math.round(this.price * priceRate * 100) / 100;
      return {
        id: uuidv5(`${this.id}\n${p.toUrl()}`, uuidNodeNS),
        subscriptionId: this.id,
        appConfigId: null,
        tags: Array.from(tagSet),
        protocol: p.protocol,
        name,
        remark: "",
        ip,
        priceRate,
        price,
        // Protocol.toClash() returns JSON-safe objects; keep the shared Protocol interface unchanged.
        connInfo: (p.toClash() ?? {}) as Record<string, JsonValue>,
      };
    });

    const resolvedIps = await dnsResolve(
      nodes.map((n) => n.ip),
      { subscriptionId: this.id },
    );
    nodes.forEach((n) => {
      n.ip = resolvedIps.get(n.ip) ?? n.ip;
    });

    nodes = nodes.filter((node) => !IGNORED_IPS.has(node.ip));
    if (hook?.rewriteNodes) nodes = hook.rewriteNodes(this.sub, nodes);

    // Provider hooks can produce the final node shape. Deduplicate globally by
    // the final deterministic ID while retaining the first surviving node.
    const seenNodeIds = new Set<string>();
    nodes = nodes.filter((node) => {
      if (IGNORED_IPS.has(node.ip) || seenNodeIds.has(node.id)) return false;
      seenNodeIds.add(node.id);
      return true;
    });

    await batchUpdate(this.id, nodes);
  }

  private scheduleNotices(diagnostics: Set<string>): void {
    if (diagnostics.size === 0) return;
    waitUntil(
      createNotices(diagnostics).catch(() =>
        console.error("subscription.notice.write.failed", {
          subscriptionId: this.id,
          category: "notice-write-failed",
        }),
      ),
    );
  }

  private async fetchFirstWorking(): Promise<{ url: string; body: ArrayBuffer; contentType: string } | null> {
    for (const [urlIndex, url] of this.urls.entries()) {
      let upstream: Awaited<ReturnType<typeof fetchBounded>>;
      try {
        upstream = await fetchBounded(url, {
          maxBytes: MAX_SUBSCRIPTION_BYTES,
          headers: { "user-agent": USER_AGENT },
        });
      } catch (error) {
        console.error("subscription.upstream.failed", {
          subscriptionId: this.id,
          urlIndex,
          category: upstreamErrorCategory(error),
          ...(error instanceof UpstreamError && error.status !== undefined ? { status: error.status } : {}),
        });
        continue;
      }

      const basename = new URL(url).pathname.split("/").pop() ?? "";
      try {
        const sniffed = await sniffContentType(upstream.body, basename);
        if (!isStructuredContentType(sniffed.type)) {
          console.warn("subscription.upstream.skipped", {
            subscriptionId: this.id,
            urlIndex,
            category: "unrecognized-content",
          });
          continue;
        }
        return { url, body: toArrayBuffer(sniffed.content), contentType: sniffed.type };
      } catch {
        console.warn("subscription.upstream.skipped", {
          subscriptionId: this.id,
          urlIndex,
          category: "content-sniff-failed",
        });
      }
    }
    return null;
  }
}

function toArrayBuffer(input: string | ArrayBuffer): ArrayBuffer {
  if (typeof input !== "string") return input;
  const enc = new TextEncoder().encode(input);
  return enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength) as ArrayBuffer;
}
