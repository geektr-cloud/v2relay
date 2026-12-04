import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuleCollection } from "@server/pkgs/rules";
import { MAX_RULESET_BYTES, RulesetManager, rulesetSourceFingerprint } from "./ruleset-manager";

const local = vi.hoisted(() => {
  type Entry = { value: string | ArrayBuffer; metadata?: unknown; expirationTtl?: number };
  const entries = new Map<string, Entry>();
  const getWithMetadata = vi.fn(async (key: string, _options: { type: string }) => {
    const entry = entries.get(key);
    return entry ? { value: entry.value, metadata: entry.metadata ?? null } : { value: null, metadata: null };
  });
  const put = vi.fn(
    async (key: string, value: string | ArrayBuffer, options: { metadata?: unknown; expirationTtl?: number }) => {
      entries.set(key, { value, ...options });
    },
  );
  const remove = vi.fn(async (key: string) => {
    entries.delete(key);
  });
  return { entries, getWithMetadata, put, remove };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    GITHUB_PROXY: "",
    kv: { getWithMetadata: local.getWithMetadata, put: local.put, delete: local.remove },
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

function seedRaw(text: string, cachedAt = now, sourceUrl = "https://example.com/rules.txt"): void {
  const body = new TextEncoder().encode(text);
  local.entries.set(rawKey, {
    value: body.buffer as ArrayBuffer,
    metadata: {
      sourceUrl,
      size: body.byteLength,
      cachedAt,
      contentType: "text/plain; charset=utf-8",
    },
  });
}

async function seedParsed(value: string, source = ref()): Promise<void> {
  local.entries.set(parsedKey, {
    value,
    metadata: {
      cachedAt: now,
      sourceFingerprint: await rulesetSourceFingerprint(source),
      counts: { classical: 0, domain: 0, ipcidr: 0 },
    },
  });
}

beforeEach(() => {
  local.entries.clear();
  local.getWithMetadata.mockClear();
  local.put.mockClear();
  local.remove.mockClear();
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
    await seedParsed(collection.toJSON());

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected parsed copy hit");
    expect(result.parsedCopy).toEqual({ status: "hit" });
    expect(result.collection.toGroups()).toEqual(collection.toGroups());
    expect(local.getWithMetadata).toHaveBeenCalledOnce();
    expect(local.getWithMetadata).toHaveBeenCalledWith(parsedKey, { type: "text" });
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
    expect(raw?.metadata).toMatchObject({
      cachedAt: now,
      sourceUrl: "https://example.com/rules.txt",
      sourceFingerprint: await rulesetSourceFingerprint(ref()),
    });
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

  it("rebuilds a parsed copy when the remote source URL changes", async () => {
    const oldRef = ref({ url: "https://old.example.com/rules.txt" });
    await seedParsed(RuleCollection.fromRuleList("DOMAIN,old.example").toJSON(), oldRef);
    seedRaw("DOMAIN,old.example", now, oldRef.url);
    fetchMock.mockResolvedValue(new Response("DOMAIN,new.example"));

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected rebuilt parsed copy");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.collection.toGroups().domain).toEqual(["new.example"]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rebuilds a parsed copy when switching between remote and inline sources", async () => {
    await seedParsed(RuleCollection.fromRuleList("DOMAIN,remote.example").toJSON());

    const result = await new RulesetManager(
      ref({ url: "", rules: "DOMAIN,edited-inline.example" }),
    ).getParsedCollection();

    if (!result.ok) throw new Error("expected inline rebuilt parsed copy");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.collection.toGroups().domain).toEqual(["edited-inline.example"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("invalidates parsed copy on a forced raw refresh and rebuilds from the new snapshot", async () => {
    await seedParsed(RuleCollection.fromRuleList("DOMAIN,old.example").toJSON());
    seedRaw("DOMAIN,old.example");
    fetchMock.mockResolvedValue(new Response("DOMAIN,forced.example"));
    const manager = new RulesetManager(ref());

    await manager.get({ maxAge: 0 });

    expect(local.remove).toHaveBeenCalledWith(parsedKey);
    expect(local.entries.has(parsedKey)).toBe(false);
    const result = await manager.getParsedCollection();
    if (!result.ok) throw new Error("expected parsed copy rebuild");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.collection.toGroups().domain).toEqual(["forced.example"]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("returns safe unavailable diagnostics while direct parsing exposes only an error category", async () => {
    fetchMock.mockResolvedValue(new Response("unavailable", { status: 503 }));
    const manager = new RulesetManager(ref());

    await expect(manager.getParsed()).rejects.toMatchObject({ category: "http-status", status: 503 });
    const result = await manager.getParsedCollection();

    expect(result).toEqual({
      ok: false,
      diagnostic: { rulesetId: id, reason: "unavailable", cause: "http-status" },
    });
    expect(local.entries.has(parsedKey)).toBe(false);
  });

  it.each([
    ["not json", "invalid-json"],
    ["null", "schema-mismatch"],
    ['{"classical":[]}', "schema-mismatch"],
  ])("diagnoses corrupt parsed copy %s without fallback", async (stored, cause) => {
    await seedParsed(stored);

    const result = await new RulesetManager(ref()).getParsedCollection();

    expect(result).toEqual({ ok: false, diagnostic: { rulesetId: id, reason: "corrupt-parsed-copy", cause } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(local.put).not.toHaveBeenCalled();
  });

  it("coalesces same-ruleset refreshes and retries after a failed singleflight", async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const manager = new RulesetManager(ref());

    const first = manager.get({ maxAge: 0 });
    const second = manager.get({ maxAge: 0 });
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledOnce();
    resolveFetch?.(new Response("DOMAIN,shared.example"));
    await Promise.all([first, second]);

    fetchMock.mockResolvedValueOnce(new Response("failed", { status: 503 }));
    await expect(manager.get({ maxAge: 0 })).rejects.toMatchObject({ category: "http-status" });
    fetchMock.mockResolvedValueOnce(new Response("DOMAIN,retry.example"));
    await expect(manager.get({ maxAge: 0 })).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("cancels a streaming body over 8MiB without writing KV", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_RULESET_BYTES + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    fetchMock.mockResolvedValue(new Response(body));

    await expect(new RulesetManager(ref()).getParsed({ maxAge: 0 })).rejects.toMatchObject({
      category: "body-too-large",
    });

    expect(cancelled).toBe(true);
    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.has(rawKey)).toBe(false);
    expect(local.entries.has(parsedKey)).toBe(false);
  });

  it("times out an upstream after 30 seconds without writing KV", async () => {
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("sensitive upstream failure")));
        }),
    );

    const pending = new RulesetManager(ref()).getParsed({ maxAge: 0 });
    const assertion = expect(pending).rejects.toMatchObject({ category: "timeout" });
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;

    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.has(rawKey)).toBe(false);
  });
});
