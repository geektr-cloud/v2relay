import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Node } from "@server/core/nodes/schema";
import type { Protocol } from "@server/pkgs/protocols";
import type { AggregatedSubscription, SubscriptionCacheStatus } from "./schema";
import type { NodesHook, ProtocalHook } from "./provider-hooks/types";
import { CACHE_MANIFEST_VERSION, cacheKeys, sha256Hex } from "@server/cache";
import { MAX_SUBSCRIPTION_BYTES, SubscriptionManager } from "./subscription-manager";

const local = vi.hoisted(() => {
  type Entry = { value: ArrayBuffer | string };
  const entries = new Map<string, Entry>();
  const cacheEntries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const get = vi.fn(async (key: string) => {
    const entry = entries.get(key);
    if (!entry) return null;
    return {
      text: async () => (typeof entry.value === "string" ? entry.value : new TextDecoder().decode(entry.value)),
      arrayBuffer: async () =>
        typeof entry.value === "string" ? (new TextEncoder().encode(entry.value).buffer as ArrayBuffer) : entry.value,
    };
  });
  const put = vi.fn(async (key: string, value: ArrayBuffer | string) => {
    entries.set(key, { value });
  });
  const cacheMatch = vi.fn(async (request: Request) => cacheEntries.get(request.url)?.clone());
  const cachePut = vi.fn(async (request: Request, response: Response) => {
    cacheEntries.set(request.url, response.clone());
  });
  const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
  const batchUpdate = vi.fn<(subscriptionId: string, nodes: Node[]) => Promise<void>>();
  const createNotices = vi.fn<(notices: Set<string>) => Promise<void>>();
  const dnsResolve = vi.fn<(domains: string[]) => Promise<Map<string, string>>>();
  const ready = vi.fn<() => Promise<void>>();
  const match = vi.fn<(text: string) => string[]>();
  const getProviderHooks =
    vi.fn<(name: string) => { name: string; rewriteProtocols?: ProtocalHook; rewriteNodes?: NodesHook } | undefined>();
  return {
    entries,
    cacheEntries,
    pending,
    get,
    put,
    cacheMatch,
    cachePut,
    waitUntil,
    batchUpdate,
    createNotices,
    dnsResolve,
    ready,
    match,
    getProviderHooks,
  };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    PUBLIC_ORIGIN: "https://v2relay.test",
    r2: { get: local.get, put: local.put },
  },
  waitUntil: local.waitUntil,
}));
vi.stubGlobal("caches", { default: { match: local.cacheMatch, put: local.cachePut } });
vi.mock("@server/core/nodes/batch-update", () => ({ batchUpdate: local.batchUpdate }));
vi.mock("../system-notices/create-notices", () => ({ createNotices: local.createNotices }));
vi.mock("@server/utils/dns-resolve", () => ({ dnsResolve: local.dnsResolve }));
vi.mock("../tags/tag-matcher", () => ({ tagMatcher: { ready: local.ready, match: local.match } }));
vi.mock("./provider-hooks", () => ({ getProviderHooks: local.getProviderHooks }));

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

const subscriptionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const providerId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const upstreamUrl = "https://example.com/subscription.yaml";
const manifestKey = cacheKeys.subscription.manifest(subscriptionId);

async function seedCached(bodyText: string, cacheStatus: SubscriptionCacheStatus): Promise<void> {
  const body = new TextEncoder().encode(bodyText).buffer as ArrayBuffer;
  const contentHash = await sha256Hex(body);
  local.entries.set(cacheKeys.subscription.blob(contentHash), { value: body });
  local.entries.set(manifestKey, {
    value: JSON.stringify({ version: CACHE_MANIFEST_VERSION, contentHash, cacheStatus, expiresAt: null }),
  });
}

function subscription(overrides: { urls?: string[]; syncTags?: boolean } = {}): AggregatedSubscription {
  return {
    id: subscriptionId,
    providerId,
    name: "Test subscription",
    remark: "",
    urls: overrides.urls ?? [upstreamUrl],
    enabled: true,
    price: 10,
    createdAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
    provider: { id: providerId, name: "Test Provider", url: "", syncTags: overrides.syncTags ?? true },
  };
}

const singleNodeYaml = `
proxies:
  - name: remote-node
    type: ss
    server: remote.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pw
`;

beforeEach(() => {
  local.entries.clear();
  local.cacheEntries.clear();
  local.pending.length = 0;

  local.get.mockClear();
  local.put.mockClear();
  local.cacheMatch.mockReset().mockImplementation(async (request) => local.cacheEntries.get(request.url)?.clone());
  local.cachePut.mockReset().mockImplementation(async (request, response) => {
    local.cacheEntries.set(request.url, response.clone());
  });
  local.waitUntil.mockReset().mockImplementation((promise) => {
    local.pending.push(promise);
  });
  local.batchUpdate.mockReset().mockResolvedValue(undefined);
  local.createNotices.mockReset().mockResolvedValue(undefined);
  local.dnsResolve.mockReset().mockResolvedValue(new Map());
  local.ready.mockReset().mockResolvedValue(undefined);
  local.match.mockReset().mockReturnValue([]);
  local.getProviderHooks.mockReset().mockReturnValue(undefined);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SubscriptionManager materialization", () => {
  it("combines diagnostics and preserves hooks, stable IDs, DNS fallback and IP filtering", async () => {
    const yaml = `
proxies:
  - name: duplicate-first
    type: ss
    server: resolve.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pw
  - name: duplicate-second
    type: ss
    server: resolve.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pw
  - name: fallback-node
    type: ss
    server: fallback.example.com
    port: 8389
    cipher: aes-256-gcm
    password: pw
  - name: ignored-node
    type: ss
    server: 1.1.1.1
    port: 8390
    cipher: aes-256-gcm
    password: pw
  - name: broken-node
    type: trojan
    server: broken.example.com
    port: 443
    password: pw
proxy-groups:
  - name: Known Group
    type: select
    proxies: [duplicate-first, duplicate-second, fallback-node, ignored-node]
  - name: Unknown Group
    type: select
    proxies: [fallback-node]
`;
    const rewriteProtocols = vi.fn<ProtocalHook>((_subscription, protocols) => protocols);
    const rewriteNodes = vi.fn<NodesHook>((_subscription, nodes) =>
      nodes.map((node) => ({ ...node, remark: "rewritten by provider" })),
    );
    local.getProviderHooks.mockReturnValue({ name: "Test Provider", rewriteProtocols, rewriteNodes });
    local.dnsResolve.mockResolvedValue(new Map([["resolve.example.com", "203.0.113.10"]]));
    local.match.mockImplementation((text) => {
      if (text === "Known Group") return ["Group Tag"];
      if (text === "duplicate-first" || text === "duplicate-second" || text === "fallback-node") {
        return ["Name Tag"];
      }
      return [];
    });

    const manager = new SubscriptionManager(subscription());
    await manager.put(yaml, "application/yaml");
    await manager.put(yaml, "application/yaml");

    const firstNodes = local.batchUpdate.mock.calls[0]?.[1];
    const secondNodes = local.batchUpdate.mock.calls[1]?.[1];
    if (!firstNodes || !secondNodes) throw new Error("expected two materialization batches");

    expect(firstNodes.map((node) => node.name)).toEqual(["duplicate-first", "duplicate-second", "fallback-node"]);
    expect(firstNodes.map((node) => node.ip)).toEqual(["203.0.113.10", "203.0.113.10", "fallback.example.com"]);
    expect(firstNodes.map((node) => node.id)).toEqual(secondNodes.map((node) => node.id));
    for (const node of firstNodes) {
      expect(node.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(node.remark).toBe("rewritten by provider");
      expect(node.appConfigId).toBeNull();
      expect(node.tags).toEqual(expect.arrayContaining(["Group Tag", "Name Tag"]));
    }
    expect(local.ready).toHaveBeenCalledTimes(2);
    expect(rewriteProtocols).toHaveBeenCalledTimes(2);
    expect(rewriteProtocols.mock.calls[0]?.[1].map((protocol: Protocol) => protocol.name)).toEqual([
      "duplicate-first",
      "duplicate-second",
      "fallback-node",
      "ignored-node",
    ]);
    expect(rewriteNodes).toHaveBeenCalledTimes(2);
    expect(local.createNotices).toHaveBeenCalledTimes(2);
    expect(local.createNotices.mock.calls[0]?.[0]).toEqual(
      new Set([
        `subscription ${subscriptionId}: Failed to parse proxy: index=4; protocol=trojan; reason=unsupported-protocol-type`,
        `subscription ${subscriptionId}: groupIndex=1; reason=unrecognized-group`,
      ]),
    );
    expect(local.waitUntil).toHaveBeenCalledTimes(2);
    expect(local.put).toHaveBeenCalledTimes(4);
  });

  it("does not overwrite R2 when the D1 replacement fails", async () => {
    const oldBody = "old cached body";
    const oldMetadata = {
      sourceUrl: "old",
      size: new TextEncoder().encode(oldBody).byteLength,
      cachedAt: "2026-12-03T00:00:00.000Z",
      contentType: "text/plain",
    };
    await seedCached(oldBody, oldMetadata);
    const oldEntries = new Map(local.entries);
    local.put.mockClear();
    local.batchUpdate.mockRejectedValueOnce(new Error("D1 failed"));

    const manager = new SubscriptionManager(subscription());
    await expect(manager.put(singleNodeYaml, "application/yaml")).rejects.toThrow("D1 failed");

    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries).toEqual(oldEntries);
  });

  it("keeps unrecognized content diagnostics at the materialization boundary", async () => {
    const manager = new SubscriptionManager(subscription());
    const result = await manager.put("plain text", "text/plain; charset=utf-8");

    expect(await result.response.text()).toBe("plain text");
    expect(local.batchUpdate).not.toHaveBeenCalled();
    expect(local.ready).not.toHaveBeenCalled();
    expect(local.createNotices).toHaveBeenCalledWith(
      new Set([`subscription ${subscriptionId}: reason=unrecognized-content-type`]),
    );
    expect(local.waitUntil).toHaveBeenCalledOnce();
    expect(local.put).toHaveBeenCalledTimes(2);
  });

  it("uses the same D1-before-R2 write path for remote get", async () => {
    fetchMock.mockResolvedValue(new Response(singleNodeYaml, { status: 200 }));

    const manager = new SubscriptionManager(subscription());
    const result = await manager.get({ forceReload: true });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(local.batchUpdate).toHaveBeenCalledOnce();
    expect(local.put).toHaveBeenCalledTimes(2);
    expect(local.batchUpdate.mock.invocationCallOrder[0]).toBeLessThan(local.put.mock.invocationCallOrder[0]!);
    expect(result.cacheStatus).toMatchObject({ sourceUrl: upstreamUrl, contentType: "application/yaml" });
    const storedManifest = JSON.parse(String(local.entries.get(manifestKey)?.value));
    expect(storedManifest.cacheStatus).toEqual(result.cacheStatus);
    expect(storedManifest.expiresAt).toBeNull();
    expect(result.response.headers.get("etag")).toBeNull();
  });

  it("deduplicates final deterministic IDs globally and preserves the first surviving node", async () => {
    const yaml = `
proxies:
  - name: duplicate
    type: ss
    server: duplicate.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pw
  - name: middle
    type: ss
    server: middle.example.com
    port: 8389
    cipher: aes-256-gcm
    password: pw
  - name: duplicate
    type: ss
    server: duplicate.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pw
  - name: ignored
    type: ss
    server: 1.1.1.1
    port: 8390
    cipher: aes-256-gcm
    password: pw
  - name: duplicate
    type: ss
    server: duplicate.example.com
    port: 8388
    cipher: aes-256-gcm
    password: pw
`;
    let duplicateOccurrence = 0;
    local.getProviderHooks.mockReturnValue({
      name: "Test Provider",
      rewriteNodes: (_subscription, nodes) =>
        nodes.map((node) =>
          node.name === "duplicate" ? { ...node, remark: `occurrence-${++duplicateOccurrence}` } : node,
        ),
    });

    await new SubscriptionManager(subscription()).put(yaml, "application/yaml");

    const nodes = local.batchUpdate.mock.calls[0]?.[1];
    expect(nodes?.map((node) => node.name)).toEqual(["duplicate", "middle"]);
    expect(nodes?.[0]?.remark).toBe("occurrence-1");
    expect(nodes?.[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects manual content over 16MiB before D1 or R2 writes", async () => {
    const manager = new SubscriptionManager(subscription());

    await expect(manager.put(new ArrayBuffer(MAX_SUBSCRIPTION_BYTES + 1), "application/yaml")).rejects.toThrow(
      "Subscription content exceeds 16777216 bytes",
    );

    expect(local.batchUpdate).not.toHaveBeenCalled();
    expect(local.put).not.toHaveBeenCalled();
  });

  it("coalesces cache-miss refreshes and cleans a failed singleflight", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    let resolveFetch: ((response: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const manager = new SubscriptionManager(subscription());

    const first = manager.get();
    const second = manager.get();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    resolveFetch?.(new Response(singleNodeYaml));
    const results = await Promise.all([first, second]);
    expect(await Promise.all(results.map((result) => result.response.text()))).toEqual([
      singleNodeYaml,
      singleNodeYaml,
    ]);
    expect(local.batchUpdate).toHaveBeenCalledOnce();
    expect(local.put).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(new Response("secret failure body", { status: 503 }));
    await expect(manager.get({ forceReload: true })).rejects.toThrow("All subscription URLs failed");
    expect(local.put).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledWith("subscription.upstream.failed", {
      subscriptionId,
      urlIndex: 0,
      category: "http-status",
      status: 503,
    });

    fetchMock.mockResolvedValueOnce(new Response(singleNodeYaml));
    await manager.get({ forceReload: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(local.put).toHaveBeenCalledTimes(4);
  });

  it("cancels an oversized streaming upstream and keeps sensitive URL and errors out of logs", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveUrl = "https://user:password@example.com/subscription.yaml?access_token=super-secret#fragment";
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_SUBSCRIPTION_BYTES + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    fetchMock.mockResolvedValue(new Response(body));

    await expect(
      new SubscriptionManager(subscription({ urls: [sensitiveUrl] })).get({ forceReload: true }),
    ).rejects.toThrow("All subscription URLs failed");

    expect(cancelled).toBe(true);
    expect(local.batchUpdate).not.toHaveBeenCalled();
    expect(local.put).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith("subscription.upstream.failed", {
      subscriptionId,
      urlIndex: 0,
      category: "body-too-large",
    });
    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).not.toContain(sensitiveUrl);
    expect(logged).not.toContain("password");
    expect(logged).not.toContain("super-secret");
  });

  it("times out an upstream after 30 seconds without exposing the abort error", async () => {
    vi.useFakeTimers();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("sensitive abort detail")));
        }),
    );

    const pending = new SubscriptionManager(subscription()).get({ forceReload: true });
    const assertion = expect(pending).rejects.toThrow("All subscription URLs failed");
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;

    expect(local.put).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith("subscription.upstream.failed", {
      subscriptionId,
      urlIndex: 0,
      category: "timeout",
    });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("sensitive abort detail");
  });

  it("preserves manual snapshots without URLs and falls back to R2 when Cache API fails", async () => {
    const body = "manual snapshot";
    await seedCached(body, {
      sourceUrl: "manual:upload",
      size: new TextEncoder().encode(body).byteLength,
      cachedAt: "2026-12-03T00:00:00.000Z",
      contentType: "text/plain; charset=utf-8",
    });
    local.cacheMatch.mockRejectedValueOnce(new Error("cache unavailable"));
    local.cachePut.mockRejectedValueOnce(new Error("cache read only"));
    const manager = new SubscriptionManager(subscription({ urls: [] }));

    const first = await manager.get();
    const second = await manager.get();

    expect(await first.response.text()).toBe(body);
    expect(await second.response.text()).toBe(body);
    expect(first.response.headers.get("etag")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(local.get).toHaveBeenCalledWith(cacheKeys.subscription.blob(await sha256Hex(body)));
    await Promise.all(local.pending);
    await expect(manager.get({ forceReload: true })).rejects.toThrow("Subscription has no urls; sync disabled");
  });
});
