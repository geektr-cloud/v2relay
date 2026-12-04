import { createMiddleware } from "hono/factory";
import { HttpErr } from "@acrux/server";
import { authenticateManagementApiToken } from "@server/core/management-token/service";
import { ADMIN_CAPABILITY, authPublicOrigin, getAuthSession } from "@server/core/auth/session";

type AuthVariables = { authMethod: "session" | "bearer" };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const hasExplicitSameOrigin = (rawOrigin: string | undefined, requestUrl: string): boolean => {
  if (!rawOrigin) return false;
  try {
    return new URL(rawOrigin).origin === (authPublicOrigin ?? new URL(requestUrl).origin);
  } catch {
    return false;
  }
};

export const requireAuth = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  const authorization = c.req.header("authorization");
  if (authorization !== undefined) {
    const token = /^Bearer (.+)$/.exec(authorization)?.[1];
    if (!token || !(await authenticateManagementApiToken(token))) throw HttpErr(401, "unauthorized");
    c.set("authMethod", "bearer");
    return next();
  }

  if (c.req.path.startsWith("/api/auth/")) return next();

  const session = await getAuthSession();
  if ((await session.get(c)) !== ADMIN_CAPABILITY) throw HttpErr(401, "unauthorized");
  if (!SAFE_METHODS.has(c.req.method) && !hasExplicitSameOrigin(c.req.header("origin"), c.req.url)) {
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
