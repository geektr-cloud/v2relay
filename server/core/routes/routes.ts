import { Hono } from "hono";
import { and, asc, eq, ne } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { node, route } from "@server/schema";
import * as mid from "@server/middlewares";
import * as schema from "./schema";
import { filterNodes } from "../nodes/node-filter";

async function assertUniqueName(name: string, excludeId?: string): Promise<void> {
  const where = excludeId ? and(eq(route.name, name), ne(route.id, excludeId)) : eq(route.name, name);
  const duplicate = await db.select({ id: route.id }).from(route).where(where).get();
  if (duplicate) throw HttpErr(400, "Route name already exists");
}

const routeCrudRoutes = createCrudRoutes({
  db,
  table: route,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Route not found",
  orderBy: (table) => asc(table.name),
  beforeCreate: async (data) => {
    await assertUniqueName(data.name);
  },
  beforeUpdate: async (id, data) => {
    if (data.name !== undefined) await assertUniqueName(data.name, id);
  },
});

export const routeRoutes = new Hono()
  .get("/:id/preview", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(route).where(eq(route.id, id)).get();
    if (!item) throw HttpErr(404, "Route not found");
    const all = await db.select().from(node).orderBy(asc(node.name));
    const matched = filterNodes(all, item.filter);
    return c.json(matched.map((n) => ({ id: n.id, name: n.name, subscriptionId: n.subscriptionId })));
  })
  .route("/", routeCrudRoutes);
