import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { HttpErr } from "@geektr.cloud/acrux-server";
import { authenticateManagementApiToken } from "@server/core/management-token/service";
import { hasAdminSession, hasExplicitSameOrigin } from "@server/core/auth/session";

type AuthVariables = { authMethod: "session" | "bearer" };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const stringBoolean = z.stringbool();
const nonNegativeInteger = z.coerce.number().int().nonnegative();

/** Legacy management GETs that can materialize Node or force cache replacement. */
function isRouteSpecificUnsafeGet(method: string, path: string, query: URLSearchParams): boolean {
  if (method !== "GET") return false;
  const match = /^\/api\/(subscriptions|rulesets|static-files)\/[^/]+\/(content|status|parsed)\/?$/.exec(path);
  if (!match) return false;
  const [, resource, action] = match;
  if (resource === "subscriptions") return action === "content" || action === "status";
  if (action === "status") return false;

  if (action === "content") {
    const forceReload = stringBoolean.safeParse(query.get("force_reload") ?? false);
    if (forceReload.success && forceReload.data) return true;
  }
  if (resource !== "rulesets" || !query.has("max_age")) return false;

  const maxAge = nonNegativeInteger.safeParse(query.get("max_age"));
  return maxAge.success && maxAge.data === 0;
}

export const requireAuth = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  const authorization = c.req.header("authorization");
  if (authorization !== undefined) {
    const token = /^Bearer (.+)$/.exec(authorization)?.[1];
    if (!token || !(await authenticateManagementApiToken(token))) throw HttpErr(401, "unauthorized");
    c.set("authMethod", "bearer");
    return next();
  }

  if (c.req.path.startsWith("/api/auth/")) return next();

  if (!(await hasAdminSession(c))) throw HttpErr(401, "unauthorized");
  const requiresSameOrigin =
    !SAFE_METHODS.has(c.req.method) ||
    isRouteSpecificUnsafeGet(c.req.method, c.req.path, new URL(c.req.url).searchParams);
  if (requiresSameOrigin && !hasExplicitSameOrigin(c)) throw HttpErr(403, "forbidden");
  c.set("authMethod", "session");
  return next();
});

/** Security settings never accept the automation credential. */
export const requirePasskeySession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (c.get("authMethod") !== "session") throw HttpErr(403, "passkey session required");
  return next();
});
