import { Hono, type Context } from "hono";
import { HttpErr } from "@acrux/server";
import { isAdminIdentity } from "./identity";
import { authPublicOrigin, getAuthSession } from "./session";
import { passkeyRoutes } from "./passkey";
import { pubkeyRoutes } from "./pubkey";

/** logout 必须显式携带与公开 origin（未配置则当前请求 origin）同源的 Origin。 */
const hasSameOrigin = (c: Context): boolean => {
  const origin = c.req.header("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === (authPublicOrigin ?? new URL(c.req.url).origin);
  } catch {
    return false;
  }
};

/** 仅注册 Passkey 登录、PGP bootstrap 与精确管理能力 Session 状态端点。 */
export const authRoutes = new Hono()
  .post("/logout", async (c) => {
    if (!hasSameOrigin(c)) throw HttpErr(403, "forbidden");
    const session = await getAuthSession();
    session.clear(c);
    return c.json({ ok: true });
  })
  .get("/me", async (c) => {
    if (c.req.header("authorization") !== undefined) return c.json({ authenticated: false });
    const session = await getAuthSession();
    const identity = await session.get(c);
    return c.json({ authenticated: isAdminIdentity(identity) });
  })
  .route("/passkey", passkeyRoutes)
  .route("/pubkey", pubkeyRoutes);
