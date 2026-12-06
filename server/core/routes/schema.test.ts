import { describe, expect, it } from "vitest";
import { create, newItem, route, routeConfig, routeLoadBalanceConfig } from "./schema";

describe("Route proxy-group schemas", () => {
  it("defaults omitted features and configs for publication", () => {
    const { id: _id, features: _features, config: _config, lb_config: _lbConfig, ...item } = newItem();

    expect(create.body.parse({ ...item, name: "Route" })).toMatchObject({
      features: [],
      config: null,
      lb_config: null,
    });
  });

  it("accepts direct and reject features while rejecting unknown or duplicate values", () => {
    const base = { ...newItem(), id: crypto.randomUUID(), name: "Route" };

    expect(route.parse({ ...base, features: ["direct", "reject"] }).features).toEqual(["direct", "reject"]);
    expect(route.safeParse({ ...base, features: ["auto"] }).success).toBe(false);
    expect(route.safeParse({ ...base, features: ["direct", "direct"] }).success).toBe(false);
  });

  it("accepts all documented main group fields while keeping the last four optional", () => {
    expect(
      routeConfig.parse({
        type: "url-test",
        url: "https://www.gstatic.com/generate_204",
        "expected-status": 204,
        interval: 300,
        tolerance: 50,
        lazy: true,
      }),
    ).toEqual({
      type: "url-test",
      url: "https://www.gstatic.com/generate_204",
      "expected-status": 204,
      interval: 300,
      tolerance: 50,
      lazy: true,
    });
    expect(routeConfig.parse({ type: "select", url: "https://example.com/generate_204" })).toEqual({
      type: "select",
      url: "https://example.com/generate_204",
    });
  });

  it("accepts each load-balance strategy and an empty or in-user hash key", () => {
    const base = {
      url: "https://www.gstatic.com/generate_204",
      "expected-status": 204,
      interval: 300,
      lazy: true,
      "hash-key": "",
    };

    for (const strategy of ["round-robin", "consistent-hashing", "sticky-sessions"]) {
      expect(routeLoadBalanceConfig.parse({ ...base, strategy }).strategy).toBe(strategy);
    }
    expect(routeLoadBalanceConfig.parse({ ...base, strategy: "round-robin", "hash-key": "in-user" })).toMatchObject({
      "hash-key": "in-user",
    });
  });

  it.each([
    [{ type: "load-balance", url: "https://example.com" }, "type"],
    [{ type: "url-test", url: "ftp://example.com/probe" }, "url"],
    [{ type: "url-test", url: "https://example.com", "expected-status": 99 }, "expected-status"],
    [{ type: "url-test", url: "https://example.com", interval: 0 }, "interval"],
    [{ type: "url-test", url: "https://example.com", tolerance: -1 }, "tolerance"],
    [{ type: "url-test", url: "https://example.com", lazy: "true" }, "lazy"],
  ])("rejects invalid main group config %#", (value, path) => {
    const result = routeConfig.safeParse(value);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([path]);
  });

  it("rejects unsupported load-balance strategy and hash-key values", () => {
    const base = {
      url: "https://www.gstatic.com/generate_204",
      "expected-status": 204,
      interval: 300,
      lazy: true,
      strategy: "round-robin",
      "hash-key": "",
    };

    expect(routeLoadBalanceConfig.safeParse({ ...base, strategy: "random" }).success).toBe(false);
    expect(routeLoadBalanceConfig.safeParse({ ...base, "hash-key": "src-ip" }).success).toBe(false);
  });
});
