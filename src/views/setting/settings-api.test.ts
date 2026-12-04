import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createManagementApiToken,
  deletePasskey,
  getManagementApiToken,
  listPasskeys,
  renamePasskey,
  rotateManagementApiToken,
  setManagementApiTokenEnabled,
} from "./settings-api";

const fetchMock = vi.fn<typeof fetch>();
const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => jsonResponse({ ok: true, items: [] }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("settings API", () => {
  it("uses the passkey management endpoints and encodes credential IDs", async () => {
    await listPasskeys();
    await renamePasskey("credential/with spaces", " 设备名 ");
    await deletePasskey("credential/with spaces");

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method])).toEqual([
      ["/api/settings/passkeys", "GET"],
      ["/api/settings/passkeys/credential%2Fwith%20spaces", "PATCH"],
      ["/api/settings/passkeys/credential%2Fwith%20spaces", "DELETE"],
    ]);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      credentials: "same-origin",
      body: JSON.stringify({ name: " 设备名 " }),
      headers: { accept: "application/json", "content-type": "application/json" },
    });
  });

  it("uses the Management API Token lifecycle endpoints", async () => {
    await getManagementApiToken();
    await createManagementApiToken();
    await rotateManagementApiToken();
    await setManagementApiTokenEnabled(false);

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method])).toEqual([
      ["/api/settings/api-token", "GET"],
      ["/api/settings/api-token", "POST"],
      ["/api/settings/api-token/rotate", "POST"],
      ["/api/settings/api-token/enabled", "PATCH"],
    ]);
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({
      credentials: "same-origin",
      body: JSON.stringify({ enabled: false }),
      headers: { accept: "application/json", "content-type": "application/json" },
    });
  });

  it("preserves the one-time token in create and rotate responses", async () => {
    const secret = {
      configured: true,
      enabled: true,
      suffix: "abcd",
      createdAt: "2026-12-04T00:00:00.000Z",
      rotatedAt: "2026-12-04T00:00:00.000Z",
      stateChangedAt: "2026-12-04T00:00:00.000Z",
      token: "complete-secret",
    };
    fetchMock.mockImplementation(async () => jsonResponse(secret));

    await expect(createManagementApiToken()).resolves.toEqual(secret);
    await expect(rotateManagementApiToken()).resolves.toEqual(secret);
  });
});
