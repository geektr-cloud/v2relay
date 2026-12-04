import { getSetting, insertSettingIfAbsent, updateSettingIfCurrent } from "@server/core/settings/service";
import {
  MANAGEMENT_API_TOKEN_KEY,
  storedManagementApiToken,
  type ConfiguredManagementApiTokenStatus,
  type ManagementApiTokenSecret,
  type ManagementApiTokenStatus,
  type StoredManagementApiToken,
} from "./schema";
import { generateManagementApiToken, hashManagementApiTokenHex, verifyManagementApiToken } from "./token";

export class ManagementApiTokenConflictError extends Error {
  constructor() {
    super("Management API token changed concurrently");
    this.name = "ManagementApiTokenConflictError";
  }
}

interface StoredTokenRow {
  raw: string;
  record: StoredManagementApiToken;
}

const readStoredTokenRow = async (): Promise<StoredTokenRow | null> => {
  const raw = await getSetting(MANAGEMENT_API_TOKEN_KEY);
  if (raw === null) return null;
  try {
    return { raw, record: storedManagementApiToken.parse(JSON.parse(raw)) };
  } catch {
    throw new Error("Corrupted management API token storage");
  }
};

const readStoredToken = async (): Promise<StoredManagementApiToken | null> =>
  (await readStoredTokenRow())?.record ?? null;

const publicStatus = (record: StoredManagementApiToken): ConfiguredManagementApiTokenStatus => ({
  configured: true,
  enabled: record.enabled,
  suffix: record.suffix,
  createdAt: record.createdAt,
  rotatedAt: record.rotatedAt,
  stateChangedAt: record.stateChangedAt,
});

export const getManagementApiTokenStatus = async (): Promise<ManagementApiTokenStatus> => {
  const record = await readStoredToken();
  return record ? publicStatus(record) : { configured: false };
};

const makeRecord = async (enabled: boolean, previous?: StoredManagementApiToken) => {
  const token = generateManagementApiToken();
  const now = new Date().toISOString();
  const record: StoredManagementApiToken = {
    hash: await hashManagementApiTokenHex(token),
    suffix: token.slice(-4),
    enabled,
    createdAt: previous?.createdAt ?? now,
    rotatedAt: now,
    stateChangedAt: previous?.stateChangedAt ?? now,
  };
  return { token, record };
};

const secretResponse = (token: string, record: StoredManagementApiToken): ManagementApiTokenSecret => ({
  ...publicStatus(record),
  token,
});

export const createManagementApiToken = async (): Promise<ManagementApiTokenSecret | null> => {
  const { token, record } = await makeRecord(true);
  const raw = JSON.stringify(record);
  await insertSettingIfAbsent(MANAGEMENT_API_TOKEN_KEY, raw);
  const winner = await readStoredToken();
  return winner?.hash === record.hash ? secretResponse(token, record) : null;
};

export const rotateManagementApiToken = async (): Promise<ManagementApiTokenSecret | null> => {
  const previous = await readStoredTokenRow();
  if (!previous) return null;
  const { token, record } = await makeRecord(previous.record.enabled, previous.record);
  if (!(await updateSettingIfCurrent(MANAGEMENT_API_TOKEN_KEY, previous.raw, JSON.stringify(record)))) {
    throw new ManagementApiTokenConflictError();
  }
  return secretResponse(token, record);
};

export const setManagementApiTokenEnabled = async (enabled: boolean): Promise<ManagementApiTokenStatus | null> => {
  const previous = await readStoredTokenRow();
  if (!previous) return null;
  const next = {
    ...previous.record,
    enabled,
    stateChangedAt: previous.record.enabled === enabled ? previous.record.stateChangedAt : new Date().toISOString(),
  };
  if (!(await updateSettingIfCurrent(MANAGEMENT_API_TOKEN_KEY, previous.raw, JSON.stringify(next)))) {
    throw new ManagementApiTokenConflictError();
  }
  return publicStatus(next);
};

export const authenticateManagementApiToken = async (token: string): Promise<boolean> => {
  const record = await readStoredToken();
  if (!record?.enabled) return false;
  return verifyManagementApiToken(token, record.hash);
};
