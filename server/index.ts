import { Hono } from "hono";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";

import { providerRoutes } from "@server/core/providers/routes";
import { subscriptionRoutes } from "@server/core/subscriptions/routes";
import { tagRoutes } from "@server/core/tags/routes";
import { nodeRoutes } from "@server/core/nodes/routes";
import { systemNoticeRoutes } from "@server/core/system-notices/routes";
import { rulesetRoutes } from "@server/core/rulesets/routes";
import { appConfigRoutes } from "@server/core/app-configs/routes";
import { routeRoutes } from "@server/core/routes/routes";
import { authRoutes } from "@server/core/auth/routes";
import { managementApiTokenRoutes } from "@server/core/management-token/routes";
import { passkeyManagementRoutes } from "@server/core/settings/passkey-routes";
import { staticFileRoutes, publicStaticFileRoutes } from "@server/core/static-files/routes";
import { ClashConfigAdapter } from "@server/core/app-configs/adapter/clash";
import { db } from "@server/db";
import { appConfig } from "@server/schema";
import { requireAuth, requirePasskeySession } from "@server/middlewares/auth";
import { ErrorHandler, HttpErr } from "@acrux/server";

export const app = new Hono()
  .use("/api/*", requireAuth)
  .use("/api/settings/*", requirePasskeySession)
  .route("/api/auth", authRoutes)
  .route("/api/settings/api-token", managementApiTokenRoutes)
  .route("/api/settings", passkeyManagementRoutes)
  .route("/api/providers", providerRoutes)
  .route("/api/subscriptions", subscriptionRoutes)
  .route("/api/tags", tagRoutes)
  .route("/api/nodes", nodeRoutes)
  .route("/api/system-notices", systemNoticeRoutes)
  .route("/api/rulesets", rulesetRoutes)
  .route("/api/app-configs", appConfigRoutes)
  .route("/api/routes", routeRoutes)
  .route("/api/static-files", staticFileRoutes)
  .route("/files", publicStaticFileRoutes)
  .on(["GET", "HEAD"], "/sub/:token", async (c) => {
    const token = c.req.param("token");
    if (!token) throw HttpErr(404, "not found");
    const item = await db.select().from(appConfig).where(eq(appConfig.apiToken, token)).get();
    if (!item) throw HttpErr(404, "not found");
    const displayName = item.overrideName || item.name;
    const adapter = new ClashConfigAdapter(
      item.template,
      item.config,
      item.nodeFilter,
      displayName,
      item.keepNoResolve,
    );
    return adapter.send(c.req.raw);
  });

export type AppType = typeof app;

app.onError(ErrorHandler);
app.get("/*", () => env.ASSETS.fetch("http://localhost/index.html"));

export default app;
