import { createMiddleware } from "hono/factory";
import { HttpErr } from "@acrux/server";
import { authenticateManagementApiToken } from "@server/core/management-token/service";
import { hasAdminSession, hasExplicitSameOrigin } from "@server/core/auth/session";

type AuthVariables = { authMethod: "session" | "bearer" };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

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
  if (!SAFE_METHODS.has(c.req.method) && !hasExplicitSameOrigin(c)) {
    throw HttpErr(403, "forbidden");
  }
  c.set("authMethod", "session");
  return next();
});

/** Security settings never accept the automation credential. */
export const requirePasskeySession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (c.get("authMethod") !== "session") throw HttpErr(403, "passkey session required");
  return next();
});
