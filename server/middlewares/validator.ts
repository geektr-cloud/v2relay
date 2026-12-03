import { zValidator as zv } from "@hono/zod-validator";
import z from "zod";

export const paramId = zv("param", z.object({ id: z.uuid() }));
