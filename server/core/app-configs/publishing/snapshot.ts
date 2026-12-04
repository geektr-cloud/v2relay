import type { Node } from "@server/core/nodes/schema";
import type { Route } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import type { RulesetFailureCause } from "@server/core/rulesets/ruleset-manager";
import type { RuleCollection } from "@server/pkgs/rules";

// Keep each IN query below D1's 100-bound-parameter limit.
export const IN_QUERY_CHUNK_SIZE = 90;

export type RulesetCollectionResult =
  | {
      ok: true;
      collection: RuleCollection;
      version: { contentHash: string; expiresAt: string | null };
    }
  | {
      ok: false;
      diagnostic: {
        rulesetId: string;
        reason: "unavailable" | "corrupt-parsed-copy";
        cause: RulesetFailureCause | "refresh-failed";
      };
    };

export type RulesetVersionResult =
  | { ok: true; version: Extract<RulesetCollectionResult, { ok: true }>["version"] }
  | Extract<RulesetCollectionResult, { ok: false }>;

/** Internal storage seam. Routes only see the AppConfig publisher. */
export interface AppConfigSnapshotAdapter {
  loadNodes(): Promise<Node[]>;
  loadRoutes(ids: string[]): Promise<Route[]>;
  loadRulesets(ids: string[]): Promise<Ruleset[]>;
  loadRulesetCollection(ruleset: Ruleset): Promise<RulesetCollectionResult>;
}

export interface AppConfigSnapshot {
  nodes: Node[];
  routes: Map<string, Route>;
  rulesets: Map<string, Ruleset>;
}

/** Load rows in bounded batches and index them without imposing database order. */
export async function loadAppConfigSnapshot(
  adapter: AppConfigSnapshotAdapter,
  routeIds: string[],
): Promise<AppConfigSnapshot> {
  const nodes = await adapter.loadNodes();

  const routeRows: Route[] = [];
  for (let offset = 0; offset < routeIds.length; offset += IN_QUERY_CHUNK_SIZE) {
    const batch = await adapter.loadRoutes(routeIds.slice(offset, offset + IN_QUERY_CHUNK_SIZE));
    for (const row of batch) routeRows.push(row);
  }
  const routes = new Map<string, Route>(routeRows.map((item) => [item.id, item]));

  const allRulesetIds = new Set<string>();
  for (const item of routeRows) for (const id of item.rulesets) allRulesetIds.add(id);
  const rulesetIds: string[] = [];
  for (const id of allRulesetIds) rulesetIds.push(id);

  const rulesetRows: Ruleset[] = [];
  for (let offset = 0; offset < rulesetIds.length; offset += IN_QUERY_CHUNK_SIZE) {
    const batch = await adapter.loadRulesets(rulesetIds.slice(offset, offset + IN_QUERY_CHUNK_SIZE));
    for (const row of batch) rulesetRows.push(row);
  }
  const rulesets = new Map<string, Ruleset>(rulesetRows.map((item) => [item.id, item]));

  return { nodes, routes, rulesets };
}
