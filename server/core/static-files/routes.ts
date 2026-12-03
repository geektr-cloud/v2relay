import { Hono } from "hono";
import z from "zod";
import { asc, eq } from "drizzle-orm";
import { db } from "@server/db";
import { staticFile } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { HttpErr } from "@server/utils/http-errors";
import { StaticFileManager } from "./static-file-manager";

function findByIdOrName(idOrName: string) {
  return z.uuid().safeParse(idOrName).success
    ? db.select().from(staticFile).where(eq(staticFile.id, idOrName)).get()
    : db.select().from(staticFile).where(eq(staticFile.name, idOrName)).get();
}

export const staticFileRoutes = new Hono()
  .get("/", async (c) => c.json(await db.select().from(staticFile).orderBy(asc(staticFile.name))))
  .get("/:idOrName", mid.paramIdOrName, async (c) => {
    const { idOrName } = c.req.valid("param");
    const item = await findByIdOrName(idOrName);
    if (!item) throw HttpErr(404, "StaticFile not found");
    return c.json(item);
  })
  .put("/", zValidator("json", schema.upsert.body), async (c) => {
    const { id, ...data } = c.req.valid("json");
    if (id) {
      const existing = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
      if (!existing) throw HttpErr(404, "StaticFile not found");
      const item = await db.update(staticFile).set(data).where(eq(staticFile.id, id)).returning().get();
      if (!item) throw HttpErr(404, "StaticFile not found");
      return c.json(item);
    }
    const item = await db.insert(staticFile).values(data).returning().get();
    if (!item) throw HttpErr(500, "StaticFile creation failed");
    return c.json(item, 201);
  })
  .post("/", zValidator("json", schema.create.body), async (c) => {
    const item = await db.insert(staticFile).values(c.req.valid("json")).returning().get();
    if (!item) throw HttpErr(500, "StaticFile creation failed");
    return c.json(item, 201);
  })
  .put("/:id", mid.paramId, zValidator("json", schema.create.body), async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!existing) throw HttpErr(404, "StaticFile not found");
    const item = await db.update(staticFile).set(c.req.valid("json")).where(eq(staticFile.id, id)).returning().get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    return c.json(item);
  })
  .delete("/:id", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const existing = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!existing) throw HttpErr(404, "StaticFile not found");
    const item = await db.delete(staticFile).where(eq(staticFile.id, id)).returning().get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    return c.json(item);
  })
  .get("/:id/status", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    const handle = new StaticFileManager(item);
    const { cacheStatus } = await handle.get();
    return c.json(cacheStatus);
  })
  .get("/:id/content", mid.paramId, zValidator("query", schema.content.query), async (c) => {
    const { id } = c.req.valid("param");
    const { force_reload } = c.req.valid("query");
    const item = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    const handle = new StaticFileManager(item);
    const { response } = await handle.get({ forceReload: force_reload });
    return new Response(response.body, { headers: response.headers });
  });

/**
 * Public read endpoints mounted at `/files`. Names may contain slashes
 * (e.g. `geosite/foo.srs`), so we use a wildcard route and parse the
 * remaining path manually rather than relying on `:idOrName` which only
 * matches a single segment.
 *
 * - `/files/<name>`         → cached file body
 * - `/files/<name>/sha256`  → sha256 hex of cached body
 */
const PUBLIC_PREFIX = "/files/";

export const publicStaticFileRoutes = new Hono().get("*", async (c) => {
  if (!c.req.path.startsWith(PUBLIC_PREFIX)) throw HttpErr(404, "not found");
  let rest = c.req.path.slice(PUBLIC_PREFIX.length);
  rest = decodeURIComponent(rest);
  let isSha256 = false;
  if (rest.endsWith("/sha256")) {
    rest = rest.slice(0, -"/sha256".length);
    isSha256 = true;
  }
  if (!rest) throw HttpErr(404, "not found");

  const item = await findByIdOrName(rest);
  if (!item) throw HttpErr(404, "not found");
  const handle = new StaticFileManager(item);
  const { response, cacheStatus } = await handle.get();

  if (isSha256) {
    return new Response(cacheStatus.sha256, { headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return new Response(response.body, { headers: response.headers });
});
