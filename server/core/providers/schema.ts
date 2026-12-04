import { z } from "zod";
import { type Equals, assert } from "tsafe";
import type { provider as providerTable } from "@server/schema";
import { httpUrl } from "@server/utils/http-url-schema";

// ── field definitions ─────────────────────────────────────────────────────────
// 这里逐个定义字段，作为项目所有有关 Provider 的 schema 的基石

const id = z.uuid();
const name = z.string().trim().min(1).max(32);
const url = z.union([z.literal(""), httpUrl]);
const syncTags = z.boolean();

// ── single schema for create, update, and client-side form validation ─────────
// 必须完成一个完整的 Provider 的 schema
export const provider = z.object({ id, name, url, syncTags });
// 必须断言 zod 体系和 drizzle 表结构的一致性
assert<Equals<z.infer<typeof provider>, typeof providerTable.$inferSelect>>();
export type Provider = z.infer<typeof provider>;
export const newItem = (): Provider => ({
  id: "",
  name: "",
  url: "",
  syncTags: false,
});

// ── api schemas ───────────────────────────────────────────────────────────────

export const create = {
  body: provider.omit({ id: true }),
};

export const upsert = {
  body: provider.extend({ id: z.union([id, z.literal("")]).optional() }),
};
