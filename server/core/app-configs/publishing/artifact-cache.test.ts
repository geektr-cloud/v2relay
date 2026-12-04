import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAppConfigArtifact, writeAppConfigArtifact } from "./artifact-cache";

const local = vi.hoisted(() => {
  type ObjectEntry = { body: ArrayBuffer; customMetadata: Record<string, string>; uploaded?: Date };
  const objects = new Map<string, ObjectEntry>();
  const cacheEntries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const head = vi.fn(async (key: string) => {
    const entry = objects.get(key);
    return entry ? { customMetadata: entry.customMetadata } : null;
  });
  const get = vi.fn(async (key: string) => {
    const entry = objects.get(key);
    return entry ? { arrayBuffer: async () => entry.body.slice(0) } : null;
  });
  const put = vi.fn(
    async (key: string, body: ArrayBuffer, options: { onlyIf?: unknown; customMetadata: Record<string, string> }) => {
      if (options.onlyIf && objects.has(key)) return null;
      objects.set(key, { body: body.slice(0), customMetadata: options.customMetadata });
      return { customMetadata: options.customMetadata };
    },
  );
  const remove = vi.fn(async (keys: string | string[]) => {
    for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
  });
  const list = vi.fn(async ({ prefix }: { prefix: string }) => ({
    objects: [...objects.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => ({ key, uploaded: objects.get(key)!.uploaded ?? new Date() })),
    truncated: false,
    cursor: undefined,
  }));
  const match = vi.fn(async (request: Request) => cacheEntries.get(request.url)?.clone());
  const cachePut = vi.fn(async (request: Request, response: Response) => {
    cacheEntries.set(request.url, response.clone());
  });
  const waitUntil = vi.fn((promise: Promise<unknown>) => {
    pending.push(promise);
  });
  return { objects, cacheEntries, pending, head, get, put, remove, list, match, cachePut, waitUntil };
});

vi.mock("cloudflare:workers", () => ({
  env: {
    PUBLIC_ORIGIN: "https://v2relay.example.com",
    blobs: { head: local.head, get: local.get, put: local.put, delete: local.remove, list: local.list },
  },
  waitUntil: local.waitUntil,
}));

vi.stubGlobal("caches", { default: { match: local.match, put: local.cachePut } });

const options = {
  appConfigId: "app-config-id",
  dependencyHash: "a".repeat(64),
  visibility: "public" as const,
};
const body = new TextEncoder().encode("port: 7890\n").buffer as ArrayBuffer;
const sha256 = "b".repeat(64);

beforeEach(() => {
  local.objects.clear();
  local.cacheEntries.clear();
  local.pending.length = 0;
  for (const mock of [
    local.head,
    local.get,
    local.put,
    local.remove,
    local.list,
    local.match,
    local.cachePut,
    local.waitUntil,
  ])
    mock.mockClear();
});

describe("AppConfig artifact storage", () => {
  it("reads R2 metadata without the body for HEAD/304 and uses Cache API for later GET", async () => {
    await writeAppConfigArtifact({ ...options, body, sha256, expiresAt: null });
    local.cacheEntries.clear();
    local.head.mockClear();
    local.get.mockClear();

    const metadata = await readAppConfigArtifact({ ...options, includeBody: false });
    expect(metadata).toMatchObject({ body: null, sha256, size: body.byteLength });
    expect(local.head).toHaveBeenCalledOnce();
    expect(local.get).not.toHaveBeenCalled();

    const get = await readAppConfigArtifact({ ...options, includeBody: true });
    expect(get?.body).toBeDefined();
    expect(new TextDecoder().decode(get!.body!)).toBe("port: 7890\n");
    await Promise.all(local.pending);

    local.head.mockClear();
    local.get.mockClear();
    const cached = await readAppConfigArtifact({ ...options, includeBody: true });
    expect(new TextDecoder().decode(cached!.body!)).toBe("port: 7890\n");
    expect(local.head).not.toHaveBeenCalled();
    expect(local.get).not.toHaveBeenCalled();
  });

  it("falls back to R2 when Cache API fails and never retains a separate memory result", async () => {
    await writeAppConfigArtifact({ ...options, body, sha256, expiresAt: null });
    local.cacheEntries.clear();
    local.match.mockRejectedValueOnce(new Error("Cache API unavailable"));
    local.match.mockRejectedValueOnce(new Error("Cache API unavailable"));

    const first = await readAppConfigArtifact({ ...options, includeBody: true });
    const second = await readAppConfigArtifact({ ...options, includeBody: true });

    expect(first?.sha256).toBe(sha256);
    expect(second?.sha256).toBe(sha256);
    expect(local.get).toHaveBeenCalledTimes(2);
  });

  it("rejects expired or malformed stored metadata", async () => {
    await writeAppConfigArtifact({
      ...options,
      body,
      sha256,
      expiresAt: "2000-01-01T00:00:00.000Z",
    });
    local.cacheEntries.clear();
    expect(await readAppConfigArtifact({ ...options, includeBody: false })).toBeNull();
  });

  it("replaces an invalid existing object instead of failing create-only writes forever", async () => {
    const key = `app-configs/v1/${options.appConfigId}/${options.dependencyHash}.yaml`;
    local.objects.set(key, { body, customMetadata: {} });

    const artifact = await writeAppConfigArtifact({ ...options, body, sha256, expiresAt: null });

    expect(artifact.sha256).toBe(sha256);
    expect(local.remove).toHaveBeenCalledWith(key);
    expect(local.objects.get(key)?.customMetadata).toMatchObject({ sha256, size: String(body.byteLength) });
  });

  it("cleans only artifacts older than the concurrency grace window", async () => {
    const prefix = `app-configs/v1/${options.appConfigId}/`;
    const oldKey = `${prefix}${"c".repeat(64)}.yaml`;
    const recentKey = `${prefix}${"d".repeat(64)}.yaml`;
    const metadata = { sha256, expiresAt: "", size: String(body.byteLength) };
    local.objects.set(oldKey, { body, customMetadata: metadata, uploaded: new Date(Date.now() - 2 * 60 * 60 * 1000) });
    local.objects.set(recentKey, { body, customMetadata: metadata, uploaded: new Date() });

    await writeAppConfigArtifact({ ...options, body, sha256, expiresAt: null });
    await Promise.all(local.pending);

    expect(local.objects.has(oldKey)).toBe(false);
    expect(local.objects.has(recentKey)).toBe(true);
  });

  it("keeps public and preview Cache API entries in separate namespaces", async () => {
    await writeAppConfigArtifact({ ...options, body, sha256, expiresAt: null });
    await writeAppConfigArtifact({ ...options, visibility: "preview", body, sha256, expiresAt: null });
    await Promise.all(local.pending);

    expect([...local.cacheEntries.keys()].sort()).toEqual([
      "https://v2relay.example.com/__v2relay_cache__/preview/v1/app-configs/v1/app-config-id/" +
        `${"a".repeat(64)}.yaml`,
      "https://v2relay.example.com/__v2relay_cache__/public/v1/app-configs/v1/app-config-id/" +
        `${"a".repeat(64)}.yaml`,
    ]);
  });
});
