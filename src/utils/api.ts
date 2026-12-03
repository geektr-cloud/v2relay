import { type ClientResponse, hc } from "hono/client";
import type { AppType } from "@server/index";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { HonoApiError } from "@acrux/core";

export const client = hc<AppType>("/");
export type AppResponse<T> = Promise<ClientResponse<T, ContentfulStatusCode, "json">>;

let unauthorizedHandling: Promise<void> | undefined;

export function handleUnauthorized(): Promise<void> {
  unauthorizedHandling ??= (async () => {
    const [{ useAuthStore }, { default: router }] = await Promise.all([import("@/stores/auth"), import("@/router")]);
    useAuthStore().authenticated = false;
    const current = router.currentRoute.value;
    if (current.path !== "/login") {
      await router.push({ path: "/login", query: { next: current.fullPath } });
    }
  })().finally(() => {
    unauthorizedHandling = undefined;
  });
  return unauthorizedHandling;
}

export async function throwIfUnauthorized(res: { status: number }): Promise<void> {
  if (res.status !== 401) return;
  await handleUnauthorized();
  throw new HonoApiError(res.status, `HTTP ${res.status}`);
}

export async function rpc<T>(call: Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>): Promise<T> {
  const res = await call;
  if (res.status === 204) return undefined as T;
  await throwIfUnauthorized(res);
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}
