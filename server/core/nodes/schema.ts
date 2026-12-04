import { z } from "zod";
import { type Equals, assert } from "tsafe";
import { subscription } from "../subscriptions/schema";
import type { node as nodeTable, nodeSetState as nodeSetStateTable } from "@server/schema";

// ── field definitions ─────────────────────────────────────────────────────────
// 这里逐个定义字段，作为项目所有有关 Node 的 schema 的基石

const id = z.uuid();
const subscriptionId = z.uuid();
// 读取必须兼容订阅同步和历史 D1 行；写入约束由 writeNode 单独收紧。
const name = z.string();
const protocol = z.string();
const remark = z.string();
const ip = z.string();
const priceRate = z.number().min(0);
const price = z.number().min(0);
const tags = z.array(z.string().trim());
const connInfo = z.json();

// ── database read schema ─────────────────────────────────────────────────────
// 必须完成一个完整的 Node 的 schema
export const node = z.object({ id, subscriptionId, name, protocol, remark, ip, priceRate, price, tags, connInfo });
// 必须断言 zod 体系和 drizzle 表结构的一致性
assert<Equals<z.infer<typeof node>, typeof nodeTable.$inferSelect>>();
export type Node = z.infer<typeof node>;

export const nodeSetState = z.object({
  id: z.number().int(),
  version: z.number().int().nonnegative(),
});
assert<Equals<z.infer<typeof nodeSetState>, typeof nodeSetStateTable.$inferSelect>>();

export const newItem = (): Node => ({
  id: "",
  subscriptionId: "",
  tags: [],
  protocol: "",
  name: "",
  remark: "",
  ip: "",
  priceRate: 1,
  price: 0,
  connInfo: {},
});

// Node 管理列表始终携带完整 Subscription；前端筛选与选择组件依赖父记录字段。
export const aggregatedNode = node.extend({ subscription });
export type AggregatedNode = z.infer<typeof aggregatedNode>;

// ── api schemas ──────────────────────────────────────────────────────────────

const writeNode = node.extend({
  name: z.string().trim().max(64),
  protocol: z.string().trim().max(32),
  remark: z.string().trim().max(512),
  ip: z.union([z.ipv4(), z.ipv6()]),
});

export const create = {
  // id 由数据库或订阅同步的 UUIDv5 流程管理，普通创建禁止下发。
  body: writeNode.omit({ id: true }),
};

export const upsert = {
  body: writeNode.omit({ id: true }).extend({ id: z.union([id, z.literal("")]).optional() }),
};
