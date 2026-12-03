import { Hono } from "hono";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@server/db";
import { systemNotice } from "@server/schema";
import * as mid from "@server/middlewares";
import { HttpErr } from "@server/utils/http-errors";

export const systemNoticeRoutes = new Hono()
  .get("/", async (c) => {
    const list = await db
      .select()
      .from(systemNotice)
      .orderBy(desc(sql`julianday(${systemNotice.createdAt})`));
    return c.json(list);
  })
  .delete("/", async (c) => {
    const result = await db.delete(systemNotice).run();
    return c.json({ count: result.meta.changes });
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    try {
      const item = await db.delete(systemNotice).where(eq(systemNotice.id, id)).returning().get();
      if (!item) throw HttpErr(404, "SystemNotice not found");
      return c.json(item);
    } catch {
      throw HttpErr(404, "SystemNotice not found");
    }
  });
