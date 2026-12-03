import { Hono } from "hono";
import z from "zod";
import { eq } from "drizzle-orm";
import { db } from "@server/db";
import { appConfig } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { HttpErr } from "@server/utils/http-errors";
import { ClashConfigAdapter, type ClashConfigData } from "./adapter/clash";

function findByIdOrName(idOrName: string) {
  return z.uuid().safeParse(idOrName).success
    ? db.select().from(appConfig).where(eq(appConfig.id, idOrName)).get()
    : db.select().from(appConfig).where(eq(appConfig.name, idOrName)).get();
}

export const appConfigRoutes = new Hono()
  .get("/", async (c) => c.json(await db.select().from(appConfig)))
  .get("/:idOrName", mid.paramIdOrName, async (c) => {
    const { idOrName } = c.req.valid("param");
    const item = await findByIdOrName(idOrName);
    if (!item) throw HttpErr(404, "AppConfig not found");
    return c.json(item);
  })
  .put("/", zValidator("json", schema.upsert.body), async (c) => {
    const { id, ...data } = c.req.valid("json");
    if (id) {
      const existing = await db.select().from(appConfig).where(eq(appConfig.id, id)).get();
      if (!existing) throw HttpErr(404, "AppConfig not found");
      const item = await db.update(appConfig).set(data).where(eq(appConfig.id, id)).returning().get();
      if (!item) throw HttpErr(404, "AppConfig not found");
      return c.json(item);
    }
    const item = await db.insert(appConfig).values(data).returning().get();
    if (!item) throw HttpErr(500, "AppConfig creation failed");
    return c.json(item, 201);
  })
  .post("/", zValidator("json", schema.create.body), async (c) => {
    const item = await db
      .insert(appConfig)
      .values({ ...c.req.valid("json"), apiToken: crypto.randomUUID() })
      .returning()
      .get();
    if (!item) throw HttpErr(500, "AppConfig creation failed");
    return c.json(item, 201);
  })
  .put("/:id", mid.paramId, zValidator("json", schema.create.body), async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(appConfig).where(eq(appConfig.id, id)).get();
    if (!existing) throw HttpErr(404, "AppConfig not found");
    const item = await db.update(appConfig).set(c.req.valid("json")).where(eq(appConfig.id, id)).returning().get();
    if (!item) throw HttpErr(404, "AppConfig not found");
    return c.json(item);
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(appConfig).where(eq(appConfig.id, id)).get();
    if (!existing) throw HttpErr(404, "AppConfig not found");
    const item = await db.delete(appConfig).where(eq(appConfig.id, id)).returning().get();
    if (!item) throw HttpErr(404, "AppConfig not found");
    return c.json(item);
  })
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
      item.config as ClashConfigData,
      item.nodeFilter,
      displayName,
      item.keepNoResolve,
    );
    return adapter.send();
  });
