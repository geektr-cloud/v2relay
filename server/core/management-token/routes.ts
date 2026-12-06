import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { HttpErr } from "@geektr.cloud/acrux-server";
import * as schema from "./schema";
import {
  createManagementApiToken,
  getManagementApiTokenStatus,
  ManagementApiTokenConflictError,
  rotateManagementApiToken,
  setManagementApiTokenEnabled,
} from "./service";

const rethrowConflict = (error: unknown): never => {
  if (error instanceof ManagementApiTokenConflictError) throw HttpErr(409, error.message);
  throw error;
};

export const managementApiTokenRoutes = new Hono()
  .get("/", async (c) => c.json(await getManagementApiTokenStatus()))
  .post("/", async (c) => {
    const result = await createManagementApiToken();
    if (!result) throw HttpErr(409, "management API token already exists");
    return c.json(result);
  })
  .post("/rotate", async (c) => {
    const result = await rotateManagementApiToken().catch(rethrowConflict);
    if (!result) throw HttpErr(404, "management API token is not configured");
    return c.json(result);
  })
  .patch("/enabled", zValidator("json", schema.setEnabled.body), async (c) => {
    const result = await setManagementApiTokenEnabled(c.req.valid("json").enabled).catch(rethrowConflict);
    if (!result) throw HttpErr(404, "management API token is not configured");
    return c.json(result);
  });
