import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@geektr.cloud/acrux-auth", () => ({
  authenticatePasskey: vi.fn(),
  getPasskeyStatus: vi.fn(),
}));

import { useAuthStore } from "./auth";

const fetchMock = vi.fn();

beforeEach(() => {
  setActivePinia(createPinia());
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("logout", () => {
  it("clears authentication only after the server confirms success", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    const auth = useAuthStore();
    auth.authenticated = true;

    await auth.logout();

    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
    expect(auth.authenticated).toBe(false);
  });

  it("keeps authentication when the server rejects logout", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const auth = useAuthStore();
    auth.authenticated = true;

    await expect(auth.logout()).rejects.toThrow("Logout failed with status 500");
    expect(auth.authenticated).toBe(true);
  });

  it("keeps authentication when the logout result is unknown", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    const auth = useAuthStore();
    auth.authenticated = true;

    await expect(auth.logout()).rejects.toThrow("offline");
    expect(auth.authenticated).toBe(true);
  });
});
