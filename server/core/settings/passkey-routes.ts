import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { HttpErr } from "@geektr.cloud/acrux-server";
import {
  deletePasskeyCredential,
  readPasskeyConfiguration,
  readPasskeyCredentialMetadata,
  updatePasskeyCredentialName,
} from "../auth/passkey-storage";
import { emptyPasskeyCredentialMetadata, normalizePasskeyCredentialName } from "../auth/passkey-metadata";
import { getPasskeyProvider } from "../auth/passkey-provider";

const corruptedPasskeyStorage = (): ReturnType<typeof HttpErr> => HttpErr(500, "corrupted passkey credential storage");

/** 挂载于 `/api/settings`；管理 Session 由该路由组的全局 middleware 统一要求。 */
export const passkeyManagementRoutes = new Hono()
  .get("/passkeys", async (c) => {
    const configuration = await readPasskeyConfiguration();
    if (configuration.credentials === null) {
      throw corruptedPasskeyStorage();
    }
    const sidecars = await readPasskeyCredentialMetadata(configuration.credentials.map((credential) => credential.id));
    const items = await Promise.all(
      configuration.credentials.map(async (credential) => {
        // legacy 或损坏 sidecar 均为未知；绝不伪造 counter / BE / BS。
        const sidecar = sidecars.get(credential.id) ?? emptyPasskeyCredentialMetadata();
        return {
          id: credential.id,
          public_key: credential.publicKey,
          createdAt: credential.createdAt,
          name: sidecar.name,
          metadata: sidecar.metadata,
          provider: await getPasskeyProvider(sidecar.metadata?.aaguid),
        };
      }),
    );
    return c.json({ items });
  })
  .patch("/passkeys/:id", zValidator("json", z.strictObject({ name: z.string() })), async (c) => {
    const name = normalizePasskeyCredentialName(c.req.valid("json").name);
    if (name === undefined) throw HttpErr(400, "invalid passkey name");

    const result = await updatePasskeyCredentialName(c.req.param("id"), name);
    if (result === "corrupt") throw corruptedPasskeyStorage();
    if (result === "metadata_corrupt") {
      throw HttpErr(500, "corrupted passkey metadata storage");
    }
    if (result === "not_found") throw HttpErr(404, "passkey not found");
    return c.json({ ok: true });
  })
  .delete("/passkeys/:id", async (c) => {
    const result = await deletePasskeyCredential(c.req.param("id"));
    if (result === "corrupt") throw corruptedPasskeyStorage();
    if (result === "not_found") throw HttpErr(404, "passkey not found");
    return c.json({ ok: true });
  });
