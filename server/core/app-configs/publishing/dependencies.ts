import { HttpErr } from "@geektr.cloud/acrux-server";
import type { Route } from "@server/core/routes/schema";
import { DEFAULT_ROUTE_CONFIG } from "@server/core/routes/config";
import type { Ruleset } from "@server/core/rulesets/schema";
import type { AppConfig } from "../schema";
import { IN_QUERY_CHUNK_SIZE, type AppConfigSnapshotAdapter, type RulesetVersionResult } from "./snapshot";

export { CLASH_COMPILER_VERSION } from "./compiler-version";
import { CLASH_COMPILER_VERSION } from "./compiler-version";

export interface VersionedAppConfigSnapshotAdapter extends AppConfigSnapshotAdapter {
  loadNodeSetVersion(): Promise<string>;
  loadRulesetVersion(ruleset: Ruleset): Promise<RulesetVersionResult>;
}

export interface AppConfigDependencyState {
  hash: string;
  expiresAt: string | null;
}

/**
 * Resolve every output dependency without loading the full Node table. The
 * returned hash names immutable Parsed content; cache timestamps stay outside
 * it so revalidating identical rules does not force a different YAML body.
 */
export async function resolveAppConfigDependencies(
  appConfig: AppConfig,
  adapter: VersionedAppConfigSnapshotAdapter,
): Promise<AppConfigDependencyState> {
  const routeIds = appConfig.config.routes ?? [];
  const [nodeSetVersion, routeRows] = await Promise.all([adapter.loadNodeSetVersion(), loadRoutes(adapter, routeIds)]);
  const routes = new Map(routeRows.map((item) => [item.id, item]));

  const referencedRulesetIds = new Set<string>();
  for (const item of routeRows) for (const id of item.rulesets) referencedRulesetIds.add(id);
  const rulesetIds = [...referencedRulesetIds].sort();
  const rulesetRows = await loadRulesets(adapter, rulesetIds);
  const rulesets = new Map(rulesetRows.map((item) => [item.id, item]));
  const results = new Map<string, Extract<RulesetVersionResult, { ok: true }>>();

  for (const id of rulesetIds) {
    const ruleset = rulesets.get(id);
    if (!ruleset) throwRulesetUnavailable({ rulesetId: id, reason: "missing-d1-reference" });
    const result = await adapter.loadRulesetVersion(ruleset);
    if (!result.ok) throwRulesetUnavailable(result.diagnostic);
    results.set(id, result);
  }

  const expiresAt = earliestExpiry([...results.values()].map((result) => result.version.expiresAt));
  const descriptor = {
    compilerVersion: CLASH_COMPILER_VERSION,
    nodeSetVersion,
    appConfig: {
      template: appConfig.template,
      nodeFilter: appConfig.nodeFilter,
      keepNoResolve: appConfig.keepNoResolve,
    },
    routes: routeIds.map((id) => describeRoute(routes.get(id), id, results)),
  };

  return { hash: await sha256Hex(stableStringify(descriptor)), expiresAt };
}

export function throwRulesetUnavailable(diagnostic: { rulesetId: string; reason: string; cause?: string }): never {
  console.warn("app-config.ruleset.unavailable", diagnostic);
  throw HttpErr(503, "AppConfig ruleset dependencies unavailable");
}

function describeRoute(
  item: Route | undefined,
  id: string,
  results: Map<string, Extract<RulesetVersionResult, { ok: true }>>,
): Record<string, unknown> {
  if (!item) return { id, missing: true };
  return {
    id: item.id,
    name: item.name,
    overrideName: item.overrideName,
    outbound: item.outbound,
    rulesets: item.rulesets.map((rulesetId) => ({
      id: rulesetId,
      contentHash: results.get(rulesetId)?.version.contentHash,
    })),
    rules: item.rules,
    features: item.features,
    config: item.config ?? DEFAULT_ROUTE_CONFIG,
    lb_config: item.lb_config,
    filter: item.filter,
  };
}

async function loadRoutes(adapter: AppConfigSnapshotAdapter, ids: string[]): Promise<Route[]> {
  const rows: Route[] = [];
  for (let offset = 0; offset < ids.length; offset += IN_QUERY_CHUNK_SIZE) {
    const batch = await adapter.loadRoutes(ids.slice(offset, offset + IN_QUERY_CHUNK_SIZE));
    for (const item of batch) rows.push(item);
  }
  return rows;
}

async function loadRulesets(adapter: AppConfigSnapshotAdapter, ids: string[]): Promise<Ruleset[]> {
  const rows: Ruleset[] = [];
  for (let offset = 0; offset < ids.length; offset += IN_QUERY_CHUNK_SIZE) {
    const batch = await adapter.loadRulesets(ids.slice(offset, offset + IN_QUERY_CHUNK_SIZE));
    for (const item of batch) rows.push(item);
  }
  return rows;
}

function earliestExpiry(values: (string | null)[]): string | null {
  let earliest: number | null = null;
  for (const value of values) {
    if (value === null) continue;
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) throwRulesetUnavailable({ rulesetId: "unknown", reason: "invalid-parsed-expiry" });
    if (earliest === null || timestamp < earliest) earliest = timestamp;
  }
  return earliest === null ? null : new Date(earliest).toISOString();
}

function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) output[key] = canonicalize(input[key]);
    return output;
  }
  return value;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
