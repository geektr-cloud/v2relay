import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ value: null as string | null, allowSwap: true }));

vi.mock("@server/core/settings/service", () => ({
  getSetting: vi.fn(async () => store.value),
  insertSettingIfAbsent: vi.fn(async (_key: string, value: string) => {
    await Promise.resolve();
    if (store.value === null) store.value = value;
  }),
  updateSettingIfCurrent: vi.fn(async (_key: string, currentValue: string, nextValue: string) => {
    if (!store.allowSwap || store.value !== currentValue) return false;
    store.value = nextValue;
    return true;
  }),
}));

import {
  createManagementApiToken,
  ManagementApiTokenConflictError,
  rotateManagementApiToken,
  setManagementApiTokenEnabled,
} from "./service";
import type { StoredManagementApiToken } from "./schema";

const existingRecord = (): StoredManagementApiToken => ({
  hash: "a".repeat(64),
  suffix: "abcd",
  enabled: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  rotatedAt: "2026-01-01T00:00:00.000Z",
  stateChangedAt: "2026-01-01T00:00:00.000Z",
});

beforeEach(() => {
  store.value = null;
  store.allowSwap = true;
});

describe("management API token concurrency", () => {
  it("returns only the insert-only winner plaintext and never persists plaintext", async () => {
    const results = await Promise.all([createManagementApiToken(), createManagementApiToken()]);
    expect(results.filter((result) => result === null)).toHaveLength(1);
    const winner = results.find((result) => result !== null);
    expect(winner?.token).toMatch(/^v2r_/);
    expect(store.value).not.toBeNull();
    expect(store.value).not.toContain(winner?.token);
  });

  it("rejects a stale rotation instead of returning an unverifiable token", async () => {
    store.value = JSON.stringify(existingRecord());
    store.allowSwap = false;
    await expect(rotateManagementApiToken()).rejects.toBeInstanceOf(ManagementApiTokenConflictError);
  });

  it("rejects a stale enable change instead of overwriting a concurrent state", async () => {
    store.value = JSON.stringify(existingRecord());
    store.allowSwap = false;
    await expect(setManagementApiTokenEnabled(false)).rejects.toBeInstanceOf(ManagementApiTokenConflictError);
  });
});
