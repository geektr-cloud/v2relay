import { z } from "zod";

export const MANAGEMENT_API_TOKEN_KEY = "management_api_token";

export const storedManagementApiToken = z.strictObject({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  suffix: z.string().regex(/^[A-Za-z0-9_-]{4}$/),
  enabled: z.boolean(),
  createdAt: z.string(),
  rotatedAt: z.string(),
  stateChangedAt: z.string(),
});
export type StoredManagementApiToken = z.infer<typeof storedManagementApiToken>;

export const configuredManagementApiTokenStatus = z.strictObject({
  configured: z.literal(true),
  enabled: z.boolean(),
  suffix: z.string(),
  createdAt: z.string(),
  rotatedAt: z.string(),
  stateChangedAt: z.string(),
});
export const managementApiTokenStatus = z.discriminatedUnion("configured", [
  z.strictObject({ configured: z.literal(false) }),
  configuredManagementApiTokenStatus,
]);
export type ManagementApiTokenStatus = z.infer<typeof managementApiTokenStatus>;
export type ConfiguredManagementApiTokenStatus = z.infer<typeof configuredManagementApiTokenStatus>;
export type ManagementApiTokenSecret = ConfiguredManagementApiTokenStatus & { token: string };

export const setEnabled = {
  body: z.strictObject({ enabled: z.boolean() }),
};
