import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { db } from "@server/db";
import { node, subscription } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { HttpErr } from "@server/utils/http-errors";
import type { AggregatedNode } from "./schema";

async function findAggregated(id: string): Promise<AggregatedNode | undefined> {
  const row = await db
    .select({ node, subscription })
    .from(node)
    .innerJoin(subscription, eq(node.subscriptionId, subscription.id))
    .where(eq(node.id, id))
    .get();
  return row ? { ...row.node, subscription: row.subscription } : undefined;
}

export const nodeRoutes = new Hono()
  .get("/", zValidator("query", schema.fetchAll.query), async (c) => {
    const { subscriptionId, aggregate } = c.req.valid("query");
    const where = subscriptionId ? eq(node.subscriptionId, subscriptionId) : undefined;

    if (aggregate) {
      const rows = await db
        .select({ node, subscription })
        .from(node)
        .innerJoin(subscription, eq(node.subscriptionId, subscription.id))
        .where(where)
        .orderBy(asc(node.name));
      return c.json(rows.map((row) => ({ ...row.node, subscription: row.subscription })));
    }

    const list = await db.select().from(node).where(where).orderBy(asc(node.name));
    return c.json(list);
  })
  .get("/:id", mid.paramId, zValidator("query", schema.fetch.query), async (c) => {
    const { id } = c.req.valid("param");
    const { aggregate } = c.req.valid("query");
    const item = aggregate ? await findAggregated(id) : await db.select().from(node).where(eq(node.id, id)).get();
    if (!item) throw HttpErr(404, "Node not found");
    return c.json(item);
  })
  .put("/", zValidator("json", schema.upsert.body), async (c) => {
    const { id, ...data } = c.req.valid("json");

    const parent = await db.select().from(subscription).where(eq(subscription.id, data.subscriptionId)).get();
    if (!parent) throw HttpErr(400, "Subscription not found");

    if (id) {
      const existing = await db.select().from(node).where(eq(node.id, id)).get();
      if (!existing) throw HttpErr(404, "Node not found");
      const item = await db.update(node).set(data).where(eq(node.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Node not found");
      return c.json(item);
    }

    const item = await db.insert(node).values(data).returning().get();
    if (!item) throw HttpErr(500, "Node creation failed");
    return c.json(item, 201 as const);
  })
  .post("/", zValidator("json", schema.create.body), async (c) => {
    const data = c.req.valid("json");
    const parent = await db.select().from(subscription).where(eq(subscription.id, data.subscriptionId)).get();
    if (!parent) throw HttpErr(400, "Subscription not found");
    const item = await db.insert(node).values(data).returning().get();
    if (!item) throw HttpErr(500, "Node creation failed");
    return c.json(item, 201 as const);
  })
  .put("/:id", mid.paramId, zValidator("json", schema.upsert.body), async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(node).where(eq(node.id, id)).get();
    if (!existing) throw HttpErr(404, "Node not found");
    const data = c.req.valid("json");
    const parent = await db.select().from(subscription).where(eq(subscription.id, data.subscriptionId)).get();
    if (!parent) throw HttpErr(400, "Subscription not found");
    const item = await db.update(node).set(data).where(eq(node.id, id)).returning().get();
    if (!item) throw HttpErr(404, "Node not found");
    return c.json(item);
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    try {
      const item = await db.delete(node).where(eq(node.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Node not found");
      return c.json(item);
    } catch {
      throw HttpErr(404, "Node not found");
    }
  });
