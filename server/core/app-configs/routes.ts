import { Hono } from "hono";
import { and, asc, eq, ne } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@acrux/server";
import { db } from "@server/db";
import { appConfig } from "@server/schema";
import * as mid from "@server/middlewares";
import * as schema from "./schema";
import { ClashConfigAdapter } from "./adapter/clash";

async function assertUniqueName(name: string, excludeId?: string): Promise<void> {
  const where = excludeId ? and(eq(appConfig.name, name), ne(appConfig.id, excludeId)) : eq(appConfig.name, name);
  const duplicate = await db.select({ id: appConfig.id }).from(appConfig).where(where).get();
  if (duplicate) throw HttpErr(400, "AppConfig name already exists");
}

const appConfigCrudRoutes = createCrudRoutes({
  db,
  table: appConfig,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "AppConfig not found",
  orderBy: (table) => asc(table.name),
  beforeCreate: async (data) => {
    await assertUniqueName(data.name);
  },
  beforeUpdate: async (id, data) => {
    if (data.name !== undefined) await assertUniqueName(data.name, id);
  },
});

export const appConfigRoutes = new Hono()
  .post("/:id/rotate-api-token", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(appConfig).where(eq(appConfig.id, id)).get();
    if (!existing) throw HttpErr(404, "AppConfig not found");
    const item = await db
      .update(appConfig)
      .set({ apiToken: crypto.randomUUID() })
      .where(eq(appConfig.id, id))
      .returning()
      .get();
    if (!item) throw HttpErr(404, "AppConfig not found");
    return c.json(item);
  })
  .get("/:id/sub", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(appConfig).where(eq(appConfig.id, id)).get();
    if (!item) throw HttpErr(404, "AppConfig not found");
    const displayName = item.overrideName || item.name;
    const adapter = new ClashConfigAdapter(
      item.template,
      item.config,
      item.nodeFilter,
      displayName,
      item.keepNoResolve,
    );
    return adapter.send();
  })
  .route("/", appConfigCrudRoutes);
