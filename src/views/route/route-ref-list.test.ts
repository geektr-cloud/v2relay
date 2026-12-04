import { describe, expect, it } from "vitest";
import { moveRouteRef } from "./route-ref-list";

describe("moveRouteRef", () => {
  it("moves one item without mutating the source order", () => {
    const source = ["first", "second", "third"];

    expect(moveRouteRef(source, 1, -1)).toEqual(["second", "first", "third"]);
    expect(moveRouteRef(source, 1, 1)).toEqual(["first", "third", "second"]);
    expect(source).toEqual(["first", "second", "third"]);
  });

  it("rejects moves beyond either boundary", () => {
    const source = ["first", "second"];

    expect(moveRouteRef(source, 0, -1)).toBeNull();
    expect(moveRouteRef(source, 1, 1)).toBeNull();
    expect(source).toEqual(["first", "second"]);
  });

  it("rejects invalid source positions", () => {
    expect(moveRouteRef(["first"], -1, 1)).toBeNull();
    expect(moveRouteRef(["first"], 1, -1)).toBeNull();
    expect(moveRouteRef(["first"], 0.5, 1)).toBeNull();
  });
});
