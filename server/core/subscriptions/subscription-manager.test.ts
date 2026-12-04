import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Node } from "@server/core/nodes/schema";
import type { Protocol } from "@server/pkgs/protocols";
import type { AggregatedSubscription } from "./schema";
import type { NodesHook, ProtocalHook } from "./provider-hooks/types";
import { SubscriptionManager } from "./subscription-manager";

const local = vi.hoisted(() => {
  type Entry = { value: ArrayBuffer; metadata?: unknown };
  const entries = new Map<string, Entry>();
  const pending: Promise<unknown>[] = [];
  const getWithMetadata = vi.fn<
    (
      key: string,
      options: { type: string },
    ) => Promise<{
      value: ArrayBuffer | null;
      metadata: unknown | null;
    }>
  >();
  const put =
    vi.fn<
      (key: string, value: ArrayBuffer, options: { metadata?: unknown; expirationTtl?: number }) => Promise<void>
    >();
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
    pending,
    getWithMetadata,
    put,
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
  env: { kv: { getWithMetadata: local.getWithMetadata, put: local.put } },
  waitUntil: local.waitUntil,
}));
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
const kvKey = `subscription:${subscriptionId}`;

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
  local.pending.length = 0;

  local.getWithMetadata.mockReset().mockImplementation(async (key) => {
    const entry = local.entries.get(key);
    return entry ? { value: entry.value, metadata: entry.metadata ?? null } : { value: null, metadata: null };
  });
  local.put.mockReset().mockImplementation(async (key, value, options) => {
    local.entries.set(key, { value, ...options });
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

describe("SubscriptionManager materialization", () => {
  it("combines diagnostics and preserves hooks, stable IDs, DNS fallback, IP filtering and adjacent dedupe", async () => {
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
    proxies: [duplicate-second, fallback-node, ignored-node]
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
      if (text === "duplicate-second" || text === "fallback-node") return ["Name Tag"];
      return [];
    });

    const manager = new SubscriptionManager(subscription());
    await manager.put(yaml, "application/yaml");
    await manager.put(yaml, "application/yaml");

    const firstNodes = local.batchUpdate.mock.calls[0]?.[1];
    const secondNodes = local.batchUpdate.mock.calls[1]?.[1];
    if (!firstNodes || !secondNodes) throw new Error("expected two materialization batches");

    expect(firstNodes.map((node) => node.name)).toEqual(["duplicate-second", "fallback-node"]);
    expect(firstNodes.map((node) => node.ip)).toEqual(["203.0.113.10", "fallback.example.com"]);
    expect(firstNodes.map((node) => node.id)).toEqual(secondNodes.map((node) => node.id));
    for (const node of firstNodes) {
      expect(node.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(node.remark).toBe("rewritten by provider");
      expect(node.tags).toEqual(expect.arrayContaining(["Group Tag", "Name Tag"]));
    }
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
        'Failed to parse proxy: type="trojan"; reason=unsupported protocol type',
        `subscription ${subscriptionId}: unrecognized group: Unknown Group`,
      ]),
    );
    expect(local.waitUntil).toHaveBeenCalledTimes(2);
    expect(local.put).toHaveBeenCalledTimes(2);
  });

  it("does not overwrite KV when the D1 replacement fails", async () => {
    const oldBody = new TextEncoder().encode("old cached body").buffer as ArrayBuffer;
    const oldMetadata = { sourceUrl: "old", size: oldBody.byteLength, cachedAt: "old", contentType: "text/plain" };
    local.entries.set(kvKey, { value: oldBody, metadata: oldMetadata });
    local.batchUpdate.mockRejectedValueOnce(new Error("D1 failed"));

    const manager = new SubscriptionManager(subscription());
    await expect(manager.put(singleNodeYaml, "application/yaml")).rejects.toThrow("D1 failed");

    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.get(kvKey)).toEqual({ value: oldBody, metadata: oldMetadata });
  });

  it("keeps unrecognized content diagnostics at the materialization boundary", async () => {
    const manager = new SubscriptionManager(subscription());
    const result = await manager.put("plain text", "text/plain; charset=utf-8");

    expect(await result.response.text()).toBe("plain text");
    expect(local.batchUpdate).not.toHaveBeenCalled();
    expect(local.ready).not.toHaveBeenCalled();
    expect(local.createNotices).toHaveBeenCalledWith(
      new Set([`subscription ${subscriptionId}: unrecognized content type: text/plain; charset=utf-8`]),
    );
    expect(local.waitUntil).toHaveBeenCalledOnce();
    expect(local.put).toHaveBeenCalledOnce();
  });

  it("uses the same D1-before-KV write path for remote get", async () => {
    fetchMock.mockResolvedValue(new Response(singleNodeYaml, { status: 200 }));

    const manager = new SubscriptionManager(subscription());
    const result = await manager.get({ forceReload: true });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(local.batchUpdate).toHaveBeenCalledOnce();
    expect(local.put).toHaveBeenCalledOnce();
    expect(local.batchUpdate.mock.invocationCallOrder[0]).toBeLessThan(local.put.mock.invocationCallOrder[0]!);
    expect(result.cacheStatus).toMatchObject({ sourceUrl: upstreamUrl, contentType: "application/yaml" });
    expect(local.entries.get(kvKey)?.metadata).toEqual(result.cacheStatus);
  });
});
