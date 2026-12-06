import { Hono } from "hono";
import z from "zod";
import { and, asc, eq, ne } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { staticFile } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { StaticFileManager } from "./static-file-manager";
import { createPublicStaticFileBodyResponse } from "./public-response";

async function assertUniqueName(name: string, excludeId?: string): Promise<void> {
  const where = excludeId ? and(eq(staticFile.name, name), ne(staticFile.id, excludeId)) : eq(staticFile.name, name);
  const duplicate = await db.select({ id: staticFile.id }).from(staticFile).where(where).get();
  if (duplicate) throw HttpErr(400, "StaticFile name already exists");
}

const staticFileCrudRoutes = createCrudRoutes({
  db,
  table: staticFile,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "StaticFile not found",
  orderBy: (t) => asc(t.name),
  beforeCreate: async (data) => {
    await assertUniqueName(data.name);
  },
  beforeUpdate: async (id, data) => {
    if (data.name !== undefined) await assertUniqueName(data.name, id);
  },
});

export const staticFileRoutes = new Hono()
  .get("/:id/status", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    const handle = new StaticFileManager(item);
    const result = await handle.get();
    return c.json(schema.cacheStatus.parse(result.cacheStatus));
  })
  .get("/:id/content", mid.paramId, zValidator("query", schema.content.query), async (c) => {
    const { id } = c.req.valid("param");
    const { force_reload } = c.req.valid("query");
    const item = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    const handle = new StaticFileManager(item);
    const { response } = await handle.get({ forceReload: force_reload });
    return new Response(response.body, { headers: response.headers });
  })
  .post("/:id/refresh", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(staticFile).where(eq(staticFile.id, id)).get();
    if (!item) throw HttpErr(404, "StaticFile not found");
    const handle = new StaticFileManager(item);
    const { response } = await handle.get({ forceReload: true });
    return new Response(response.body, { headers: response.headers });
  })
  .route("/", staticFileCrudRoutes);

/**
 * Public read endpoints mounted at `/files`. Names may contain slashes
 * (e.g. `geosite/foo.srs`), so we use a wildcard route and parse the
 * remaining path manually rather than relying on a single-segment parameter.
 *
 * - `/files/<name>`         → cached file body
 * - `/files/<name>/sha256`  → sha256 hex of cached body
 */
const PUBLIC_PREFIX = "/files/";

export const publicStaticFileRoutes = new Hono().get("*", async (c) => {
  if (!c.req.path.startsWith(PUBLIC_PREFIX)) throw HttpErr(404, "not found");
  let rest = c.req.path.slice(PUBLIC_PREFIX.length);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    throw HttpErr(400, "Invalid percent encoding");
  }
  let isSha256 = false;
  if (rest.endsWith("/sha256")) {
    rest = rest.slice(0, -"/sha256".length);
    isSha256 = true;
  }
  if (!rest) throw HttpErr(404, "not found");

  // Public capability URLs historically accept either the resource name or its UUID.
  // A UUID-shaped name remains usable when no row has that UUID as its ID.
  let item: typeof staticFile.$inferSelect | undefined;
  if (z.uuid().safeParse(rest).success) {
    item = await db.select().from(staticFile).where(eq(staticFile.id, rest)).get();
  }
  if (!item) {
    item = await db.select().from(staticFile).where(eq(staticFile.name, rest)).get();
  }
  if (!item) throw HttpErr(404, "not found");
  const handle = new StaticFileManager(item);
  const { response, cacheStatus } = await handle.get();

  if (isSha256) {
    return new Response(cacheStatus.sha256, { headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return createPublicStaticFileBodyResponse(response, c.req.raw);
});
