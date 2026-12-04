import { describe, expect, it, vi } from "vitest";
import type { Protocol } from "@server/pkgs/protocols/types";
import { copyNodeExport } from "./node-export";

const protocol = (overrides: Partial<Protocol> = {}): Protocol =>
  ({
    toUrl: () => "scheme://node",
    toClash: () => ({ server: "example.com", port: 443 }),
    toV2Ray: () => ({ address: "example.com", port: 443 }),
    ...overrides,
  }) as Protocol;

describe("copyNodeExport", () => {
  it("copies the URL only after serialization", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await copyNodeExport(protocol(), "url", writeText);

    expect(writeText).toHaveBeenCalledWith("scheme://node");
  });

  it("keeps Clash YAML loading on demand", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await copyNodeExport(protocol(), "clash", writeText);

    expect(writeText).toHaveBeenCalledWith("server: example.com\nport: 443\n");
  });

  it("copies formatted V2Ray JSON", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await copyNodeExport(protocol(), "v2ray", writeText);

    expect(writeText).toHaveBeenCalledWith(JSON.stringify({ address: "example.com", port: 443 }, null, 2));
  });

  it("does not write when the requested conversion is unsupported", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await expect(copyNodeExport(protocol({ toClash: () => null }), "clash", writeText)).rejects.toThrow(
      "当前节点不支持 Clash 导出",
    );
    expect(writeText).not.toHaveBeenCalled();
  });

  it("propagates clipboard failure instead of reporting success", async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException("Denied", "NotAllowedError"));

    await expect(copyNodeExport(protocol(), "url", writeText)).rejects.toThrow("Denied");
  });
});
