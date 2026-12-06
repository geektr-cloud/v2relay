import { Hono } from "hono";
import { HttpErr } from "@geektr.cloud/acrux-server";
import { getAuthSession, hasAdminSession, hasExplicitSameOrigin } from "./session";
import { passkeyRoutes } from "./passkey";
import { pubkeyRoutes } from "./pubkey";

/** 仅注册 Passkey 登录、PGP bootstrap 与精确管理能力 Session 状态端点。 */
export const authRoutes = new Hono()
  .post("/logout", async (c) => {
    if (!hasExplicitSameOrigin(c)) throw HttpErr(403, "forbidden");
    const session = await getAuthSession();
    session.clear(c);
    return c.json({ ok: true });
  })
  .get("/me", async (c) => c.json({ authenticated: await hasAdminSession(c) }))
  .route("/passkey", passkeyRoutes)
  .route("/pubkey", pubkeyRoutes);
