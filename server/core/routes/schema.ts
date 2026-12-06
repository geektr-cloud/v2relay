import { z } from "zod";
import { type Equals, assert } from "tsafe";
import type { route as routeTable } from "@server/schema";
import { filterSchema } from "../nodes/node-filter";
import { ROUTE_FEATURE_VALUES, routeConfig, routeLoadBalanceConfig } from "./config";

export {
  DEFAULT_ROUTE_CONFIG,
  ROUTE_FEATURE_VALUES,
  ROUTE_GROUP_TYPE_VALUES,
  ROUTE_LB_HASH_KEY_VALUES,
  ROUTE_LB_STRATEGY_VALUES,
  routeConfig,
  routeLoadBalanceConfig,
} from "./config";
export type {
  RouteConfig,
  RouteFeature,
  RouteGroupType,
  RouteLoadBalanceConfig,
  RouteLoadBalanceHashKey,
  RouteLoadBalanceStrategy,
} from "./config";

export const OUTBOUND_VALUES = ["DIRECT", "REJECT", "REJECT-DROP", "PROXY"] as const;
export type Outbound = (typeof OUTBOUND_VALUES)[number];

const id = z.uuid();
const name = z.string().trim().min(1).max(64);
const overrideName = z.string().trim().max(64);
const outbound = z.string().refine((v) => (OUTBOUND_VALUES as readonly string[]).includes(v), {
  message: "invalid outbound",
});
const rulesets = z.array(z.uuid());
const rules = z.string();
const feature = z.string().refine((value) => (ROUTE_FEATURE_VALUES as readonly string[]).includes(value), {
  message: "invalid route feature",
});
const features = z
  .array(feature)
  .default([])
  .refine((values) => new Set(values).size === values.length, { message: "duplicate route feature" });
const config = routeConfig.nullable().default(null);
const lb_config = routeLoadBalanceConfig.nullable().default(null);
const filter = filterSchema;

export const route = z.object({
  id,
  name,
  overrideName,
  outbound,
  rulesets,
  rules,
  features,
  config,
  lb_config,
  filter,
});
assert<Equals<z.infer<typeof route>, typeof routeTable.$inferSelect>>();
export type Route = z.infer<typeof route>;
export const newItem = (): Route => ({
  id: "",
  name: "",
  overrideName: "",
  outbound: "PROXY",
  rulesets: [],
  rules: "",
  features: [],
  config: null,
  lb_config: null,
  filter: { type: "none" },
});

export const create = {
  body: route.omit({ id: true }),
};

export const upsert = {
  body: route.extend({ id: z.union([id, z.literal("")]).optional() }),
};
