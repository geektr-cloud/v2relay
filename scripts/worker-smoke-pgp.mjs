import { createRequire } from "node:module";

const acruxAuthRequire = createRequire(new URL("../../arcux/packages/acrux-auth/package.json", import.meta.url));
const openpgp = acruxAuthRequire("openpgp");

// 私钥只经 stdout 管道交给父进程并加入脱敏集合，不写临时文件。
const generated = await openpgp.generateKey({
  type: "curve25519",
  userIDs: [{ name: "v2relay Worker Smoke", email: "worker-smoke@example.invalid" }],
  format: "armored",
});
const publicKey = await openpgp.readKey({ armoredKey: generated.publicKey });

process.stdout.write(
  JSON.stringify({
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    fingerprint: publicKey.getFingerprint().toUpperCase(),
  }),
);
