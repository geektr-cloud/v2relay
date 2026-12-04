import { AhoCorasick } from "@monyone/aho-corasick/greedy";
import { db } from "@server/db";
import { tag } from "@server/schema";
import { regionMatcher } from "@server/pkgs/regions/region-matcher";

export class TagMatcher {
  private keywordToTag = new Map<string, string>();
  private ac = new AhoCorasick([]);
  private loadPromise: Promise<void> | null = null;

  private async load(): Promise<void> {
    const items = await db.select().from(tag);
    const keywordToTag = new Map<string, string>();
    for (const item of items) {
      for (const keyword of item.keywords) {
        keywordToTag.set(keyword.toLowerCase(), item.name);
      }
    }
    this.keywordToTag = keywordToTag;
    this.ac = new AhoCorasick([...keywordToTag.keys()]);
  }

  async ready(): Promise<void> {
    if (!this.loadPromise) {
      const pending = this.load();
      this.loadPromise = pending;
      try {
        await pending;
      } finally {
        // Every materialization gets fresh D1 tags. A failed load must also be
        // retryable instead of leaving a rejected singleflight promise cached.
        if (this.loadPromise === pending) this.loadPromise = null;
      }
    } else {
      await this.loadPromise;
    }
  }

  refresh(): void {
    this.loadPromise = null;
  }

  match(text: string): string[] {
    const hits = this.ac.matchInText(text.toLowerCase());
    const tags = new Set<string>();
    for (const hit of hits) {
      const tag = this.keywordToTag.get(hit.keyword);
      if (tag) tags.add(tag);
    }
    for (const t of regionMatcher.match(text)) tags.add(t);
    return [...tags];
  }
}

export const tagMatcher = new TagMatcher();
