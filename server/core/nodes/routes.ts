import { asc, eq, inArray } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@acrux/server";
import { db } from "@server/db";
import { node, subscription } from "@server/schema";
import * as schema from "./schema";

async function assertSubscriptionExists(subscriptionId: string): Promise<void> {
  const parent = await db
    .select({ id: subscription.id })
    .from(subscription)
    .where(eq(subscription.id, subscriptionId))
    .get();
  if (!parent) throw HttpErr(400, "Subscription not found");
}

export const nodeRoutes = createCrudRoutes({
  db,
  table: node,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Node not found",
  orderBy: (table) => asc(table.name),
  serialize: async (rows) => {
    const subscriptionIds = [...new Set(rows.map((row) => row.subscriptionId))];
    const subscriptions = subscriptionIds.length
      ? await db.select().from(subscription).where(inArray(subscription.id, subscriptionIds))
      : [];
    const subscriptionById = new Map(subscriptions.map((item) => [item.id, item]));

    return rows.map((row) => {
      const parent = subscriptionById.get(row.subscriptionId);
      if (!parent) throw HttpErr(500, "Node subscription not found");
      return { ...row, subscription: parent };
    });
  },
  beforeCreate: async (data) => {
    await assertSubscriptionExists(data.subscriptionId);
  },
  beforeUpdate: async (_id, data) => {
    if (data.subscriptionId !== undefined) await assertSubscriptionExists(data.subscriptionId);
  },
});
