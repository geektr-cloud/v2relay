import { beforeEach, describe, expect, it, vi } from "vitest";
import { TagMatcher } from "./tag-matcher";

const local = vi.hoisted(() => {
  const from = vi.fn();
  const select = vi.fn(() => ({ from }));
  return { from, select };
});

vi.mock("@server/db", () => ({ db: { select: local.select } }));

beforeEach(() => {
  local.from.mockReset();
  local.select.mockClear();
});

describe("TagMatcher freshness and singleflight", () => {
  it("reloads tags for every sequential materialization and preserves region matches", async () => {
    local.from
      .mockResolvedValueOnce([{ name: "Premium", keywords: ["premium"] }])
      .mockResolvedValueOnce([{ name: "Replacement", keywords: ["replacement"] }]);
    const matcher = new TagMatcher();

    await matcher.ready();
    expect(matcher.match("Premium Berlin")).toEqual(
      expect.arrayContaining(["Premium", "region:柏林", "region:德国", "region:欧洲"]),
    );
    await matcher.ready();

    expect(local.from).toHaveBeenCalledTimes(2);
    expect(matcher.match("premium")).not.toContain("Premium");
    expect(matcher.match("replacement")).toContain("Replacement");
  });

  it("shares only the in-flight load", async () => {
    let resolveLoad: ((items: Array<{ name: string; keywords: string[] }>) => void) | undefined;
    local.from.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const matcher = new TagMatcher();

    const first = matcher.ready();
    const second = matcher.ready();
    expect(local.from).toHaveBeenCalledOnce();
    resolveLoad?.([]);
    await Promise.all([first, second]);

    local.from.mockResolvedValueOnce([]);
    await matcher.ready();
    expect(local.from).toHaveBeenCalledTimes(2);
  });

  it("clears a failed load so the next materialization can retry", async () => {
    local.from
      .mockRejectedValueOnce(new Error("sensitive database detail"))
      .mockResolvedValueOnce([{ name: "Recovered", keywords: ["recovered"] }]);
    const matcher = new TagMatcher();

    await expect(matcher.ready()).rejects.toThrow("sensitive database detail");
    await matcher.ready();

    expect(local.from).toHaveBeenCalledTimes(2);
    expect(matcher.match("recovered")).toContain("Recovered");
  });
});
