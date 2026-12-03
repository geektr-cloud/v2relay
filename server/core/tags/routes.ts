import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { db } from "@server/db";
import { node, tag } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { HttpErr } from "@server/utils/http-errors";
import { tagMatcher } from "./tag-matcher";

export const tagRoutes = new Hono()
  .get("/", async (c) => c.json(await db.select().from(tag).orderBy(asc(tag.name))))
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
  .get("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(tag).where(eq(tag.id, id)).get();
    if (!item) throw HttpErr(404, "Tag not found");
    return c.json(item);
  })
  .post("/", zValidator("json", schema.create.body), async (c) => {
    try {
      const item = await db.insert(tag).values(c.req.valid("json")).returning().get();
      if (!item) throw HttpErr(500, "Tag creation failed");
      tagMatcher.refresh();
      return c.json(item, 201 as const);
    } catch {
      throw HttpErr(400, "Tag creation failed (duplicate name?)");
    }
  })
  .put("/", zValidator("json", schema.upsert.body), async (c) => {
    const { id, ...data } = c.req.valid("json");
    if (id) {
      const existing = await db.select().from(tag).where(eq(tag.id, id)).get();
      if (!existing) throw HttpErr(404, "Tag not found");
      try {
        const item = await db.update(tag).set(data).where(eq(tag.id, id)).returning().get();
        if (!item) throw HttpErr(404, "Tag not found");
        tagMatcher.refresh();
        return c.json(item);
      } catch {
        throw HttpErr(400, "Update failed (duplicate name?)");
      }
    }
    try {
      const item = await db.insert(tag).values(data).returning().get();
      if (!item) throw HttpErr(500, "Tag creation failed");
      tagMatcher.refresh();
      return c.json(item);
    } catch {
      throw HttpErr(400, "Tag creation failed (duplicate name?)");
    }
  })
  .put("/:id", mid.paramId, zValidator("json", schema.create.body), async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(tag).where(eq(tag.id, id)).get();
    if (!existing) throw HttpErr(404, "Tag not found");
    try {
      const item = await db.update(tag).set(c.req.valid("json")).where(eq(tag.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Tag not found");
      tagMatcher.refresh();
      return c.json(item);
    } catch {
      throw HttpErr(400, "Update failed (duplicate name?)");
    }
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    try {
      const item = await db.delete(tag).where(eq(tag.id, id)).returning().get();
      if (!item) throw HttpErr(404, "Tag not found");
      tagMatcher.refresh();
      return c.json(item);
    } catch {
      throw HttpErr(404, "Tag not found");
    }
  });
