import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_MANIFEST_VERSION,
  RULESET_CACHE_TTL_SECONDS,
  RULESET_PARSER_VERSION,
  cacheKeys,
  sha256Hex,
} from "@server/cache";
import { RuleCollection } from "@server/pkgs/rules";
import { MAX_RULESET_BYTES, RulesetManager, rulesetSourceFingerprint } from "./ruleset-manager";

const local = vi.hoisted(() => {
  type Entry = { value: string | ArrayBuffer };
  const entries = new Map<string, Entry>();
  const cacheEntries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const get = vi.fn(async (key: string) => {
    const entry = entries.get(key);
    if (!entry) return null;
    return {
      text: async () => (typeof entry.value === "string" ? entry.value : new TextDecoder().decode(entry.value)),
      arrayBuffer: async () =>
        typeof entry.value === "string" ? (new TextEncoder().encode(entry.value).buffer as ArrayBuffer) : entry.value,
    };
  });
  const put = vi.fn(async (key: string, value: string | ArrayBuffer) => {
    entries.set(key, { value });
  });
  const remove = vi.fn(async (key: string) => {
    entries.delete(key);
  });
  const cacheMatch = vi.fn(async (request: Request) => cacheEntries.get(request.url)?.clone());
  const cachePut = vi.fn(async (request: Request, response: Response) => {
    cacheEntries.set(request.url, response.clone());
  });
  const waitUntil = vi.fn((promise: Promise<unknown>) => {
    pending.push(promise);
  });
  return { entries, cacheEntries, pending, get, put, remove, cacheMatch, cachePut, waitUntil };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    GITHUB_PROXY: "",
    PUBLIC_ORIGIN: "https://v2relay.test",
    blobs: { get: local.get, put: local.put, delete: local.remove },
  },
  waitUntil: local.waitUntil,
}));
vi.stubGlobal("caches", { default: { match: local.cacheMatch, put: local.cachePut } });

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

const id = "ruleset-id";
const rawKey = cacheKeys.rulesetRaw.manifest(id);
const parsedKey = cacheKeys.rulesetParsed.manifest(id);
const now = "2026-12-04T00:00:00.000Z";
const future = "2026-12-05T00:00:00.000Z";

function ref(overrides: Partial<{ id: string; url: string; rules: string }> = {}) {
  return { id, url: "https://example.com/rules.txt", rules: "", ...overrides };
}

async function seedRaw(
  text: string,
  cachedAt = now,
  source = ref(),
  expiresAt: string | null = future,
): Promise<string> {
  const body = new TextEncoder().encode(text).buffer as ArrayBuffer;
  const contentHash = await sha256Hex(body);
  const cacheStatus = {
    sourceUrl: source.url,
    sourceFingerprint: await rulesetSourceFingerprint(source),
    size: body.byteLength,
    cachedAt,
    contentType: "text/plain; charset=utf-8",
  };
  local.entries.set(cacheKeys.rulesetRaw.blob(contentHash), { value: body });
  local.entries.set(rawKey, {
    value: JSON.stringify({ version: CACHE_MANIFEST_VERSION, contentHash, cacheStatus, expiresAt }),
  });
  return contentHash;
}

async function seedParsed(
  value: string,
  source = ref(),
  rawHash?: string,
  expiresAt: string | null = future,
): Promise<string> {
  const contentHash = await sha256Hex(value);
  const resolvedRawHash = rawHash ?? (await sha256Hex("DOMAIN,default.example"));
  const cacheStatus = {
    cachedAt: now,
    sourceFingerprint: await rulesetSourceFingerprint(source),
    counts: { classical: 0, domain: 0, ipcidr: 0 },
  };
  local.entries.set(cacheKeys.rulesetParsed.blob(contentHash), { value });
  local.entries.set(parsedKey, {
    value: JSON.stringify({
      version: CACHE_MANIFEST_VERSION,
      contentHash,
      cacheStatus,
      expiresAt,
      rawHash: resolvedRawHash,
      parserVersion: RULESET_PARSER_VERSION,
    }),
  });
  return contentHash;
}

beforeEach(() => {
  local.entries.clear();
  local.cacheEntries.clear();
  local.pending.length = 0;
  local.get.mockClear();
  local.put.mockClear();
  local.remove.mockClear();
  local.cacheMatch.mockReset().mockImplementation(async (request) => local.cacheEntries.get(request.url)?.clone());
  local.cachePut.mockReset().mockImplementation(async (request, response) => {
    local.cacheEntries.set(request.url, response.clone());
  });
  local.waitUntil.mockClear();
  fetchMock.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("RulesetManager parsed copy", () => {
  it("returns a hit without fetching or rewriting and exposes the parsed version", async () => {
    const collection = RuleCollection.fromRuleList("DOMAIN,hit.example\nGEOIP,CN");
    const rawHash = await seedRaw("DOMAIN,hit.example\nGEOIP,CN");
    const contentHash = await seedParsed(collection.toJSON(), ref(), rawHash);

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected parsed copy hit");
    expect(result.parsedCopy).toEqual({ status: "hit" });
    expect(result.version).toEqual({ contentHash, expiresAt: future });
    expect(result.collection.toGroups()).toEqual(collection.toGroups());
    expect(local.put).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves a publication version from manifests without reading or deserializing the parsed body", async () => {
    const collection = RuleCollection.fromRuleList("DOMAIN,hit.example\nMATCH,auto");
    const rawHash = await seedRaw("DOMAIN,hit.example\nMATCH,auto");
    const contentHash = await seedParsed(collection.toJSON(), ref(), rawHash);
    const fromJson = vi.spyOn(RuleCollection, "fromJson");

    const result = await new RulesetManager(ref()).getParsedVersion();

    expect(result).toEqual({ ok: true, version: { contentHash, expiresAt: future } });
    expect(local.get.mock.calls.map(([key]) => key).sort()).toEqual([rawKey, parsedKey].sort());
    expect(fromJson).not.toHaveBeenCalled();
    expect(local.cacheMatch).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    fromJson.mockRestore();
  });

  it("returns a miss, reuses raw cache, and writes the parsed copy", async () => {
    await seedRaw("DOMAIN,fresh.example\nIP-CIDR,192.0.2.0/24");

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected parsed copy miss");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.version.contentHash).toBe(await sha256Hex(result.collection.toJSON()));
    expect(result.version.expiresAt).toBe(future);
    expect(result.collection.toGroups()).toEqual({
      classical: [],
      domain: ["fresh.example"],
      ipcidr: ["192.0.2.0/24"],
    });
    if (result.parsedCopy.status !== "miss") throw new Error("expected miss details");
    expect(result.parsedCopy.parsedStatus.counts).toEqual({ classical: 0, domain: 1, ipcidr: 1 });
    const manifest = JSON.parse(String(local.entries.get(parsedKey)?.value));
    expect(manifest.contentHash).toBe(result.version.contentHash);
    expect(manifest.rawHash).toBe(await sha256Hex("DOMAIN,fresh.example\nIP-CIDR,192.0.2.0/24"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps fresh raw cache under maxAge", async () => {
    await seedRaw("DOMAIN,fresh.example");

    const result = await new RulesetManager(ref()).getParsed({ maxAge: 60 });

    expect(result.parsed.domain).toEqual(["fresh.example"]);
    expect(fetchMock).not.toHaveBeenCalled();
    const manifest = JSON.parse(String(local.entries.get(parsedKey)?.value));
    expect(manifest.cacheStatus.cachedAt).toBe(now);
  });

  it("coalesces concurrent parsing of the same raw generation without retaining the result", async () => {
    await seedRaw("DOMAIN,shared.example");

    const [first, second] = await Promise.all([
      new RulesetManager(ref()).getParsed(),
      new RulesetManager(ref()).getParsed(),
    ]);

    expect(first.collection.toJSON()).toBe(second.collection.toJSON());
    expect(local.put).toHaveBeenCalledTimes(2);
    await new RulesetManager(ref()).getParsed();
    expect(local.put).toHaveBeenCalledTimes(4);
  });

  it("refreshes stale raw cache before parsing and writing", async () => {
    await seedRaw("DOMAIN,stale.example", "2026-12-03T23:00:00.000Z");
    fetchMock.mockResolvedValue(
      new Response("DOMAIN,upstream.example", { headers: { "content-type": "text/plain; charset=utf-8" } }),
    );

    const result = await new RulesetManager(ref()).getParsed({ maxAge: 60 });

    expect(result.parsed.domain).toEqual(["upstream.example"]);
    expect(result.parsedStatus.counts).toEqual({ classical: 0, domain: 1, ipcidr: 0 });
    expect(fetchMock).toHaveBeenCalledOnce();
    const raw = JSON.parse(String(local.entries.get(rawKey)?.value));
    expect(raw.cacheStatus).toMatchObject({
      cachedAt: now,
      sourceUrl: "https://example.com/rules.txt",
      sourceFingerprint: await rulesetSourceFingerprint(ref()),
    });
    expect(raw.expiresAt).toBe(future);
  });

  it("refreshes an absolutely expired raw snapshot even without maxAge", async () => {
    await seedRaw("DOMAIN,expired.example", now, ref(), "2026-12-03T23:59:59.000Z");
    fetchMock.mockResolvedValue(new Response("DOMAIN,replacement.example"));

    const result = await new RulesetManager(ref()).get();

    expect(await result.response.text()).toBe("DOMAIN,replacement.example");
    expect(result.response.headers.get("etag")).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("keeps an unexpired parsed generation when raw expires independently", async () => {
    const collection = RuleCollection.fromRuleList("DOMAIN,independent-ttl.example");
    const rawHash = await seedRaw("DOMAIN,independent-ttl.example", now, ref(), "2026-12-03T23:59:59.000Z");
    const contentHash = await seedParsed(collection.toJSON(), ref(), rawHash, future);

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected independent parsed hit");
    expect(result.parsedCopy.status).toBe("hit");
    expect(result.version).toEqual({ contentHash, expiresAt: future });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("parses inline rules on a miss without fetching or writing raw cache", async () => {
    const result = await new RulesetManager(
      ref({ url: "", rules: "DOMAIN,inline.example\nGEOIP,CN" }),
    ).getParsedCollection();

    if (!result.ok) throw new Error("expected inline parsed copy");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.version.expiresAt).toBe(future);
    expect(result.collection.toGroups()).toEqual({
      classical: ["GEOIP,CN"],
      domain: ["inline.example"],
      ipcidr: [],
    });
    expect(local.entries.has(rawKey)).toBe(false);
    expect(JSON.parse(String(local.entries.get(parsedKey)?.value)).rawHash).toBe(
      await sha256Hex("DOMAIN,inline.example\nGEOIP,CN"),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rebuilds a parsed copy when the remote source URL changes", async () => {
    const oldRef = ref({ url: "https://old.example.com/rules.txt" });
    const rawHash = await seedRaw("DOMAIN,old.example", now, oldRef);
    await seedParsed(RuleCollection.fromRuleList("DOMAIN,old.example").toJSON(), oldRef, rawHash);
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
    const rawHash = await seedRaw("DOMAIN,old.example");
    await seedParsed(RuleCollection.fromRuleList("DOMAIN,old.example").toJSON(), ref(), rawHash);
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

  it("does not pair a new raw manifest with an old parsed generation", async () => {
    const oldRawHash = await seedRaw("DOMAIN,old.example");
    await seedParsed(RuleCollection.fromRuleList("DOMAIN,old.example").toJSON(), ref(), oldRawHash);
    await seedRaw("DOMAIN,new.example");

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected rebuilt parsed copy");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.collection.toGroups().domain).toEqual(["new.example"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rebuilds an absolutely expired parsed copy without refreshing unexpired raw content", async () => {
    const collection = RuleCollection.fromRuleList("DOMAIN,expired-parsed.example");
    const rawHash = await seedRaw("DOMAIN,expired-parsed.example");
    await seedParsed(collection.toJSON(), ref(), rawHash, "2026-12-03T23:59:59.000Z");

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected rebuilt parsed copy");
    expect(result.parsedCopy.status).toBe("miss");
    expect(result.version.expiresAt).toBe(future);
    expect(result.collection.toGroups().domain).toEqual(["expired-parsed.example"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to the R2 parsed blob when Cache API reads and writes fail", async () => {
    const collection = RuleCollection.fromRuleList("DOMAIN,r2-fallback.example");
    const rawHash = await seedRaw("DOMAIN,r2-fallback.example");
    const contentHash = await seedParsed(collection.toJSON(), ref(), rawHash);
    local.cacheMatch.mockRejectedValue(new Error("cache unavailable"));
    local.cachePut.mockRejectedValue(new Error("cache read only"));

    const result = await new RulesetManager(ref()).getParsedCollection();

    if (!result.ok) throw new Error("expected R2 fallback hit");
    expect(result.parsedCopy.status).toBe("hit");
    expect(result.version).toEqual({ contentHash, expiresAt: future });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(local.put).not.toHaveBeenCalled();
    await Promise.all(local.pending);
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
    const rawHash = await seedRaw("DOMAIN,default.example");
    await seedParsed(stored, ref(), rawHash);

    const result = await new RulesetManager(ref()).getParsedCollection();

    expect(result).toEqual({ ok: false, diagnostic: { rulesetId: id, reason: "corrupt-parsed-copy", cause } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(local.put).not.toHaveBeenCalled();
  });

  it("coalesces same-ruleset refreshes, returns independent bodies, and retries after failure", async () => {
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
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    resolveFetch?.(new Response("DOMAIN,shared.example"));
    const results = await Promise.all([first, second]);
    expect(await Promise.all(results.map((result) => result.response.text()))).toEqual([
      "DOMAIN,shared.example",
      "DOMAIN,shared.example",
    ]);

    fetchMock.mockResolvedValueOnce(new Response("failed", { status: 503 }));
    await expect(manager.get({ maxAge: 0 })).rejects.toMatchObject({ category: "http-status" });
    fetchMock.mockResolvedValueOnce(new Response("DOMAIN,retry.example"));
    await expect(manager.get({ maxAge: 0 })).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("cancels a streaming body over 8MiB without writing R2", async () => {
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

  it("times out an upstream after 30 seconds without writing R2", async () => {
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("sensitive upstream failure")));
        }),
    );

    const pending = new RulesetManager(ref()).getParsed({ maxAge: 0 });
    const assertion = expect(pending).rejects.toMatchObject({ category: "timeout" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;

    expect(local.put).not.toHaveBeenCalled();
    expect(local.entries.has(rawKey)).toBe(false);
  });

  it("uses independent 24-hour raw and parsed expirations", async () => {
    vi.setSystemTime("2026-12-04T01:02:03.000Z");
    fetchMock.mockResolvedValue(new Response("DOMAIN,ttl.example"));

    const result = await new RulesetManager(ref()).getParsed({ maxAge: 0 });

    const expected = new Date(Date.now() + RULESET_CACHE_TTL_SECONDS * 1000).toISOString();
    expect(JSON.parse(String(local.entries.get(rawKey)?.value)).expiresAt).toBe(expected);
    expect(result.version.expiresAt).toBe(expected);
  });
});
