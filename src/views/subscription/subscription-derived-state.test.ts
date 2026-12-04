import { describe, expect, it } from "vitest";
import { collectDerivedStateFailures } from "./subscription-derived-state";

const fulfilled = (value: unknown = undefined): PromiseSettledResult<unknown> => ({ status: "fulfilled", value });
const rejected = (reason: unknown): PromiseSettledResult<unknown> => ({ status: "rejected", reason });

describe("subscription derived state failures", () => {
  it("reads store errors even when the loaders fulfill", () => {
    const nodesError = new Error("nodes failed");
    const tagsError = new Error("tags failed");

    expect(
      collectDerivedStateFailures([
        { label: "节点列表", error: nodesError, result: fulfilled() },
        { label: "标签", error: tagsError, result: fulfilled() },
        { label: "系统通知", error: null, result: fulfilled([]) },
      ]),
    ).toEqual([
      { label: "节点列表", error: nodesError },
      { label: "标签", error: tagsError },
    ]);
  });

  it("retains rejected loader reasons when no store error is available", () => {
    const reason = new Error("request rejected");

    expect(collectDerivedStateFailures([{ label: "系统通知", error: null, result: rejected(reason) }])).toEqual([
      { label: "系统通知", error: reason },
    ]);
  });

  it("returns no failures after every store refreshes successfully", () => {
    expect(
      collectDerivedStateFailures([
        { label: "节点列表", error: null, result: fulfilled() },
        { label: "标签", error: undefined, result: fulfilled() },
        { label: "系统通知", error: null, result: fulfilled([]) },
      ]),
    ).toEqual([]);
  });
});
