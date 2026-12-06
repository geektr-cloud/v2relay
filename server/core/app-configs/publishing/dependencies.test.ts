import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../schema";
import type { Route } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import { resolveAppConfigDependencies } from "./dependencies";
import { MemoryAppConfigSnapshotAdapter, type MemoryAppConfigSnapshotData } from "./memory-snapshot";

class VersionedMemoryAdapter extends MemoryAppConfigSnapshotAdapter {
  nodeSetVersion = "0";
  expiresAt: string | null = null;
  readonly loadNodes = vi.fn(async () => []);

  override async loadRulesetCollection(item: Ruleset) {
    const result = await super.loadRulesetCollection(item);
    if (result.ok) result.version.expiresAt = this.expiresAt;
    return result;
  }

  async loadNodeSetVersion(): Promise<string> {
    return this.nodeSetVersion;
  }
}

function config(routes: string[], overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    id: "config-id",
    name: "Config",
    overrideName: "",
    apiToken: "token",
    template: "port: 7890",
    config: { routes },
    nodeFilter: { type: "none" },
    keepNoResolve: false,
    ...overrides,
  };
}

function route(id: string, rulesets: string[] = []): Route {
  return {
    id,
    name: id,
    overrideName: "",
    outbound: "DIRECT",
    rulesets,
    rules: "",
    features: [],
    config: null,
    lb_config: null,
    filter: { type: "none" },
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

function adapter(data: MemoryAppConfigSnapshotData): VersionedMemoryAdapter {
  return new VersionedMemoryAdapter(data);
}

describe("AppConfig dependency fingerprint", () => {
  it("does not load all Nodes and excludes token/display metadata from the body hash", async () => {
    const item = route("route-id", ["ruleset-id"]);
    const storage = adapter({ routes: [item], rulesets: [ruleset("ruleset-id", "DOMAIN,one.example")] });
    const first = await resolveAppConfigDependencies(config([item.id]), storage);
    const renamed = await resolveAppConfigDependencies(
      config([item.id], { name: "Renamed", overrideName: "Display", apiToken: "rotated" }),
      storage,
    );

    expect(renamed.hash).toBe(first.hash);
    expect(storage.loadNodes).not.toHaveBeenCalled();
  });

  it("changes for NodeSet, Route order and actual Parsed content", async () => {
    const firstRoute = route("route-first", ["ruleset-id"]);
    const secondRoute = route("route-second");
    const data = { routes: [firstRoute, secondRoute], rulesets: [ruleset("ruleset-id", "DOMAIN,one.example")] };
    const storage = adapter(data);
    const base = await resolveAppConfigDependencies(config([firstRoute.id, secondRoute.id]), storage);

    storage.nodeSetVersion = "1";
    const nodeChanged = await resolveAppConfigDependencies(config([firstRoute.id, secondRoute.id]), storage);
    const reordered = await resolveAppConfigDependencies(config([secondRoute.id, firstRoute.id]), storage);
    const parsedChanged = await resolveAppConfigDependencies(
      config([firstRoute.id, secondRoute.id]),
      adapter({ ...data, rulesets: [ruleset("ruleset-id", "DOMAIN,two.example")] }),
    );

    expect(new Set([base.hash, nodeChanged.hash, reordered.hash, parsedChanged.hash]).size).toBe(4);
  });

  it("changes for features and effective proxy-group config", async () => {
    const item = route("route-id");
    const featured: Route = { ...item, features: ["direct", "reject"] };
    const configured: Route = {
      ...item,
      config: { type: "select", url: "https://example.com/generate_204" },
    };
    const balanced: Route = {
      ...configured,
      lb_config: {
        url: "https://example.com/generate_204",
        "expected-status": 204,
        interval: 300,
        lazy: true,
        strategy: "round-robin",
        "hash-key": "",
      },
    };
    const appConfig = config([item.id]);

    const base = await resolveAppConfigDependencies(appConfig, adapter({ routes: [item] }));
    const withFeatures = await resolveAppConfigDependencies(appConfig, adapter({ routes: [featured] }));
    const withConfig = await resolveAppConfigDependencies(appConfig, adapter({ routes: [configured] }));
    const withLoadBalance = await resolveAppConfigDependencies(appConfig, adapter({ routes: [balanced] }));

    expect(new Set([base.hash, withFeatures.hash, withConfig.hash, withLoadBalance.hash]).size).toBe(4);
  });

  it("uses the same hash for a null config and the explicit default config", async () => {
    const item = route("route-id");
    const explicitDefault: Route = {
      ...item,
      config: { type: "url-test", url: "https://www.gstatic.com/generate_204", tolerance: 50 },
    };
    const appConfig = config([item.id]);

    const implicit = await resolveAppConfigDependencies(appConfig, adapter({ routes: [item] }));
    const explicit = await resolveAppConfigDependencies(appConfig, adapter({ routes: [explicitDefault] }));

    expect(explicit.hash).toBe(implicit.hash);
  });

  it("does not change the body hash when identical Parsed content gets a new expiry", async () => {
    const item = route("route-id", ["ruleset-id"]);
    const storage = adapter({ routes: [item], rulesets: [ruleset("ruleset-id", "DOMAIN,one.example")] });
    storage.expiresAt = "2026-12-05T00:00:00.000Z";
    const first = await resolveAppConfigDependencies(config([item.id]), storage);
    storage.expiresAt = "2026-12-06T00:00:00.000Z";
    const second = await resolveAppConfigDependencies(config([item.id]), storage);

    expect(second.hash).toBe(first.hash);
    expect(second.expiresAt).toBe("2026-12-06T00:00:00.000Z");
  });

  it("fails closed with 503 for a missing referenced Ruleset", async () => {
    const item = route("route-id", ["ruleset-missing"]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(resolveAppConfigDependencies(config([item.id]), adapter({ routes: [item] }))).rejects.toMatchObject({
      status: 503,
      message: "AppConfig ruleset dependencies unavailable",
    });
    expect(warn).toHaveBeenCalledWith("app-config.ruleset.unavailable", {
      rulesetId: "ruleset-missing",
      reason: "missing-d1-reference",
    });
    warn.mockRestore();
  });
});
