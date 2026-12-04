import { describe, expect, it } from "vitest";
import { ADMIN_CAPABILITY, isAdminIdentity } from "./identity";

describe("admin capability identity", () => {
  it("accepts only the exact Passkey admin capability", () => {
    expect(ADMIN_CAPABILITY).toBe("passkey:admin-capability");
    expect(isAdminIdentity(ADMIN_CAPABILITY)).toBe(true);
  });

  it("rejects missing, partial and other identities", () => {
    for (const identity of [
      undefined,
      "",
      "passkey:root",
      "passkey:admin-capability:extra",
      "userpass:admin-capability",
    ]) {
      expect(isAdminIdentity(identity)).toBe(false);
    }
  });
});
