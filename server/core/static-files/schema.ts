import { z } from "zod";
import { type Equals, assert } from "tsafe";
import type { staticFile as staticFileTable } from "@server/schema";
import { trimmedHttpUrl } from "@server/utils/http-url-schema";

const id = z.uuid();
const name = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine((s) => !s.startsWith("/") && !s.endsWith("/") && !s.includes("//"), {
    message: "name cannot start/end with '/' or contain consecutive '/'",
  })
  .refine((s) => !s.endsWith("/sha256"), {
    message: "name cannot end with '/sha256'",
  });
const url = trimmedHttpUrl;
const expire = z.number().int().min(60);

export const staticFile = z.object({ id, name, url, expire });
assert<Equals<z.infer<typeof staticFile>, typeof staticFileTable.$inferSelect>>();
export type StaticFile = z.infer<typeof staticFile>;
export const newItem = (): StaticFile => ({
  id: "",
  name: "",
  url: "",
  expire: 86400,
});

export const create = {
  body: staticFile.omit({ id: true }),
};

export const upsert = {
  body: staticFile.extend({ id: z.union([id, z.literal("")]).optional() }),
};

export const cacheStatus = z.object({
  sourceUrl: z.string(),
  size: z.number(),
  cachedAt: z.string(),
  contentType: z.string(),
  sha256: z.string(),
});
export type CacheStatus = z.infer<typeof cacheStatus>;

const forceReload = z.stringbool().optional().default(false);

export const content = {
  query: z.object({ force_reload: forceReload }).optional().default({ force_reload: false }),
};
