import { inArray } from "drizzle-orm";
import { db } from "@server/db";
import { node, route, ruleset } from "@server/schema";
import { RulesetManager } from "@server/core/rulesets/ruleset-manager";
import type { Node } from "@server/core/nodes/schema";
import type { Route } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import type { RuleCollection } from "@server/pkgs/rules";
import type { AppConfigSnapshotAdapter } from "./snapshot";

export class D1AppConfigSnapshotAdapter implements AppConfigSnapshotAdapter {
  async loadNodes(): Promise<Node[]> {
    return db.select().from(node);
  }

  async loadRoutes(ids: string[]): Promise<Route[]> {
    return db.select().from(route).where(inArray(route.id, ids));
  }

  async loadRulesets(ids: string[]): Promise<Ruleset[]> {
    return db.select().from(ruleset).where(inArray(ruleset.id, ids));
  }

  async loadRulesetCollection(item: Ruleset): Promise<RuleCollection> {
    return new RulesetManager(item).getParsedCollection();
  }
}
