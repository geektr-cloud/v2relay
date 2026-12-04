import { rpc } from "@/utils/api";
import type { ManagementApiTokenSecret, ManagementApiTokenStatus, PasskeyList } from "./types";

const request = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return rpc<T>(Promise.resolve(response));
};

const passkeyPath = (id: string) => `/api/settings/passkeys/${encodeURIComponent(id)}`;

export const listPasskeys = () => request<PasskeyList>("/api/settings/passkeys");

export const renamePasskey = (id: string, name: string) => request<{ ok: boolean }>(passkeyPath(id), "PATCH", { name });

export const deletePasskey = (id: string) => request<{ ok: boolean }>(passkeyPath(id), "DELETE");

export const getManagementApiToken = () => request<ManagementApiTokenStatus>("/api/settings/api-token");

export const createManagementApiToken = () => request<ManagementApiTokenSecret>("/api/settings/api-token", "POST");

export const rotateManagementApiToken = () =>
  request<ManagementApiTokenSecret>("/api/settings/api-token/rotate", "POST");

export const setManagementApiTokenEnabled = (enabled: boolean) =>
  request<ManagementApiTokenStatus>("/api/settings/api-token/enabled", "PATCH", { enabled });
