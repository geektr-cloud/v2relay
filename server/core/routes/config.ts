import { z } from "zod";
import { httpUrl } from "@server/utils/http-url-schema";

export const ROUTE_FEATURE_VALUES = ["direct", "reject"] as const;
export type RouteFeature = (typeof ROUTE_FEATURE_VALUES)[number];

export const ROUTE_GROUP_TYPE_VALUES = ["url-test", "fallback", "select"] as const;
export type RouteGroupType = (typeof ROUTE_GROUP_TYPE_VALUES)[number];

export const ROUTE_LB_STRATEGY_VALUES = ["round-robin", "consistent-hashing", "sticky-sessions"] as const;
export type RouteLoadBalanceStrategy = (typeof ROUTE_LB_STRATEGY_VALUES)[number];

export const ROUTE_LB_HASH_KEY_VALUES = ["in-user", ""] as const;
export type RouteLoadBalanceHashKey = (typeof ROUTE_LB_HASH_KEY_VALUES)[number];

const groupType = z.string().refine((value) => (ROUTE_GROUP_TYPE_VALUES as readonly string[]).includes(value), {
  message: "invalid proxy group type",
});
const expectedStatus = z.number().int().min(100).max(599);
const interval = z.number().int().positive();
const tolerance = z.number().int().nonnegative();
const strategy = z.string().refine((value) => (ROUTE_LB_STRATEGY_VALUES as readonly string[]).includes(value), {
  message: "invalid load-balance strategy",
});
const hashKey = z.string().refine((value) => (ROUTE_LB_HASH_KEY_VALUES as readonly string[]).includes(value), {
  message: "invalid load-balance hash key",
});

/** Main proxy-group settings. A null Route.config uses DEFAULT_ROUTE_CONFIG at publication time. */
export const routeConfig = z.object({
  type: groupType,
  url: httpUrl,
  "expected-status": expectedStatus.optional(),
  interval: interval.optional(),
  tolerance: tolerance.optional(),
  lazy: z.boolean().optional(),
});
export type RouteConfig = z.infer<typeof routeConfig>;

/** Optional nested load-balance group settings. */
export const routeLoadBalanceConfig = z.object({
  url: httpUrl,
  "expected-status": expectedStatus,
  interval,
  lazy: z.boolean(),
  strategy,
  "hash-key": hashKey,
});
export type RouteLoadBalanceConfig = z.infer<typeof routeLoadBalanceConfig>;

export const DEFAULT_ROUTE_CONFIG = {
  type: "url-test",
  url: "https://www.gstatic.com/generate_204",
  tolerance: 50,
} as const satisfies RouteConfig;
