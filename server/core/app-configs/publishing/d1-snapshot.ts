import { eq, inArray } from "drizzle-orm";
import { HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { node, nodeSetState, route, ruleset } from "@server/schema";
import { RulesetManager } from "@server/core/rulesets/ruleset-manager";
import type { Node } from "@server/core/nodes/schema";
import type { Route } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import type { AppConfigSnapshotAdapter, RulesetCollectionResult, RulesetVersionResult } from "./snapshot";

/** Request-local snapshot state. No completed value is retained across requests. */
export class D1AppConfigSnapshotAdapter implements AppConfigSnapshotAdapter {
  private readonly loadedRouteIds = new Set<string>();
  private readonly loadedRulesetIds = new Set<string>();
  private readonly routeRows = new Map<string, Route>();
  private readonly rulesetRows = new Map<string, Ruleset>();
  private readonly rulesetResults = new Map<string, RulesetCollectionResult>();
  private readonly rulesetVersions = new Map<string, RulesetVersionResult>();

  async loadNodes(): Promise<Node[]> {
    return db.select().from(node);
  }

  async loadNodeSetVersion(): Promise<string> {
    const row = await db
      .select({ version: nodeSetState.version })
      .from(nodeSetState)
      .where(eq(nodeSetState.id, 1))
      .get();
    if (!row) throw HttpErr(503, "AppConfig dependency state unavailable");
    return String(row.version);
  }

  async loadRoutes(ids: string[]): Promise<Route[]> {
    const unloaded = ids.filter((id) => !this.loadedRouteIds.has(id));
    if (unloaded.length) {
      const rows = await db.select().from(route).where(inArray(route.id, unloaded));
      for (const item of rows) this.routeRows.set(item.id, item);
      for (const id of unloaded) this.loadedRouteIds.add(id);
    }
    return ids.flatMap((id) => {
      const item = this.routeRows.get(id);
      return item ? [item] : [];
    });
  }

  async loadRulesets(ids: string[]): Promise<Ruleset[]> {
    const unloaded = ids.filter((id) => !this.loadedRulesetIds.has(id));
    if (unloaded.length) {
      const rows = await db.select().from(ruleset).where(inArray(ruleset.id, unloaded));
      for (const item of rows) this.rulesetRows.set(item.id, item);
      for (const id of unloaded) this.loadedRulesetIds.add(id);
    }
    return ids.flatMap((id) => {
      const item = this.rulesetRows.get(id);
      return item ? [item] : [];
    });
  }

  async loadRulesetVersion(item: Ruleset): Promise<RulesetVersionResult> {
    const existing = this.rulesetVersions.get(item.id);
    if (existing) return existing;
    const result = await new RulesetManager(item).getParsedVersion();
    this.rulesetVersions.set(item.id, result);
    return result;
  }

  async loadRulesetCollection(item: Ruleset): Promise<RulesetCollectionResult> {
    const existing = this.rulesetResults.get(item.id);
    if (existing) return existing;
    const result = await new RulesetManager(item).getParsedCollection();
    this.rulesetResults.set(item.id, result);
    return result;
  }
}
