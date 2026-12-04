import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuleCollection } from "@server/pkgs/rules";
import { RulesetManager } from "./ruleset-manager";

const local = vi.hoisted(() => {
  type Entry = { value: string | ArrayBuffer; metadata?: unknown; expirationTtl?: number };
  const entries = new Map<string, Entry>();
  const get = vi.fn(async (key: string, _type: string) => {
    const value = entries.get(key)?.value;
    return typeof value === "string" ? value : null;
  });
  const getWithMetadata = vi.fn(async (key: string, _options: { type: string }) => {
    const entry = entries.get(key);
    return entry ? { value: entry.value, metadata: entry.metadata ?? null } : { value: null, metadata: null };
  });
  const put = vi.fn(
    async (key: string, value: string | ArrayBuffer, options: { metadata?: unknown; expirationTtl?: number }) => {
      entries.set(key, { value, ...options });
    },
  );
  return { entries, get, getWithMetadata, put };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    GITHUB_PROXY: "",
    kv: { get: local.get, getWithMetadata: local.getWithMetadata, put: local.put },
  },
}));

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

const id = "ruleset-id";
const rawKey = `ruleset:${id}`;
const parsedKey = `ruleset-parsed:${id}`;
const now = "2026-12-04T00:00:00.000Z";

function ref(overrides: Partial<{ id: string; url: string; rules: string }> = {}) {
  return { id, url: "https://example.com/rules.txt", rules: "", ...overrides };
}

function seedRaw(text: string, cachedAt = now): void {
  const body = new TextEncoder().encode(text);
  local.entries.set(rawKey, {
    value: body.buffer as ArrayBuffer,
    metadata: {
      sourceUrl: "https://example.com/rules.txt",
      size: body.byteLength,
      cachedAt,
      contentType: "text/plain; charset=utf-8",
    },
  });
}

function seedParsed(value: string): void {
  local.entries.set(parsedKey, { value });
}

beforeEach(() => {
  local.entries.clear();
  local.get.mockClear();
  local.getWithMetadata.mockClear();
  local.put.mockClear();
  fetchMock.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("RulesetManager parsed copy", () => {
  it("returns a hit without reading raw cache, fetching, or rewriting", async () => {
    const collection = RuleCollection.fromRuleList("DOMAIN,hit.example\nGEOIP,CN");
    seedParsed(collection.toJSON());

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected parsed copy hit");
    expect(result.parsedCopy).toEqual({ status: "hit" });
    expect(result.collection.toGroups()).toEqual(collection.toGroups());
    expect(local.getWithMetadata).not.toHaveBeenCalled();
    expect(local.put).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a miss, reuses raw cache, and writes the parsed copy", async () => {
    seedRaw("DOMAIN,fresh.example\nIP-CIDR,192.0.2.0/24");

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected parsed copy miss");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.collection.toGroups()).toEqual({
      classical: [],
      domain: ["fresh.example"],
      ipcidr: ["192.0.2.0/24"],
    });
    if (result.parsedCopy.status !== "miss") throw new Error("expected miss details");
    expect(result.parsedCopy.parsedStatus.counts).toEqual({ classical: 0, domain: 1, ipcidr: 1 });
    expect(local.entries.get(parsedKey)?.value).toBe(result.collection.toJSON());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps fresh raw cache under maxAge", async () => {
    seedRaw("DOMAIN,fresh.example");

    const result = await new RulesetManager(ref()).getParsed({ maxAge: 60 });

    expect(result.parsed.domain).toEqual(["fresh.example"]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(local.entries.get(parsedKey)?.value).toBe(result.collection.toJSON());
  });

  it("refreshes stale raw cache before parsing and writing", async () => {
    seedRaw("DOMAIN,stale.example", "2026-12-03T00:00:00.000Z");
    fetchMock.mockResolvedValue(
      new Response("DOMAIN,upstream.example", { headers: { "content-type": "text/plain; charset=utf-8" } }),
    );

    const result = await new RulesetManager(ref()).getParsed({ maxAge: 60 });

    expect(result.parsed.domain).toEqual(["upstream.example"]);
    expect(result.parsedStatus.counts).toEqual({ classical: 0, domain: 1, ipcidr: 0 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(local.entries.get(parsedKey)?.value).toBe(result.collection.toJSON());
    const raw = local.entries.get(rawKey);
    expect(raw?.metadata).toMatchObject({ cachedAt: now, sourceUrl: "https://example.com/rules.txt" });
  });

  it("parses inline rules on a miss without fetching or writing raw cache", async () => {
    const result = await new RulesetManager(
      ref({ url: "", rules: "DOMAIN,inline.example\nGEOIP,CN" }),
    ).getParsedCollection();

    if (!result.ok) throw new Error("expected inline parsed copy");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.collection.toGroups()).toEqual({
      classical: ["GEOIP,CN"],
      domain: ["inline.example"],
      ipcidr: [],
    });
    expect(local.entries.has(rawKey)).toBe(false);
    expect(local.entries.get(parsedKey)?.value).toBe(result.collection.toJSON());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns unavailable diagnostics while direct parsing keeps upstream errors", async () => {
    fetchMock.mockResolvedValue(new Response("unavailable", { status: 503 }));
    const manager = new RulesetManager(ref());

    await expect(manager.getParsed()).rejects.toThrow("Upstream returned 503");
    const result = await manager.getParsedCollection();

    expect(result).toEqual({ ok: false, diagnostic: { rulesetId: id, reason: "unavailable" } });
    expect(local.entries.has(parsedKey)).toBe(false);
  });

  it.each(["not json", "null", '{"classical":[]}'])(
    "diagnoses corrupt parsed copy %s without fallback",
    async (stored) => {
      seedParsed(stored);

      const result = await new RulesetManager(ref()).getParsedCollection();

      expect(result).toEqual({ ok: false, diagnostic: { rulesetId: id, reason: "corrupt-parsed-copy" } });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(local.put).not.toHaveBeenCalled();
    },
  );
});
