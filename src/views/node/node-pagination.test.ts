import { describe, expect, it } from "vitest";
import { clampNodePage, filterNodesBySource, nodePageCount, nodeSource, paginateNodes } from "./node-pagination";

describe("node management pagination", () => {
  it("separates self-created nodes from subscription-managed nodes", () => {
    const manual = { id: "manual", subscriptionId: null };
    const subscription = { id: "subscription", subscriptionId: "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d001" };

    expect(nodeSource(manual)).toBe("manual");
    expect(nodeSource(subscription)).toBe("subscription");
    expect(filterNodesBySource([manual, subscription], "manual")).toEqual([manual]);
    expect(filterNodesBySource([manual, subscription], "subscription")).toEqual([subscription]);
  });

  it("slices a stable page and clamps empty or out-of-range pages", () => {
    expect(nodePageCount(0, 2)).toBe(1);
    expect(nodePageCount(5, 2)).toBe(3);
    expect(paginateNodes([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
    expect(paginateNodes([1, 2, 3, 4, 5], 99, 2)).toEqual([5]);
    expect(clampNodePage(-2, 5, 2)).toBe(1);
    expect(clampNodePage(99, 5, 2)).toBe(3);
    expect(clampNodePage(1, 0, 2)).toBe(1);
  });
});
