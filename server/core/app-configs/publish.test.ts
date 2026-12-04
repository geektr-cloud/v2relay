import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "./schema";

const local = vi.hoisted(() => {
  type Artifact = { body: ArrayBuffer; sha256: string; expiresAt: null; size: number };
  const artifacts = new Map<string, Artifact>();
  const serialize = vi.fn(async () => "port: 7890\n");
  const resolve = vi.fn(async () => ({ hash: "a".repeat(64), expiresAt: null }));
  const read = vi.fn(
    async (options: { appConfigId: string; dependencyHash: string; visibility: string; includeBody: boolean }) => {
      const artifact = artifacts.get(`${options.visibility}:${options.dependencyHash}`);
      return artifact ? { ...artifact, body: options.includeBody ? artifact.body : null } : null;
    },
  );
  const write = vi.fn(
    async (options: {
      dependencyHash: string;
      visibility: string;
      body: ArrayBuffer;
      sha256: string;
      expiresAt: null;
    }) => {
      const artifact = {
        body: options.body,
        sha256: options.sha256,
        expiresAt: null,
        size: options.body.byteLength,
      };
      artifacts.set(`${options.visibility}:${options.dependencyHash}`, artifact);
      return artifact;
    },
  );
  return { artifacts, serialize, resolve, read, write };
});

vi.mock("@server/cache/cacher", () => ({
  cacher: (_hasher: unknown, fn: unknown) => fn,
}));
vi.mock("./publishing/d1-snapshot", () => ({
  D1AppConfigSnapshotAdapter: class {},
}));
vi.mock("./publishing/clash", () => ({
  ClashAppConfigPublisher: class {
    serialize = local.serialize;
  },
}));
vi.mock("./publishing/dependencies", () => ({
  resolveAppConfigDependencies: local.resolve,
}));
vi.mock("./publishing/artifact-cache", () => ({
  readAppConfigArtifact: local.read,
  writeAppConfigArtifact: local.write,
}));

import { publishAppConfig } from "./publish";

const item: AppConfig = {
  id: "config-id",
  name: "Config",
  overrideName: "",
  apiToken: "token",
  template: "port: 7890",
  config: { routes: [] },
  nodeFilter: { type: "none" },
  keepNoResolve: false,
};

beforeEach(() => {
  local.artifacts.clear();
  local.serialize.mockClear().mockResolvedValue("port: 7890\n");
  local.resolve.mockClear().mockResolvedValue({ hash: "a".repeat(64), expiresAt: null });
  local.read.mockClear();
  local.write.mockClear();
});

describe("publishAppConfig artifact delivery", () => {
  it("compiles once and serves subsequent GET, HEAD and 304 without recompilation", async () => {
    const get = await publishAppConfig(item, new Request("https://example.com/sub/token"));
    const etag = get.headers.get("etag");
    expect(get.status).toBe(200);
    expect(await get.text()).toBe("port: 7890\n");
    expect(local.serialize).toHaveBeenCalledOnce();

    const secondGet = await publishAppConfig(item, new Request("https://example.com/sub/token"));
    expect(await secondGet.text()).toBe("port: 7890\n");
    const head = await publishAppConfig(item, new Request("https://example.com/sub/token", { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    const notModified = await publishAppConfig(
      item,
      new Request("https://example.com/sub/token", { headers: { "if-none-match": etag! } }),
    );
    expect(notModified.status).toBe(304);
    expect(await notModified.text()).toBe("");
    expect(local.serialize).toHaveBeenCalledOnce();
    expect(local.write).toHaveBeenCalledOnce();
  });

  it("recompiles when the dependency hash changes", async () => {
    local.resolve
      .mockResolvedValueOnce({ hash: "a".repeat(64), expiresAt: null })
      .mockResolvedValueOnce({ hash: "a".repeat(64), expiresAt: null })
      .mockResolvedValue({ hash: "b".repeat(64), expiresAt: null });
    await publishAppConfig(item);
    local.serialize.mockResolvedValueOnce("port: 7891\n");

    const changed = await publishAppConfig(item);
    expect(await changed.text()).toBe("port: 7891\n");
    expect(local.serialize).toHaveBeenCalledTimes(2);
    expect(local.write).toHaveBeenCalledTimes(2);
  });

  it("retries a compilation whose dependencies changed before publication", async () => {
    local.resolve
      .mockResolvedValueOnce({ hash: "a".repeat(64), expiresAt: null })
      .mockResolvedValueOnce({ hash: "b".repeat(64), expiresAt: null })
      .mockResolvedValueOnce({ hash: "b".repeat(64), expiresAt: null })
      .mockResolvedValueOnce({ hash: "b".repeat(64), expiresAt: null });

    const response = await publishAppConfig(item);
    expect(response.status).toBe(200);
    expect(local.serialize).toHaveBeenCalledTimes(2);
    expect(local.write).toHaveBeenCalledOnce();
    expect(local.write.mock.calls[0]?.[0].dependencyHash).toBe("b".repeat(64));
  });

  it("recompiles instead of failing when a body disappears between metadata and GET reads", async () => {
    const body = new TextEncoder().encode("port: 7890\n").buffer as ArrayBuffer;
    local.artifacts.set(`public:${"a".repeat(64)}`, {
      body,
      sha256: "b".repeat(64),
      expiresAt: null,
      size: body.byteLength,
    });
    local.read
      .mockImplementationOnce(async () => ({
        body: null,
        sha256: "b".repeat(64),
        expiresAt: null,
        size: body.byteLength,
      }))
      .mockImplementationOnce(async () => {
        local.artifacts.clear();
        return null;
      });

    const response = await publishAppConfig(
      item,
      new Request("https://example.com/sub/token", { headers: { "if-none-match": '"does-not-match"' } }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("port: 7890\n");
    expect(local.serialize).toHaveBeenCalledOnce();
  });

  it("uses separate public and management-preview cache namespaces", async () => {
    await publishAppConfig(item, new Request("https://example.com/sub/token"));
    await publishAppConfig(item);

    expect([...local.artifacts.keys()].sort()).toEqual([`preview:${"a".repeat(64)}`, `public:${"a".repeat(64)}`]);
    expect(local.serialize).toHaveBeenCalledTimes(2);
  });
});
