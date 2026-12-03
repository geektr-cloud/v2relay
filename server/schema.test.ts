import { describe, expect, it } from "vitest";
import { normalizeIsoTimestamp } from "./schema";

describe("normalizeIsoTimestamp", () => {
  it.each([
    ["2024-01-02 03:04:05", "2024-01-02T03:04:05.000Z"],
    ["2024-01-02 03:04:05.123", "2024-01-02T03:04:05.123Z"],
    ["2024-01-02T03:04:05+00:00", "2024-01-02T03:04:05.000Z"],
    ["2024-01-02T03:04:05.123Z", "2024-01-02T03:04:05.123Z"],
    ["2024-01-02T11:04:05+08:00", "2024-01-02T03:04:05.000Z"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeIsoTimestamp(input)).toBe(expected);
  });

  it("rejects values without a supported date-time shape", () => {
    expect(() => normalizeIsoTimestamp("2024-01-02")).toThrow("Invalid timestamp");
    expect(() => normalizeIsoTimestamp("not-a-date")).toThrow("Invalid timestamp");
  });
});
