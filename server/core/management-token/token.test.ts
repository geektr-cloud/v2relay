import { describe, expect, it } from "vitest";
import {
  generateManagementApiToken,
  hashManagementApiTokenHex,
  isManagementApiToken,
  verifyManagementApiToken,
} from "./token";

describe("management API token", () => {
  it("generates a recognizable 256-bit token and stores only its SHA-256 hash", async () => {
    const token = generateManagementApiToken();
    const other = generateManagementApiToken();
    expect(isManagementApiToken(token)).toBe(true);
    expect(other).not.toBe(token);
    expect(await hashManagementApiTokenHex(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyManagementApiToken(token, await hashManagementApiTokenHex(token))).toBe(true);
    expect(await verifyManagementApiToken(other, await hashManagementApiTokenHex(token))).toBe(false);
  });

  it("fails closed for malformed tokens and hashes", async () => {
    const token = generateManagementApiToken();
    expect(await verifyManagementApiToken("not-a-token", await hashManagementApiTokenHex(token))).toBe(false);
    expect(await verifyManagementApiToken(token, "bad-hash")).toBe(false);
  });
});
