import { RuleCollection } from "@server/pkgs/rules";
import type { Node } from "@server/core/nodes/schema";
import type { Route } from "@server/core/routes/schema";
import type { Ruleset } from "@server/core/rulesets/schema";
import type { AppConfigSnapshotAdapter, RulesetCollectionResult, RulesetVersionResult } from "./snapshot";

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

  async loadRulesetVersion(item: Ruleset): Promise<RulesetVersionResult> {
    const result = await this.loadRulesetCollection(item);
    return result.ok ? { ok: true, version: result.version } : result;
  }

  async loadRulesetCollection(item: Ruleset): Promise<RulesetCollectionResult> {
    if (this.failingRulesets.has(item.id)) {
      return { ok: false, diagnostic: { rulesetId: item.id, reason: "unavailable", cause: "refresh-failed" } };
    }
    const collection = RuleCollection.fromRuleList(item.rules);
    const contentHash = await sha256Hex(collection.toJSON());
    return { ok: true, collection, version: { contentHash, expiresAt: null } };
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
