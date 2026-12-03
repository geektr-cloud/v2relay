import { Hono } from "hono";
import z from "zod";
import { asc, eq } from "drizzle-orm";
import { db } from "@server/db";
import { node, route } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { HttpErr } from "@server/utils/http-errors";
import { filterNodes } from "../nodes/node-filter";

function findByIdOrName(idOrName: string) {
  return z.uuid().safeParse(idOrName).success
    ? db.select().from(route).where(eq(route.id, idOrName)).get()
    : db.select().from(route).where(eq(route.name, idOrName)).get();
}

export const routeRoutes = new Hono()
  .get("/", async (c) => c.json(await db.select().from(route).orderBy(asc(route.name))))
  .get("/:idOrName", mid.paramIdOrName, async (c) => {
    const { idOrName } = c.req.valid("param");
    const item = await findByIdOrName(idOrName);
    if (!item) throw HttpErr(404, "Route not found");
    return c.json(item);
  })
  .put("/", zValidator("json", schema.upsert.body), async (c) => {
    const { id, ...data } = c.req.valid("json");
    if (id) {
      const existing = await db.select().from(route).where(eq(route.id, id)).get();
      if (!existing) throw HttpErr(404, "Route not found");
      const item = await db.update(route).set(data).where(eq(route.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Route not found");
      return c.json(item);
    }
    const item = await db.insert(route).values(data).returning().get();
    if (!item) throw HttpErr(500, "Route creation failed");
    return c.json(item, 201);
  })
  .post("/", zValidator("json", schema.create.body), async (c) => {
    const item = await db.insert(route).values(c.req.valid("json")).returning().get();
    if (!item) throw HttpErr(500, "Route creation failed");
    return c.json(item, 201);
  })
  .put("/:id", mid.paramId, zValidator("json", schema.create.body), async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(route).where(eq(route.id, id)).get();
    if (!existing) throw HttpErr(404, "Route not found");
    const item = await db.update(route).set(c.req.valid("json")).where(eq(route.id, id)).returning().get();
    if (!item) throw HttpErr(404, "Route not found");
    return c.json(item);
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(route).where(eq(route.id, id)).get();
    if (!existing) throw HttpErr(404, "Route not found");
    const item = await db.delete(route).where(eq(route.id, id)).returning().get();
    if (!item) throw HttpErr(404, "Route not found");
    return c.json(item);
  })
  .get("/:id/preview", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(route).where(eq(route.id, id)).get();
    if (!item) throw HttpErr(404, "Route not found");
    const all = await db.select().from(node).orderBy(asc(node.name));
    const matched = filterNodes(all, item.filter);
    return c.json(matched.map((n) => ({ id: n.id, name: n.name, subscriptionId: n.subscriptionId })));
  });
