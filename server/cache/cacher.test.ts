import { describe, expect, it, vi } from "vitest";
import { cacher } from "./cacher";

describe("cacher", () => {
  it("coalesces only in-flight executions and retries rejected executions", async () => {
    let resolveFirst: ((value: string) => void) | undefined;
    const fn = vi
      .fn<(value: string) => Promise<string>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error("failed"))
      .mockResolvedValueOnce("retried")
      .mockResolvedValueOnce("new execution");
    const run = cacher((value: string) => value, fn);

    const first = run("same");
    const shared = run("same");
    resolveFirst?.("first");
    await expect(Promise.all([first, shared])).resolves.toEqual(["first", "first"]);

    await expect(run("same")).rejects.toThrow("failed");
    await expect(run("same")).resolves.toBe("retried");
    await expect(run("same")).resolves.toBe("new execution");
    expect(fn).toHaveBeenCalledTimes(4);
  });
});
