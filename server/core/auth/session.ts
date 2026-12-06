import { env } from "cloudflare:workers";
import type { Context } from "hono";
import { createAuthSession, type AuthSession } from "@geektr.cloud/acrux-auth/server";
import { getSetting, insertSettingIfAbsent } from "@server/core/settings/service";
import { createRetainedSingleflight } from "./singleflight";

/** 唯一可管理后台的 opaque identity；其他有效签名 Session 也不能继承该能力。 */
export const ADMIN_CAPABILITY = "passkey:admin-capability";

const AUTH_SESSION_SECRET_KEY = "auth_session_secret";
const AUTH_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

const randomSecret = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * 首个请求生成随机 32 字节密钥并 insert-only；并发请求随后都 select 同一权威值。
 * 不依赖 env，也不经过公开 settings API。两语句无需 batch：后写者会读到赢家。
 */
const resolveAuthSecret = async (): Promise<string> => {
  await insertSettingIfAbsent(AUTH_SESSION_SECRET_KEY, randomSecret());
  const secret = await getSetting(AUTH_SESSION_SECRET_KEY);
  if (!secret) throw new Error("Auth session secret is unavailable");
  return secret;
};

const loadAuthSecret = createRetainedSingleflight(resolveAuthSecret);
const loadAuthSession = createRetainedSingleflight(async () =>
  createAuthSession({
    secret: await getAuthSecret(),
    maxAge: AUTH_SESSION_MAX_AGE_SECONDS,
  }),
);

/** per-isolate 缓存；singleflight 在失败后清缓存，让后续请求可以重试 D1。 */
export const getAuthSecret = (): Promise<string> => loadAuthSecret();

export const getAuthSession = (): Promise<AuthSession> => loadAuthSession();

export const hasAdminSession = async (c: Context): Promise<boolean> => {
  // Any explicit Authorization selects the automation path; it never falls back to a browser Session.
  if (c.req.header("authorization") !== undefined) return false;
  const session = await getAuthSession();
  return (await session.get(c)) === ADMIN_CAPABILITY;
};

/** 显式公开 origin；生产必须配置，本地缺失时由协议层回退请求 origin。 */
const configuredPublicOrigin = env.PUBLIC_ORIGIN || undefined;

/** 规范化为 `URL.origin`（尾斜杠、默认端口归一）。 */
export const authPublicOrigin = configuredPublicOrigin ? new URL(configuredPublicOrigin).origin : undefined;

/** Session 写操作必须显式携带同源 Origin；缺失、非法与跨域值都拒绝。 */
export const hasExplicitSameOrigin = (c: Context): boolean => {
  const origin = c.req.header("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === (authPublicOrigin ?? new URL(c.req.url).origin);
  } catch {
    return false;
  }
};
