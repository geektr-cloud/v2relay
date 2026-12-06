import { beforeEach, describe, expect, it, vi } from "vitest";
import { HonoApiError } from "@geektr.cloud/acrux-core";

const mocks = vi.hoisted(() => ({
  auth: { authenticated: true },
  route: { path: "/nodes", fullPath: "/nodes?filter=active" },
  push: vi.fn(),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => mocks.auth,
}));

vi.mock("@/router", () => ({
  default: {
    currentRoute: { value: mocks.route },
    push: mocks.push,
  },
}));

import { handleUnauthorized, throwIfUnauthorized } from "./api";

beforeEach(() => {
  mocks.auth.authenticated = true;
  mocks.route.path = "/nodes";
  mocks.route.fullPath = "/nodes?filter=active";
  mocks.push.mockReset();
  mocks.push.mockResolvedValue(undefined);
});

describe("shared unauthorized handling", () => {
  it("clears authentication and redirects with the current fullPath", async () => {
    await handleUnauthorized();

    expect(mocks.auth.authenticated).toBe(false);
    expect(mocks.push).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledWith({
      path: "/login",
      query: { next: "/nodes?filter=active" },
    });
  });

  it("clears authentication without redirecting again from login", async () => {
    mocks.route.path = "/login";
    mocks.route.fullPath = "/login?next=%2Fnodes";

    await handleUnauthorized();

    expect(mocks.auth.authenticated).toBe(false);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("coalesces concurrent handling and resets after completion", async () => {
    const first = handleUnauthorized();
    const second = handleUnauthorized();

    expect(second).toBe(first);
    await Promise.all([first, second]);
    expect(mocks.push).toHaveBeenCalledOnce();

    mocks.auth.authenticated = true;
    mocks.route.path = "/tags";
    mocks.route.fullPath = "/tags?selected=a";
    await handleUnauthorized();

    expect(mocks.push).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenLastCalledWith({
      path: "/login",
      query: { next: "/tags?selected=a" },
    });
  });

  it("throws HonoApiError after handling a 401 response", async () => {
    const caught: unknown = await throwIfUnauthorized({ status: 401 }).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(HonoApiError);
    expect(caught).toMatchObject({ status: 401, message: "HTTP 401" });
    expect(mocks.auth.authenticated).toBe(false);
    expect(mocks.push).toHaveBeenCalledOnce();

    await throwIfUnauthorized({ status: 200 });
    expect(mocks.push).toHaveBeenCalledOnce();
  });
});
