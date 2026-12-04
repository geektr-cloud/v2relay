import YAML from "yaml";
import { RuleCollection } from "@server/pkgs/rules";
import { filterNodes } from "@server/core/nodes/node-filter";
import type { Node } from "@server/core/nodes/schema";
import type { AppConfig } from "../schema";
import { RuleAggregator } from "./rule-aggregator";
import { loadAppConfigSnapshot, type AppConfigSnapshotAdapter } from "./snapshot";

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
    allNodes = allNodes.sort((a, b) => `${a.subscriptionId}-${a.name}`.localeCompare(`${b.subscriptionId}-${b.name}`));

    const proxies: unknown[] = [];
    const seenProxy = new Set<string>();
    const addProxy = (item: Node): string | null => {
      if (!isPlainObject(item.connInfo)) {
        warnSkippedProxy(item, "invalid-conn-info");
        return null;
      }
      if (typeof item.name !== "string" || !item.name.trim()) {
        warnSkippedProxy(item, "invalid-output-name");
        return null;
      }
      if (seenProxy.has(item.name)) {
        warnSkippedProxy(item, "duplicate-output-name");
        return null;
      }

      seenProxy.add(item.name);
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
        matched.sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
        const nodeNames: string[] = [];
        for (const node of matched) {
          const outputName = addProxy(node);
          if (outputName) nodeNames.push(outputName);
        }

        const features = new Set(item.features);
        const members: string[] = [];

        if (features.has("lb")) {
          const lbName = `${target}-LB`;
          proxyGroups.push({
            name: lbName,
            type: "load-balance",
            proxies: nodeNames,
            url: "https://www.gstatic.com/generate_204",
            interval: 300,
          });
          members.push(lbName);
        }
        if (features.has("auto")) {
          const autoName = `${target}-Auto`;
          proxyGroups.push({
            name: autoName,
            type: "url-test",
            proxies: nodeNames,
            url: "https://www.gstatic.com/generate_204",
            interval: 300,
          });
          members.push(autoName);
        }
        for (const name of nodeNames) members.push(name);
        members.push("DIRECT", "REJECT");

        proxyGroups.push({ name: target, type: "select", proxies: members });
      }

      // 取各规则集已存的 parsed 副本并聚合（miss 时回源；坏规则集跳过并诊断，不让整份订阅失败）。
      const collections = await Promise.all(
        item.rulesets.map(async (rulesetId) => {
          const ruleset = snapshot.rulesets.get(rulesetId);
          if (!ruleset) {
            warnSkippedRuleset({ rulesetId, reason: "missing-d1-reference" });
            return null;
          }
          const result = await this.snapshotAdapter.loadRulesetCollection(ruleset);
          if (!result.ok) {
            warnSkippedRuleset(result.diagnostic);
            return null;
          }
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
    return YAML.stringify(await this.build());
  }

  async send(request?: Request): Promise<Response> {
    const body = await this.serialize();

    // Strong ETag over the rendered body so clients can revalidate cheaply.
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
    const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const etag = `"${hex}"`;

    const headers: Record<string, string> = {
      "content-type": "text/yaml; charset=utf-8",
      "profile-update-interval": String(this.updateIntervalHours),
      etag,
    };
    const displayName = this.appConfig.overrideName || this.appConfig.name;
    if (displayName) {
      // RFC 5987 encoded form so clients show non-ASCII names correctly.
      const encoded = encodeURIComponent(displayName);
      headers["content-disposition"] = `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`;
    }

    // Conditional request: ETag matches → 304, no body, same validators.
    const ifNoneMatch = request?.headers.get("if-none-match");
    if (ifNoneMatch && etagMatches(ifNoneMatch, etag)) {
      return new Response(null, { status: 304, headers });
    }

    // HEAD must mirror GET headers exactly but carry no body.
    if (request?.method === "HEAD") {
      return new Response(null, { headers });
    }

    return new Response(body, { headers });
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

function warnSkippedRuleset(diagnostic: { rulesetId: string; reason: string; cause?: string }): void {
  console.warn("app-config.ruleset.skipped", diagnostic);
}

// Matches an `If-None-Match` header value (comma-separated list, `*`, or weak
// `W/` prefixed tags) against our strong ETag, ignoring the weak prefix.
function etagMatches(ifNoneMatch: string, etag: string): boolean {
  const strip = (tag: string) => tag.trim().replace(/^W\//, "");
  const target = strip(etag);
  return ifNoneMatch.split(",").some((tag) => tag.trim() === "*" || strip(tag) === target);
}
