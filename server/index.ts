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
import { publishAppConfig } from "@server/core/app-configs/publish";
import { db } from "@server/db";
import { appConfig } from "@server/schema";
import { requireAuth, requirePasskeySession } from "@server/middlewares/auth";
import { baselineSecurity } from "@server/middlewares/security";
import { clientUrlTest } from "@server/client-url-test";
import { ErrorHandler, HttpErr } from "@geektr.cloud/acrux-server";

export const app = new Hono()
  .use("*", baselineSecurity)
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
  .on(["GET", "HEAD", "OPTIONS"], "/url-test", (c) => clientUrlTest(c.req.raw))
  .on(["GET", "HEAD"], "/sub/:token", async (c) => {
    const token = c.req.param("token");
    if (!token) throw HttpErr(404, "not found");
    const item = await db.select().from(appConfig).where(eq(appConfig.apiToken, token)).get();
    if (!item) throw HttpErr(404, "not found");
    return publishAppConfig(item, c.req.raw);
  });

export type AppType = typeof app;

app.onError(ErrorHandler);

const rejectUnknownRoute = () => {
  throw HttpErr(404, "not found");
};
// Reserved service paths must never fall through to the SPA HTML document.
app.all("/api", rejectUnknownRoute);
app.all("/api/*", rejectUnknownRoute);
app.all("/sub", rejectUnknownRoute);
app.all("/sub/*", rejectUnknownRoute);
app.all("/files", rejectUnknownRoute);
app.all("/files/*", rejectUnknownRoute);
app.all("/url-test", rejectUnknownRoute);
app.all("/url-test/*", rejectUnknownRoute);
app.all("/assets/*", rejectUnknownRoute);

app.get("/*", async () => {
  const response = await env.ASSETS.fetch("http://localhost/index.html");
  // ASSETS responses can have immutable headers; the Worker baseline needs a mutable copy.
  return new Response(response.body, response);
});

export default app;
