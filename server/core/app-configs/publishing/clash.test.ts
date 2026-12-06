import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../schema";
import type { Node } from "@server/core/nodes/schema";
import type { Route, RouteFeature } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import { ClashAppConfigPublisher } from "./clash";
import { MemoryAppConfigSnapshotAdapter, type MemoryAppConfigSnapshotData } from "./memory-snapshot";

function config(routes: string[] = [], overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    id: "config-id",
    name: "Config",
    overrideName: "",
    apiToken: "token",
    template: "",
    config: { routes },
    nodeFilter: { type: "none" },
    keepNoResolve: false,
    ...overrides,
  };
}

function route(id: string, name: string, overrides: Partial<Route> = {}): Route {
  return {
    id,
    name,
    overrideName: "",
    outbound: "DIRECT",
    rulesets: [],
    rules: "",
    features: [],
    config: null,
    lb_config: null,
    filter: { type: "none" },
    ...overrides,
  };
}

function ruleset(id: string, rules: string): Ruleset {
  return {
    id,
    name: id,
    description: "",
    url: "",
    rules,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function node(name: string, tags: string[], price: number): Node {
  return {
    id: `node-${name}`,
    subscriptionId: "subscription-id",
    appConfigId: null,
    name,
    protocol: "ss",
    remark: "",
    ip: "127.0.0.1",
    priceRate: 1,
    price,
    tags,
    connInfo: { name, type: "ss", server: "127.0.0.1", port: 8388 },
  };
}

function publisher(data: MemoryAppConfigSnapshotData, appConfig: AppConfig) {
  return new ClashAppConfigPublisher(appConfig, new MemoryAppConfigSnapshotAdapter(data));
}

describe("ClashAppConfigPublisher", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("restores multi-route order and skips missing route references", async () => {
    const first = route("route-first", "First", {
      outbound: "REJECT",
      rules: "DOMAIN,first.example",
    });
    const second = route("route-second", "Second", {
      rulesets: ["ruleset-present"],
      rules: "GEOIP,CN",
    });
    const output = await publisher(
      {
        routes: [second, first],
        rulesets: [ruleset("ruleset-present", "DOMAIN,present.example")],
      },
      config([first.id, "route-missing", second.id]),
    ).build();

    expect(output.rules).toEqual([
      "RULE-SET,REJECT-domain,REJECT",
      "RULE-SET,DIRECT-domain,DIRECT",
      "GEOIP,CN,DIRECT",
      "MATCH,DIRECT",
    ]);
    expect(output["rule-providers"]).toEqual({
      "REJECT-domain": { type: "inline", behavior: "domain", payload: ["first.example"] },
      "DIRECT-domain": { type: "inline", behavior: "domain", payload: ["present.example"] },
    });
  });

  it.each(["ruleset-missing", "ruleset-failed"])("returns a safe 503 for %s", async (failure) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const item = route("route-id", "Route", { rulesets: ["ruleset-present", failure] });
    const pending = publisher(
      {
        routes: [item],
        rulesets: [
          ruleset("ruleset-present", "DOMAIN,present.example"),
          ruleset("ruleset-failed", "DOMAIN,failed.example"),
        ],
        failingRulesets: ["ruleset-failed"],
      },
      config([item.id]),
    ).build();

    await expect(pending).rejects.toMatchObject({ status: 503, message: "AppConfig ruleset dependencies unavailable" });
    expect(warn).toHaveBeenCalledWith(
      "app-config.ruleset.unavailable",
      failure === "ruleset-missing"
        ? { rulesetId: failure, reason: "missing-d1-reference" }
        : { rulesetId: failure, reason: "unavailable", cause: "refresh-failed" },
    );
  });

  it("deduplicates repeated rulesets within a route", async () => {
    const item = route("route-id", "Route", { rulesets: ["ruleset-id", "ruleset-id"] });
    const output = await publisher(
      { routes: [item], rulesets: [ruleset("ruleset-id", "DOMAIN,duplicate.example")] },
      config([item.id]),
    ).build();

    expect(output["rule-providers"]).toEqual({
      "DIRECT-domain": { type: "inline", behavior: "domain", payload: ["duplicate.example"] },
    });
  });

  it("intersects filters and builds configured fallback and nested load-balance groups in price order", async () => {
    const expensive = node("Expensive", ["global", "route"], 20);
    const cheap = node("Cheap", ["global", "route"], 1);
    const globalOnly = node("GlobalOnly", ["global"], 0);
    const routeOnly = node("RouteOnly", ["route"], 0);
    const item = route("route-id", "Fallback", {
      overrideName: "Premium",
      outbound: "PROXY",
      features: ["reject", "direct"],
      config: {
        type: "fallback",
        url: "https://example.com/generate_204",
        "expected-status": 204,
        interval: 120,
        tolerance: 75,
        lazy: true,
      },
      lb_config: {
        url: "https://example.com/lb_204",
        "expected-status": 200,
        interval: 60,
        lazy: false,
        strategy: "consistent-hashing",
        "hash-key": "in-user",
      },
      filter: { type: "tag", value: "route" },
      rules: "DOMAIN,proxy.example",
    });
    const output = await publisher(
      { nodes: [expensive, globalOnly, routeOnly, cheap], routes: [item] },
      config([item.id], { nodeFilter: { type: "tag", value: "global" } }),
    ).build();

    expect(output.proxies).toEqual([cheap.connInfo, expensive.connInfo]);
    expect(output["proxy-groups"]).toEqual([
      {
        name: "Premium - 🔀",
        type: "load-balance",
        proxies: ["Cheap", "Expensive"],
        url: "https://example.com/lb_204",
        "expected-status": 200,
        interval: 60,
        lazy: false,
        strategy: "consistent-hashing",
        "hash-key": "in-user",
      },
      {
        name: "Premium",
        type: "fallback",
        proxies: ["Premium - 🔀", "Cheap", "Expensive", "DIRECT", "REJECT"],
        url: "https://example.com/generate_204",
        "expected-status": 204,
        interval: 120,
        tolerance: 75,
        lazy: true,
      },
    ]);
    expect(output.rules).toEqual(["RULE-SET,Premium-domain,Premium", "MATCH,DIRECT"]);
  });

  it.each([
    { features: [] as RouteFeature[], members: ["Node"] },
    { features: ["direct"] as RouteFeature[], members: ["Node", "DIRECT"] },
    { features: ["reject"] as RouteFeature[], members: ["Node", "REJECT"] },
    { features: ["direct", "reject"] as RouteFeature[], members: ["Node", "DIRECT", "REJECT"] },
  ])("builds a select group with only configured terminal outbounds: $features", async ({ features, members }) => {
    const item = route("route-id", "Manual", {
      outbound: "PROXY",
      features,
      config: { type: "select", url: "https://example.com/unused_204" },
      filter: { type: "all" },
    });

    const output = await publisher({ nodes: [node("Node", [], 0)], routes: [item] }, config([item.id])).build();

    expect(output["proxy-groups"]).toEqual([
      {
        name: "Manual",
        type: "select",
        proxies: members,
        url: "https://example.com/unused_204",
      },
    ]);
  });

  it("renders root proxy entries as flow maps without flattening other collections", async () => {
    const item = route("route-id", "Manual", {
      outbound: "PROXY",
      config: { type: "select", url: "https://example.com/unused_204" },
      filter: { type: "all" },
    });

    const output = await publisher({ nodes: [node("Node", [], 0)], routes: [item] }, config([item.id])).serialize();

    expect(output).toContain("proxies:\n  - { name: Node, type: ss, server: 127.0.0.1, port: 8388 }\n");
    expect(output).toContain("proxy-groups:\n  - name: Manual\n");
    expect(output).toContain("    proxies:\n      - Node\n");
  });

  it("reuses the same node across routes without emptying later proxy groups", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const shared = node("Shared", [], 1);
    const first = route("route-first", "First", { outbound: "PROXY", filter: { type: "all" } });
    const second = route("route-second", "Second", {
      outbound: "PROXY",
      features: ["direct", "reject"],
      config: { type: "select", url: "https://example.com/select_204" },
      lb_config: {
        url: "https://example.com/lb_204",
        "expected-status": 204,
        interval: 300,
        lazy: true,
        strategy: "consistent-hashing",
        "hash-key": "",
      },
      filter: { type: "all" },
    });

    const output = await publisher({ nodes: [shared], routes: [first, second] }, config([first.id, second.id])).build();
    const groups = output["proxy-groups"] as { name: string; proxies: string[] }[];

    expect(output.proxies).toEqual([shared.connInfo]);
    expect(groups.find((item) => item.name === "First")?.proxies).toEqual(["Shared"]);
    expect(groups.find((item) => item.name === "Second - 🔀")?.proxies).toEqual(["Shared"]);
    expect(groups.find((item) => item.name === "Second")?.proxies).toEqual([
      "Second - 🔀",
      "Shared",
      "DIRECT",
      "REJECT",
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("uses Node.name, skips invalid or duplicate proxies, and excludes them from groups", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const canonical = {
      ...node("Canonical", [], 1),
      connInfo: { name: "stale-name", type: "ss", server: "cheap.example", port: 8388 },
    };
    const duplicate = {
      ...node("Canonical", [], 2),
      id: "duplicate-node",
      connInfo: { name: "duplicate-secret-name", type: "ss", server: "expensive.example", port: 8389 },
    };
    const invalidArray = { ...node("ArrayNode", [], 3), connInfo: ["secret-node-url"] };
    const invalidNull = { ...node("NullNode", [], 4), connInfo: null };
    const invalidName = { ...node("   ", [], 5), id: "blank-name-node" };
    const other = node("Other", [], 6);
    const item = route("route-id", "Proxy", { outbound: "PROXY", filter: { type: "all" } });

    const output = await publisher(
      { nodes: [duplicate, invalidArray, other, invalidNull, canonical, invalidName], routes: [item] },
      config([item.id]),
    ).build();

    expect(output.proxies).toEqual([
      { name: "Canonical", type: "ss", server: "cheap.example", port: 8388 },
      other.connInfo,
    ]);
    expect(output["proxy-groups"]).toEqual([
      {
        name: "Proxy",
        type: "url-test",
        proxies: ["Canonical", "Other"],
        url: "https://www.gstatic.com/generate_204",
        tolerance: 50,
      },
    ]);
    expect(warn).toHaveBeenCalledWith("app-config.proxy.skipped", {
      nodeId: "duplicate-node",
      subscriptionId: "subscription-id",
      reason: "duplicate-output-name",
    });
    expect(warn).toHaveBeenCalledWith("app-config.proxy.skipped", {
      nodeId: "node-ArrayNode",
      subscriptionId: "subscription-id",
      reason: "invalid-conn-info",
    });
    expect(warn).toHaveBeenCalledWith("app-config.proxy.skipped", {
      nodeId: "blank-name-node",
      subscriptionId: "subscription-id",
      reason: "invalid-output-name",
    });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain("duplicate-secret-name");
    expect(logged).not.toContain("secret-node-url");
  });

  it("merges template rule-providers and reserves their names", async () => {
    const item = route("route-id", "Route", { rules: "DOMAIN,generated.example" });
    const output = await publisher(
      { routes: [item] },
      config([item.id], {
        template: [
          "allow-lan: true",
          "rule-providers:",
          "  DIRECT-domain:",
          "    type: inline",
          "    behavior: domain",
          "    payload: [template.example]",
          "  template-provider:",
          "    type: http",
          "    url: https://example.com/rules.yaml",
        ].join("\n"),
      }),
    ).build();

    expect(output["allow-lan"]).toBe(true);
    expect(output["rule-providers"]).toEqual({
      "DIRECT-domain": { type: "inline", behavior: "domain", payload: ["template.example"] },
      "template-provider": { type: "http", url: "https://example.com/rules.yaml" },
      "DIRECT-domain-2": { type: "inline", behavior: "domain", payload: ["generated.example"] },
    });
    expect(output.rules).toEqual(["RULE-SET,DIRECT-domain-2,DIRECT", "MATCH,DIRECT"]);
  });

  it.each([false, true])("applies keepNoResolve=%s to classical rules", async (keepNoResolve) => {
    const item = route("route-id", "Route", { rules: "SRC-IP-CIDR,192.168.0.0/16,no-resolve" });
    const output = await publisher({ routes: [item] }, config([item.id], { keepNoResolve })).build();

    expect(output.rules).toEqual([
      `SRC-IP-CIDR,192.168.0.0/16,DIRECT${keepNoResolve ? ",no-resolve" : ""}`,
      "MATCH,DIRECT",
    ]);
  });

  it("chunks more than 90 route and ruleset IDs while preserving configured order", async () => {
    const routeIds = Array.from({ length: 92 }, (_, index) => `route-${String(index).padStart(3, "0")}`);
    const rulesetIds = Array.from({ length: 91 }, (_, index) => `ruleset-${String(index).padStart(3, "0")}`);
    const routes = routeIds.map((id, index) =>
      route(id, `R${String(index).padStart(3, "0")}`, {
        outbound: "PROXY",
        rulesets: index === 0 ? rulesetIds : [],
        rules: "MATCH",
      }),
    );
    const rulesets = rulesetIds.map((id, index) => ruleset(id, `DOMAIN,r${String(index).padStart(3, "0")}.example`));
    const snapshot = new MemoryAppConfigSnapshotAdapter({
      routes: [...routes].reverse(),
      rulesets: [...rulesets].reverse(),
    });
    const output = await new ClashAppConfigPublisher(config(routeIds), snapshot).build();

    expect(snapshot.routeRequests).toEqual([routeIds.slice(0, 90), routeIds.slice(90)]);
    expect(snapshot.rulesetRequests).toEqual([rulesetIds.slice(0, 90), rulesetIds.slice(90)]);
    expect(output.rules).toEqual([
      "RULE-SET,R000-domain,R000",
      ...routeIds.map((_, index) => `MATCH,R${String(index).padStart(3, "0")}`),
    ]);
    expect(output["rule-providers"]).toEqual({
      "R000-domain": {
        type: "inline",
        behavior: "domain",
        payload: rulesetIds.map((_, index) => `r${String(index).padStart(3, "0")}.example`),
      },
    });
  });

  it("keeps displayName and GET, HEAD, and 304 response behavior on the publishing seam", async () => {
    const item = config([], { overrideName: "配置 名称", template: "port: 7890" });
    const publisher = new ClashAppConfigPublisher(item, new MemoryAppConfigSnapshotAdapter());
    const get = await publisher.send();
    const etag = get.headers.get("etag");
    const expectedDisposition = `attachment; filename="${encodeURIComponent("配置 名称")}"; filename*=UTF-8''${encodeURIComponent("配置 名称")}`;

    expect(get.status).toBe(200);
    expect(await get.text()).toContain("port: 7890");
    expect(get.headers.get("content-type")).toBe("text/yaml; charset=utf-8");
    expect(get.headers.get("profile-update-interval")).toBe("24");
    expect(get.headers.get("content-disposition")).toBe(expectedDisposition);
    expect(etag).toMatch(/^"[a-f0-9]{64}"$/);

    const head = await publisher.send(new Request("https://example.com/sub/token", { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("etag")).toBe(etag);
    expect(head.headers.get("content-disposition")).toBe(expectedDisposition);

    const notModified = await publisher.send(
      new Request("https://example.com/sub/token", { headers: { "if-none-match": etag! } }),
    );
    expect(notModified.status).toBe(304);
    expect(await notModified.text()).toBe("");
    expect(notModified.headers.get("etag")).toBe(etag);
  });
});
