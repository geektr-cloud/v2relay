import { Hono } from "hono";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { createCrudRoutes, HttpErr } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { ruleset } from "@server/schema";
import * as mid from "@server/middlewares";
import { zValidator } from "@hono/zod-validator";
import * as schema from "./schema";
import { rulesetErrorDiagnostic, RulesetManager } from "./ruleset-manager";

async function assertUniqueName(name: string, excludeId?: string): Promise<void> {
  const where = excludeId ? and(eq(ruleset.name, name), ne(ruleset.id, excludeId)) : eq(ruleset.name, name);
  const duplicate = await db.select({ id: ruleset.id }).from(ruleset).where(where).get();
  if (duplicate) throw HttpErr(400, "Ruleset name already exists");
}

const rulesetCrudRoutes = createCrudRoutes({
  db,
  table: ruleset,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Ruleset not found",
  orderBy: (t) => desc(sql`julianday(${t.updatedAt})`),
  beforeCreate: async (data) => {
    await assertUniqueName(data.name);
  },
  beforeUpdate: async (id, data) => {
    if (data.name !== undefined) await assertUniqueName(data.name, id);
  },
});

export const rulesetRoutes = new Hono()
  .get("/:id/status", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(ruleset).where(eq(ruleset.id, id)).get();
    if (!item) throw HttpErr(404, "Ruleset not found");
    const handle = new RulesetManager(item);
    const result = await handle.get();
    return c.json(schema.cacheStatus.parse(result.cacheStatus));
  })
  .get("/:id/content", mid.paramId, zValidator("query", schema.content.query), async (c) => {
    const { id } = c.req.valid("param");
    const { max_age, force_reload } = c.req.valid("query");
    const item = await db.select().from(ruleset).where(eq(ruleset.id, id)).get();
    if (!item) throw HttpErr(404, "Ruleset not found");
    const handle = new RulesetManager(item);
    const { response } = await handle.get({ maxAge: force_reload ? 0 : max_age });
    return new Response(response.body, { headers: response.headers });
  })
  .post("/:id/refresh", mid.paramId, async (c) => {
    const { id } = c.req.valid("param");
    const item = await db.select().from(ruleset).where(eq(ruleset.id, id)).get();
    if (!item) throw HttpErr(404, "Ruleset not found");
    const handle = new RulesetManager(item);
    const { response } = await handle.get({ maxAge: 0 });
    return new Response(response.body, { headers: response.headers });
  })
  .get("/:id/parsed", mid.paramId, zValidator("query", schema.parsed.query), async (c) => {
    const { id } = c.req.valid("param");
    const { max_age } = c.req.valid("query");
    const item = await db.select().from(ruleset).where(eq(ruleset.id, id)).get();
    if (!item) throw HttpErr(404, "Ruleset not found");
    const handle = new RulesetManager(item);
    const { parsed } = await handle.getParsed({ maxAge: max_age });
    return c.json(parsed);
  })
  // 全局拉取：解析归类全部规则集并写入 KV 副本。
  // max_age 缺省 600s——十分钟内已更新过的规则集会被跳过，避免重复打上游。
  .post("/parsed", zValidator("query", schema.parsed.query), async (c) => {
    const { max_age } = c.req.valid("query");
    const maxAge = max_age ?? 600;
    const items = await db.select().from(ruleset);
    const results = await Promise.all(
      items.map(async (item) => {
        try {
          const { parsedStatus } = await new RulesetManager(item).getParsed({ maxAge });
          return { id: item.id, name: item.name, ok: true as const, counts: parsedStatus.counts };
        } catch (error) {
          return {
            id: item.id,
            name: item.name,
            ok: false as const,
            error: rulesetErrorDiagnostic(error),
          };
        }
      }),
    );
    return c.json({ total: results.length, ok: results.filter((r) => r.ok).length, results });
  })
  .route("/", rulesetCrudRoutes);
