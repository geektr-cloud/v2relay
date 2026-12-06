import { Hono } from "hono";
import { desc, eq, sql } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { node, provider, subscription } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { MAX_SUBSCRIPTION_BYTES, SubscriptionManager } from "./subscription-manager";
import { BoundedBodyError, readResponseWithLimit } from "@server/utils/bounded-fetch";

async function findAggregated(id: string): Promise<schema.AggregatedSubscription | undefined> {
  const row = await db
    .select({ subscription, provider })
    .from(subscription)
    .innerJoin(provider, eq(subscription.providerId, provider.id))
    .where(eq(subscription.id, id))
    .get();
  return row ? { ...row.subscription, provider: row.provider } : undefined;
}

async function assertProviderExists(providerId: string): Promise<void> {
  const parent = await db.select({ id: provider.id }).from(provider).where(eq(provider.id, providerId)).get();
  if (!parent) throw HttpErr(400, "Provider not found");
}

const subscriptionCrudRoutes = createCrudRoutes({
  db,
  table: subscription,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Subscription not found",
  orderBy: (table) => desc(sql`julianday(${table.updatedAt})`),
  beforeCreate: async (data) => {
    await assertProviderExists(data.providerId);
  },
  beforeUpdate: async (_id, data) => {
    if (data.providerId !== undefined) await assertProviderExists(data.providerId);
  },
  beforeDelete: async (id) => {
    const child = await db.select({ id: node.id }).from(node).where(eq(node.subscriptionId, id)).get();
    if (child) throw HttpErr(400, "Subscription has associated nodes");
  },
});

async function loadSubscriptionContent(
  id: string,
  options: { forceReload?: boolean } = {},
): Promise<{ response: Response; cacheStatus: schema.SubscriptionCacheStatus }> {
  const sub = await findAggregated(id);
  if (!sub) throw HttpErr(404, "Subscription not found");
  if (!sub.enabled) throw HttpErr(403, "Subscription disabled");

  const handle = new SubscriptionManager(sub);
  return handle.get(options);
}

export const subscriptionRoutes = new Hono()
  .get("/:id/status", mid.paramId, zValidator("header", schema.status.header), async (c) => {
    const { id } = c.req.valid("param");
    const { cacheStatus } = await loadSubscriptionContent(id);
    return c.json(schema.cacheStatus.parse(cacheStatus));
  })
  .get("/:id/content", mid.paramId, zValidator("query", schema.content.query), async (c) => {
    const { id } = c.req.valid("param");
    const { force_reload } = c.req.valid("query");
    const { response } = await loadSubscriptionContent(id, { forceReload: force_reload });
    return new Response(response.body, { headers: response.headers });
  })
  .post("/:id/sync", mid.paramId, zValidator("json", schema.sync.body), async (c) => {
    const { id } = c.req.valid("param");
    const { forceReload } = c.req.valid("json");
    const { response } = await loadSubscriptionContent(id, { forceReload });
    return new Response(response.body, { headers: response.headers });
  })
  .put("/:id/content", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const sub = await findAggregated(id);
    if (!sub) throw HttpErr(404, "Subscription not found");
    if (!sub.enabled) throw HttpErr(403, "Subscription disabled");

    let body: ArrayBuffer;
    try {
      body = await readResponseWithLimit(c.req.raw, MAX_SUBSCRIPTION_BYTES);
    } catch (error) {
      if (error instanceof BoundedBodyError && error.category === "body-too-large") {
        throw HttpErr(413, `Subscription content exceeds ${MAX_SUBSCRIPTION_BYTES} bytes`);
      }
      throw HttpErr(400, "Unable to read subscription content");
    }
    if (body.byteLength === 0) throw HttpErr(400, "Empty body");
    const contentType = c.req.header("content-type") ?? "text/plain; charset=utf-8";

    const handle = new SubscriptionManager(sub);
    const { cacheStatus } = await handle.put(body, contentType);
    return c.json(schema.cacheStatus.parse(cacheStatus));
  })
  .route("/", subscriptionCrudRoutes);
