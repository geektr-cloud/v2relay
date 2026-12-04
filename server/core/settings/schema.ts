import { z } from "zod";
import { type Equals, assert } from "tsafe";
import type { setting as settingTable } from "@server/schema";

export const setting = z.object({
  key: z.string().min(1),
  value: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
assert<Equals<z.infer<typeof setting>, typeof settingTable.$inferSelect>>();
export type Setting = z.infer<typeof setting>;
