import YAML from "yaml";
import { RuleCollection } from "@server/pkgs/rules";
import { filterNodes } from "@server/core/nodes/node-filter";
import type { Node } from "@server/core/nodes/schema";
import { DEFAULT_ROUTE_CONFIG } from "@server/core/routes/config";
import type { AppConfig } from "../schema";
import { RuleAggregator } from "./rule-aggregator";
import { loadAppConfigSnapshot, type AppConfigSnapshotAdapter } from "./snapshot";
import { throwRulesetUnavailable } from "./dependencies";
import { createAppConfigResponse } from "./response";

/** Single Clash implementation behind the AppConfig publishing seam. */
export class ClashAppConfigPublisher {
  constructor(
    private readonly appConfig: AppConfig,
    private readonly snapshotAdapter: AppConfigSnapshotAdapter,
    private readonly updateIntervalHours: number = 24,
  ) {}

  async build(): Promise<Record<string, unknown>> {
    const base: Record<string, unknown> = this.appConfig.template ? (YAML.parse(this.appConfig.template) ?? {}) : {};

    const routeIds = this.appConfig.config.routes ?? [];
    const snapshot = await loadAppConfigSnapshot(this.snapshotAdapter, routeIds);

    let allNodes = snapshot.nodes;
    if (this.appConfig.nodeFilter && this.appConfig.nodeFilter.type !== "none") {
      allNodes = filterNodes(allNodes, this.appConfig.nodeFilter);
    }
    allNodes = allNodes.sort(
      (a, b) =>
        `${a.subscriptionId}-${a.name}`.localeCompare(`${b.subscriptionId}-${b.name}`) || a.id.localeCompare(b.id),
    );

    const proxies: unknown[] = [];
    const seenProxy = new Map<string, string>();
    const addProxy = (item: Node): string | null => {
      if (!isPlainObject(item.connInfo)) {
        warnSkippedProxy(item, "invalid-conn-info");
        return null;
      }
      if (typeof item.name !== "string" || !item.name.trim()) {
        warnSkippedProxy(item, "invalid-output-name");
        return null;
      }
      const existingNodeId = seenProxy.get(item.name);
      if (existingNodeId !== undefined) {
        // A later Route may reuse the same canonical proxy. Different node IDs
        // with one output name remain a collision and must not share a reference.
        if (existingNodeId === item.id) return item.name;
        warnSkippedProxy(item, "duplicate-output-name");
        return null;
      }

      seenProxy.set(item.name, item.id);
      // Node.name is authoritative even when stored connInfo has a stale name.
      proxies.push({ ...item.connInfo, name: item.name });
      return item.name;
    };

    const proxyGroups: unknown[] = [];

    // 按 policy（目标）聚合 parsed 结果：同一目标的规则集 / 内联规则合并去重。
    const baseProviders = (base["rule-providers"] as Record<string, unknown>) ?? {};
    const aggregator = new RuleAggregator(Object.keys(baseProviders), !this.appConfig.keepNoResolve);

    for (const id of routeIds) {
      const item = snapshot.routes.get(id);
      if (!item) continue;

      const target = item.overrideName || item.name;
      const policy = item.outbound === "PROXY" ? target : item.outbound;

      if (item.outbound === "PROXY") {
        const matched = filterNodes(allNodes, item.filter);
        matched.sort((a, b) => a.price - b.price || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        const nodeNames: string[] = [];
        for (const node of matched) {
          const outputName = addProxy(node);
          if (outputName) nodeNames.push(outputName);
        }

        const { type, ...groupConfig } = item.config ?? DEFAULT_ROUTE_CONFIG;
        const members: string[] = [];

        if (item.lb_config) {
          const lbName = `${target} - 🔀`;
          proxyGroups.push({
            name: lbName,
            type: "load-balance",
            proxies: nodeNames,
            ...item.lb_config,
          });
          members.push(lbName);
        }
        for (const name of nodeNames) members.push(name);
        if (item.features.includes("direct")) members.push("DIRECT");
        if (item.features.includes("reject")) members.push("REJECT");

        proxyGroups.push({ name: target, type, proxies: members, ...groupConfig });
      }

      // 普通 parsed miss 会尝试重建；仍不可用时整份发布返回安全 503，避免长期缺规则。
      const collections = await Promise.all(
        item.rulesets.map(async (rulesetId) => {
          const ruleset = snapshot.rulesets.get(rulesetId);
          if (!ruleset) throwRulesetUnavailable({ rulesetId, reason: "missing-d1-reference" });
          const result = await this.snapshotAdapter.loadRulesetCollection(ruleset);
          if (!result.ok) throwRulesetUnavailable(result.diagnostic);
          return result.collection;
        }),
      );
      for (const collection of collections) if (collection) aggregator.aggCollection(policy, collection);

      // 路由自身的内联规则同样并入该目标。
      if (item.rules) aggregator.aggCollection(policy, RuleCollection.fromRuleList(item.rules));
    }

    const { rules, providers } = aggregator.finish();

    if (!rules.some((item) => item.startsWith("MATCH"))) {
      rules.push("MATCH,DIRECT");
    }

    const out: Record<string, unknown> = { ...base, proxies, "proxy-groups": proxyGroups, rules };
    const mergedProviders = { ...baseProviders, ...providers };
    if (Object.keys(mergedProviders).length) out["rule-providers"] = mergedProviders;
    return out;
  }

  async serialize(): Promise<string> {
    const document = new YAML.Document(await this.build());
    const proxies = document.get("proxies");
    if (YAML.isSeq(proxies)) {
      for (const item of proxies.items) {
        if (YAML.isMap(item)) item.flow = true;
      }
    }
    return document.toString();
  }

  async send(request?: Request): Promise<Response> {
    const body = new TextEncoder().encode(await this.serialize());
    const digest = await crypto.subtle.digest("SHA-256", body);
    const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return createAppConfigResponse(
      this.appConfig,
      { body: body.buffer as ArrayBuffer, sha256 },
      request,
      this.updateIntervalHours,
    );
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function warnSkippedProxy(
  item: Node,
  reason: "invalid-conn-info" | "invalid-output-name" | "duplicate-output-name",
): void {
  console.warn("app-config.proxy.skipped", {
    nodeId: item.id,
    subscriptionId: item.subscriptionId,
    reason,
  });
}
