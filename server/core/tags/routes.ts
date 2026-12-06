import { Hono } from "hono";
import { and, asc, eq, ne } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { node, tag } from "@server/schema";
import * as schema from "./schema";
import { tagMatcher } from "./tag-matcher";

async function assertUniqueName(name: string, excludeId?: string): Promise<void> {
  const where = excludeId ? and(eq(tag.name, name), ne(tag.id, excludeId)) : eq(tag.name, name);
  const duplicate = await db.select({ id: tag.id }).from(tag).where(where).get();
  if (duplicate) throw HttpErr(400, "Tag name already exists");
}

const refreshMatcher = () => Promise.resolve(tagMatcher.refresh());

const tagCrudRoutes = createCrudRoutes({
  db,
  table: tag,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Tag not found",
  orderBy: (t) => asc(t.name),
  beforeCreate: async (data) => {
    await assertUniqueName(data.name);
  },
  beforeUpdate: async (id, data) => {
    if (data.name !== undefined) await assertUniqueName(data.name, id);
  },
  afterCreate: refreshMatcher,
  afterUpdate: refreshMatcher,
  afterDelete: refreshMatcher,
});

export const tagRoutes = new Hono()
  .get("/all", async (c) => {
    // Union of Tag.name + every distinct value in Node.tags (JSON string[] column).
    const [tags, nodes] = await Promise.all([
      db.select({ name: tag.name }).from(tag),
      db.select({ tags: node.tags }).from(node),
    ]);
    const set = new Set<string>();
    for (const t of tags) if (t.name) set.add(t.name);
    for (const n of nodes) {
      if (!Array.isArray(n.tags)) continue;
      for (const t of n.tags) if (t) set.add(t);
    }
    return c.json([...set].sort());
  })
  .route("/", tagCrudRoutes);
