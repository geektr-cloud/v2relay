import { RuleCollection } from "@server/pkgs/rules";
import type { Node } from "@server/core/nodes/schema";
import type { Route } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import type { AppConfigSnapshotAdapter, RulesetCollectionResult } from "./snapshot";

export interface MemoryAppConfigSnapshotData {
  nodes?: Node[];
  routes?: Route[];
  rulesets?: Ruleset[];
  failingRulesets?: Iterable<string>;
}

/** In-memory snapshot for compiler tests, including batch and failure observability. */
export class MemoryAppConfigSnapshotAdapter implements AppConfigSnapshotAdapter {
  readonly routeRequests: string[][] = [];
  readonly rulesetRequests: string[][] = [];

  private readonly failingRulesets: Set<string>;

  constructor(private readonly data: MemoryAppConfigSnapshotData = {}) {
    this.failingRulesets = new Set(data.failingRulesets);
  }

  async loadNodes(): Promise<Node[]> {
    return [...(this.data.nodes ?? [])];
  }

  async loadRoutes(ids: string[]): Promise<Route[]> {
    this.routeRequests.push([...ids]);
    const wanted = new Set(ids);
    return (this.data.routes ?? []).filter((item) => wanted.has(item.id));
  }

  async loadRulesets(ids: string[]): Promise<Ruleset[]> {
    this.rulesetRequests.push([...ids]);
    const wanted = new Set(ids);
    return (this.data.rulesets ?? []).filter((item) => wanted.has(item.id));
  }

  async loadRulesetCollection(item: Ruleset): Promise<RulesetCollectionResult> {
    if (this.failingRulesets.has(item.id)) {
      return { ok: false, diagnostic: { rulesetId: item.id, reason: "unavailable", cause: "refresh-failed" } };
    }
    return { ok: true, collection: RuleCollection.fromRuleList(item.rules) };
  }
}
