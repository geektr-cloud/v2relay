import { asc, eq, inArray } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { appConfig, node, subscription } from "@server/schema";
import * as schema from "./schema";

// Keep each IN query below D1's 100-bound-parameter limit.
const IN_QUERY_CHUNK_SIZE = 90;

async function assertSubscriptionExists(subscriptionId: string): Promise<void> {
  const parent = await db
    .select({ id: subscription.id })
    .from(subscription)
    .where(eq(subscription.id, subscriptionId))
    .get();
  if (!parent) throw HttpErr(400, "Subscription not found");
}

async function assertAppConfigExists(appConfigId: string): Promise<void> {
  const parent = await db.select({ id: appConfig.id }).from(appConfig).where(eq(appConfig.id, appConfigId)).get();
  if (!parent) throw HttpErr(400, "AppConfig not found");
}

async function assertNodeReferences(data: {
  subscriptionId?: string | null;
  appConfigId?: string | null;
}): Promise<void> {
  if (data.subscriptionId) await assertSubscriptionExists(data.subscriptionId);
  if (data.appConfigId) await assertAppConfigExists(data.appConfigId);
}

export const nodeRoutes = createCrudRoutes({
  db,
  table: node,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Node not found",
  orderBy: (table) => [asc(table.name), asc(table.id)],
  serialize: async (rows) => {
    const subscriptionIds = [
      ...new Set(rows.flatMap((row) => (row.subscriptionId === null ? [] : [row.subscriptionId]))),
    ];
    const subscriptions: (typeof subscription.$inferSelect)[] = [];
    for (let offset = 0; offset < subscriptionIds.length; offset += IN_QUERY_CHUNK_SIZE) {
      const batch = await db
        .select()
        .from(subscription)
        .where(inArray(subscription.id, subscriptionIds.slice(offset, offset + IN_QUERY_CHUNK_SIZE)));
      for (const item of batch) subscriptions.push(item);
    }
    const subscriptionById = new Map(subscriptions.map((item) => [item.id, item]));

    return rows.map((row) => {
      if (row.subscriptionId === null) return { ...row, subscription: null };
      const parent = subscriptionById.get(row.subscriptionId);
      if (!parent) throw HttpErr(500, "Node subscription not found");
      return { ...row, subscription: parent };
    });
  },
  beforeCreate: assertNodeReferences,
  beforeUpdate: async (_id, data) => {
    await assertNodeReferences(data);
  },
});
