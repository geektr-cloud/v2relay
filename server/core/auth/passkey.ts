import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { createPasskeyCredentialStore, createPasskeyRoutes, type PasskeyCredentialStore } from "@acrux/auth/server";
import { allowsAnonymousRegistration, type PasskeyConfiguration } from "./passkey-credential";
import { readPasskeyConfiguration } from "./passkey-storage";
import { forwardAuthRequest } from "./forward";
import { ADMIN_CAPABILITY } from "./identity";
import { authPublicOrigin, getAuthSecret, getAuthSession, hasAdminSession } from "./session";

export const PASSKEY_MOUNT_PATH = "/api/auth/passkey";

const REGISTRATION_PATHS = new Set([`${PASSKEY_MOUNT_PATH}/register/options`, `${PASSKEY_MOUNT_PATH}/register/verify`]);

interface PasskeyRuntime {
  configuration: PasskeyConfiguration;
  store: PasskeyCredentialStore;
}

const emptyRuntime = (configuration: PasskeyConfiguration): PasskeyRuntime => ({
  configuration,
  // 未配置或损坏时使用空 store；登录端点因此稳定返回 503。
  store: createPasskeyCredentialStore(),
});

/**
 * D1 是持久权威。每次请求重读并构造独立同步内存 store，新增、删除与其他
 * isolate 的写入立即生效；损坏配置仍 configured，但登录 503、匿名注册关闭。
 */
export const getPasskeyRuntime = async (): Promise<PasskeyRuntime> => {
  const configuration = await readPasskeyConfiguration();
  if (!configuration.configured || !configuration.credentials) {
    return emptyRuntime(configuration);
  }

  try {
    return {
      configuration,
      store: createPasskeyCredentialStore(...configuration.credentials),
    };
  } catch {
    return emptyRuntime({ configured: true, credentials: null });
  }
};

/**
 * 每请求构造协议路由，以便使用最新 D1 快照与匿名门禁。匿名 attestation 只在
 * 零凭据且配置 PGP 信任源时开放；其他登记请求必须持有精确管理能力 Session。
 */
export const passkeyRoutes = new Hono().all("/*", async (c) => {
  const runtime = await getPasskeyRuntime();
  const pathname = new URL(c.req.url).pathname;
  if (c.req.method === "GET" && pathname === `${PASSKEY_MOUNT_PATH}/status`) {
    return c.json({ enabled: runtime.configuration.configured });
  }

  const allowAnonymousRegistration =
    Boolean(env.INITIAL_PUBLIC_KEY) && allowsAnonymousRegistration(runtime.configuration);
  const [session, secret] = await Promise.all([getAuthSession(), getAuthSecret()]);

  if (
    c.req.method === "POST" &&
    REGISTRATION_PATHS.has(pathname) &&
    !allowAnonymousRegistration &&
    !(await hasAdminSession(c))
  ) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const routes = createPasskeyRoutes({
    rpName: "v2relay",
    username: "v2relay",
    userDisplayName: "v2relay 管理后台",
    sessionIdentity: ADMIN_CAPABILITY,
    session,
    secret,
    publicOrigin: authPublicOrigin,
    store: runtime.store,
    allowAnonymousRegistration,
  });

  return forwardAuthRequest(c, PASSKEY_MOUNT_PATH, routes);
});
