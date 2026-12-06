import { asc } from "drizzle-orm";
import { createCrudRoutes } from "@geektr.cloud/acrux-server";
import { db } from "@server/db";
import { provider } from "@server/schema";
import * as schema from "./schema";

export const providerRoutes = createCrudRoutes({
  db,
  table: provider,
  create: schema.create.body,
  upsert: schema.upsert.body,
  notFound: "Provider not found",
  orderBy: (t) => asc(t.name),
});
