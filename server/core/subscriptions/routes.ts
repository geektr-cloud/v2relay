import { Hono } from "hono";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@server/db";
import { provider, subscription } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { type SubscriptionCacheStatus, SubscriptionManager } from "./subscription-manager";
import { HttpErr } from "@server/utils/http-errors";
import type { AggregatedSubscription } from "./schema";

async function findAggregated(id: string): Promise<AggregatedSubscription | undefined> {
  const row = await db
    .select({ subscription, provider })
    .from(subscription)
    .innerJoin(provider, eq(subscription.providerId, provider.id))
    .where(eq(subscription.id, id))
    .get();
  return row ? { ...row.subscription, provider: row.provider } : undefined;
}

async function loadSubscriptionContent(
  id: string,
  options: { forceReload?: boolean } = {},
): Promise<{ response: Response; cacheStatus: SubscriptionCacheStatus }> {
  const sub = await findAggregated(id);
  if (!sub) throw HttpErr(404, "Subscription not found");
  if (!sub.enabled) throw HttpErr(403, "Subscription disabled");

  const handle = new SubscriptionManager(sub);
  return handle.get(options);
}

export const subscriptionRoutes = new Hono()
  .get("/", zValidator("query", schema.fetchAll.query), async (c) => {
    const { providerId, aggregate } = c.req.valid("query");
    const where = providerId ? eq(subscription.providerId, providerId) : undefined;

    if (aggregate) {
      const rows = await db
        .select({ subscription, provider })
        .from(subscription)
        .innerJoin(provider, eq(subscription.providerId, provider.id))
        .where(where)
        .orderBy(desc(sql`julianday(${subscription.updatedAt})`));
      return c.json(rows.map((row) => ({ ...row.subscription, provider: row.provider })));
    }

    const list = await db
      .select()
      .from(subscription)
      .where(where)
      .orderBy(desc(sql`julianday(${subscription.updatedAt})`));
    return c.json(list);
  })
  .get("/:id", mid.paramId, zValidator("query", schema.fetch.query), async (c) => {
    const { id } = c.req.valid("param");
    const { aggregate } = c.req.valid("query");
    if (aggregate) {
      const sub = await findAggregated(id);
      if (!sub) throw HttpErr(404, "Subscription not found");
      return c.json(sub);
    }

    const sub = await db.select().from(subscription).where(eq(subscription.id, id)).get();
    if (!sub) throw HttpErr(404, "Subscription not found");
    return c.json(sub);
  })
  .put("/", zValidator("json", schema.upsert.body), async (c) => {
    const { id, ...data } = c.req.valid("json");
    const parent = await db.select().from(provider).where(eq(provider.id, data.providerId)).get();
    if (!parent) throw HttpErr(400, "Provider not found");
    if (id) {
      const existing = await db.select().from(subscription).where(eq(subscription.id, id)).get();
      if (!existing) throw HttpErr(404, "Subscription not found");
      const item = await db.update(subscription).set(data).where(eq(subscription.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Subscription not found");
      return c.json(item);
    }
    const item = await db.insert(subscription).values(data).returning().get();
    if (!item) throw HttpErr(500, "Subscription creation failed");
    return c.json(item, 201);
  })
  .post("/", zValidator("json", schema.create.body), async (c) => {
    const data = c.req.valid("json");
    const parent = await db.select().from(provider).where(eq(provider.id, data.providerId)).get();
    if (!parent) throw HttpErr(400, "Provider not found");
    const item = await db.insert(subscription).values(data).returning().get();
    if (!item) throw HttpErr(500, "Subscription creation failed");
    return c.json(item, 201);
  })
  .put("/:id", mid.paramId, zValidator("json", schema.create.body), async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(subscription).where(eq(subscription.id, id)).get();
    if (!existing) throw HttpErr(404, "Subscription not found");

    const data = c.req.valid("json");
    const parent = await db.select().from(provider).where(eq(provider.id, data.providerId)).get();
    if (!parent) throw HttpErr(400, "Provider not found");

    const item = await db.update(subscription).set(data).where(eq(subscription.id, id)).returning().get();
    if (!item) throw HttpErr(404, "Subscription not found");
    return c.json(item);
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    try {
      const item = await db.delete(subscription).where(eq(subscription.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Subscription not found");
      return c.json(item);
    } catch {
      throw HttpErr(404, "Subscription not found");
    }
  })
  .get("/:id/status", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const { cacheStatus } = await loadSubscriptionContent(id);
    return c.json(cacheStatus);
  })
  .get("/:id/content", mid.paramId, zValidator("query", schema.content.query), async (c) => {
    const { id } = c.req.valid("param");
    const { force_reload } = c.req.valid("query");
    const { response } = await loadSubscriptionContent(id, { forceReload: force_reload });
    return new Response(response.body, { headers: response.headers });
  })
  .put("/:id/content", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const sub = await findAggregated(id);
    if (!sub) throw HttpErr(404, "Subscription not found");
    if (!sub.enabled) throw HttpErr(403, "Subscription disabled");

    const body = await c.req.arrayBuffer();
    if (body.byteLength === 0) throw HttpErr(400, "Empty body");
    const contentType = c.req.header("content-type") ?? "text/plain; charset=utf-8";

    const handle = new SubscriptionManager(sub);
    const { cacheStatus } = await handle.put(body, contentType);
    return c.json(cacheStatus);
  });
