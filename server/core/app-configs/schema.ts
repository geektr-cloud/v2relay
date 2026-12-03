import { z } from "zod";
import { type Equals, assert } from "tsafe";
import type { appConfig as appConfigTable } from "@server/schema";
import { filterSchema } from "../nodes/node-filter";

const id = z.uuid();
const name = z.string().trim().min(1).max(64);
const overrideName = z.string().trim().max(64);
const apiToken = z.string();
const template = z.string();
const config = z.object({ routes: z.array(z.uuid()).default([]) });
const nodeFilter = filterSchema;
// 生成订阅时是否保留 no-resolve；false/空 → 删除所有 no-resolve。
const keepNoResolve = z.boolean();

export const appConfig = z.object({ id, name, overrideName, apiToken, template, config, nodeFilter, keepNoResolve });
assert<Equals<z.infer<typeof appConfig>, typeof appConfigTable.$inferSelect>>();
export type AppConfig = z.infer<typeof appConfig>;
export const newItem = (): AppConfig => ({
  id: "",
  name: "",
  overrideName: "",
  apiToken: "",
  template: "",
  config: { routes: [] },
  nodeFilter: { type: "none" },
  keepNoResolve: false,
});

export const create = {
  body: appConfig.omit({ id: true, apiToken: true }),
};

export const upsert = {
  body: appConfig.omit({ id: true, apiToken: true }).extend({ id: z.union([id, z.literal("")]).optional() }),
};
