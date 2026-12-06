import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { v7 as uuidv7 } from "uuid";
import { createJiti } from "jiti";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const acruxAuthEntry = import.meta.resolve("@geektr.cloud/acrux-auth");
const acruxAuthRequire = createRequire(acruxAuthEntry);
const openpgp = acruxAuthRequire("openpgp");
const { cose, isoBase64URL, isoCBOR } = acruxAuthRequire("@simplewebauthn/server/helpers");
// Node does not strip TypeScript types inside node_modules; the smoke script uses jiti for this source-only module.
const { buildPubKeyCredentialProofMessage } = await createJiti(import.meta.url).import(
  new URL("./pubkey-proof.ts", acruxAuthEntry).href,
);
const state = await mkdtemp(join(tmpdir(), "v2relay-worker-smoke-"));
const logPath = join(tmpdir(), `v2relay-worker-smoke-${process.pid}-${Date.now()}.log`);
const testSessionSecret = "v2relay-local-session-secret-only";
const adminCapability = "passkey:admin-capability";
const publicOrigin = "https://example.com";
const missingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const fixtureBody = "v2relay local worker smoke\n";
const subscriptionFixtureBody = "proxies: []\n";
const htmlFixtureBody = "<!doctype html><title>download only</title><script>globalThis.compromised = true</script>";
const fixtureSha256 = createHash("sha256").update(fixtureBody).digest("hex");
const baselineCsp = "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
const staticFileCsp = "sandbox; default-src 'none'";
const cosePublicKey = (fill) =>
  isoBase64URL.fromBuffer(
    isoCBOR.encode(
      new Map([
        [cose.COSEKEYS.kty, cose.COSEKTY.EC2],
        [cose.COSEKEYS.alg, cose.COSEALG.ES256],
        [cose.COSEKEYS.crv, cose.COSECRV.P256],
        [cose.COSEKEYS.x, new Uint8Array(32).fill(fill)],
        [cose.COSEKEYS.y, new Uint8Array(32).fill(fill + 1)],
      ]),
    ),
  );
const passkeyCredential = {
  id: Buffer.from("v2relay-worker-smoke-credential").toString("base64url"),
  public_key: cosePublicKey(1),
};
const registrationMetadata = {
  aaguid: "00000000-0000-0000-0000-000000000000",
  fmt: "none",
  counter: 7,
  transports: ["internal", "hybrid"],
  backup_eligible: false,
  backed_up: false,
  device_type: "singleDevice",
};
const sensitiveValues = new Set([testSessionSecret]);
let diagnosticOutput = "";
let workerOutput = "";
let worker;
let workerExited;
let workerError;
let cookie = "";
let managementApiToken = "";
let baseUrl = "";

const childEnv = { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]) {
  delete childEnv[name];
}

const delay = (milliseconds) => new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));

function redact(value) {
  let result = value;
  for (const secret of sensitiveValues) {
    if (secret) result = result.replaceAll(secret, "[redacted]");
  }
  return result;
}

function appendOutput(target, chunk) {
  const next = target + chunk.toString();
  return next.length > 1_000_000 ? next.slice(-1_000_000) : next;
}

function run(command, args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { cwd: root, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output = appendOutput(output, chunk);
      diagnosticOutput = appendOutput(diagnosticOutput, chunk);
    });
    child.stderr.on("data", (chunk) => {
      output = appendOutput(output, chunk);
      diagnosticOutput = appendOutput(diagnosticOutput, chunk);
    });
    child.once("error", rejectRun);
    child.once("exit", (code, signal) => {
      if (code === 0) resolveRun(output);
      else rejectRun(new Error(`${command} ${args.join(" ")} exited ${code ?? signal}`));
    });
  });
}

function generatePgpKey() {
  return new Promise((resolveGenerate, rejectGenerate) => {
    const helper = join(root, "scripts/worker-smoke-pgp.mjs");
    const child = spawn(process.execPath, [helper], { cwd: root, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      // 输出含私钥，不进入通用诊断日志。
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      diagnosticOutput = appendOutput(diagnosticOutput, chunk);
    });
    child.once("error", rejectGenerate);
    child.once("exit", (code, signal) => {
      if (code !== 0) {
        rejectGenerate(new Error(`OpenPGP key generation exited ${code ?? signal}`));
        return;
      }
      try {
        resolveGenerate(JSON.parse(stdout));
      } catch {
        rejectGenerate(new Error("OpenPGP key generation returned invalid JSON"));
      }
    });
  });
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.listen(0, "127.0.0.1", resolveListen).once("error", rejectListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object", "failed to allocate a local port");
  const { port } = address;
  await new Promise((resolveClose) => server.close(resolveClose));
  return port;
}

async function startFixture() {
  const server = http.createServer((request, response) => {
    if (request.url === "/subscription.yaml") {
      response.writeHead(200, { "content-type": "application/yaml" });
      response.end(subscriptionFixtureBody);
      return;
    }
    if (request.url === "/fixture.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(htmlFixtureBody);
      return;
    }
    if (request.url !== "/fixture.txt") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    response.end(fixtureBody);
  });
  await new Promise((resolveListen, rejectListen) => {
    server.listen(0, "127.0.0.1", resolveListen).once("error", rejectListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object", "fixture did not bind");
  return {
    url: `http://127.0.0.1:${address.port}/fixture.txt`,
    subscriptionUrl: `http://127.0.0.1:${address.port}/subscription.yaml`,
    htmlUrl: `http://127.0.0.1:${address.port}/fixture.html`,
    close: () =>
      new Promise((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      }),
  };
}

async function waitForWorker() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (workerError) throw workerError;
    if (!worker || worker.exitCode !== null || worker.signalCode !== null) {
      throw new Error("wrangler dev exited before readiness");
    }
    try {
      const response = await fetch(`${baseUrl}/api/auth/me`);
      await response.text();
      if (response.status === 200) return;
    } catch {
      // Local startup retry.
    }
    await delay(100);
  }
  throw new Error("wrangler dev readiness timeout");
}

function signalWorker(signal) {
  if (!worker?.pid) return;
  try {
    if (process.platform === "win32") worker.kill(signal);
    else process.kill(-worker.pid, signal);
  } catch (error) {
    if (error?.code !== "ESRCH") worker.kill(signal);
  }
}

async function stopWorker() {
  if (!worker || !workerExited || worker.exitCode !== null || worker.signalCode !== null) return;
  signalWorker("SIGTERM");
  let timeout;
  await Promise.race([
    workerExited,
    new Promise((resolveTimeout) => {
      timeout = setTimeout(resolveTimeout, 5_000);
    }),
  ]);
  clearTimeout(timeout);
  if (worker.exitCode === null && worker.signalCode === null) {
    signalWorker("SIGKILL");
    await workerExited;
  }
}

async function jsonRequest(path, { method = "GET", body, authenticated = true, bearer = false, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders["content-type"] = "application/json";
  if (authenticated && bearer && managementApiToken) {
    requestHeaders.authorization = `Bearer ${managementApiToken}`;
  } else if (authenticated && cookie) {
    requestHeaders.cookie = cookie;
    if (!["GET", "HEAD"].includes(method)) requestHeaders.origin = publicOrigin;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new Error(`${method} ${path} returned non-JSON with status ${response.status}`);
  }
  return { response, data };
}

async function publicRequest(path, options) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const text = await response.text();
  return { response, text };
}

async function managementRawRequest(path, { method = "GET", credential = "session", origin, body } = {}) {
  const headers = { cookie };
  if (credential === "bearer") headers.authorization = `Bearer ${managementApiToken}`;
  if (origin !== undefined) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = "application/json";
  return publicRequest(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function assertBaselineSecurityHeaders(response, label, csp = baselineCsp) {
  assert.equal(response.headers.get("x-content-type-options"), "nosniff", `${label} nosniff`);
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin", `${label} referrer policy`);
  assert.equal(response.headers.get("x-frame-options"), "DENY", `${label} frame options`);
  assert.equal(
    response.headers.get("permissions-policy"),
    "camera=(), geolocation=(), microphone=()",
    `${label} permissions policy`,
  );
  assert.equal(response.headers.get("content-security-policy"), csp, `${label} CSP`);
  assert.equal(response.headers.get("strict-transport-security"), "max-age=300", `${label} HSTS`);
}

function assertStaticFileDownloadHeaders(response, label) {
  assert.equal(response.headers.get("content-disposition"), "attachment", `${label} attachment without filename`);
  assertBaselineSecurityHeaders(response, label, staticFileCsp);
}

function signSmokeSession(value) {
  const signature = createHmac("sha256", testSessionSecret).update(value).digest("base64");
  return `__Host-acrux_session=${encodeURIComponent(`${value}.${signature}`)}`;
}

function smokeSessionCookie(
  identity = adminCapability,
  { iat = Math.floor(Date.now() / 1000), exp = iat + 3600 } = {},
) {
  return signSmokeSession(`s2.${iat}.${exp}.${identity}`);
}

let fixture;
try {
  if (process.env.SKIP_BUILD !== "1") await run("pnpm", ["build"]);
  await run("pnpm", ["wrangler", "d1", "migrations", "apply", "v2relay", "--local", "--persist-to", state, "--force"]);
  const triggerOutput = await run("pnpm", [
    "wrangler",
    "d1",
    "execute",
    "v2relay",
    "--local",
    "--persist-to",
    state,
    "--command",
    "SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'NodeSetVersion_%'",
  ]);
  for (const name of ["NodeSetVersion_node_insert", "NodeSetVersion_node_update", "NodeSetVersion_node_delete"]) {
    assert.ok(triggerOutput.includes(name), `NodeSet trigger ${name} exists in migrated D1`);
  }
  await run("pnpm", [
    "wrangler",
    "d1",
    "execute",
    "v2relay",
    "--local",
    "--persist-to",
    state,
    "--command",
    `INSERT INTO "Setting" (key, value) VALUES ('auth_session_secret', '${testSessionSecret}')`,
  ]);

  const pgpKey = await generatePgpKey();
  sensitiveValues.add(pgpKey.privateKey);
  const pgpPrivateKey = await openpgp.readPrivateKey({ armoredKey: pgpKey.privateKey });
  const createRegistration = async (credential) => {
    const message = buildPubKeyCredentialProofMessage(uuidv7(), credential);
    const signature = await openpgp.sign({
      message: await openpgp.createMessage({ binary: new TextEncoder().encode(message) }),
      signingKeys: pgpPrivateKey,
      detached: true,
      format: "armored",
    });
    return {
      fingerprint: pgpKey.fingerprint,
      message,
      signature,
      credential,
      metadata: registrationMetadata,
    };
  };

  fixture = await startFixture();
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  worker = spawn(
    "pnpm",
    [
      "wrangler",
      "dev",
      "--local",
      "--persist-to",
      state,
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      "0",
      "--var",
      `PUBLIC_ORIGIN:${publicOrigin}`,
      "--var",
      `INITIAL_PUBLIC_KEY:${pgpKey.publicKey}`,
      "--var",
      "GITHUB_PROXY:",
      "--log-level",
      "info",
    ],
    {
      cwd: root,
      env: childEnv,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  workerExited = new Promise((resolveExit) => worker.once("exit", resolveExit));
  worker.once("error", (error) => {
    workerError = error;
  });
  worker.stdout.on("data", (chunk) => {
    workerOutput = appendOutput(workerOutput, chunk);
  });
  worker.stderr.on("data", (chunk) => {
    workerOutput = appendOutput(workerOutput, chunk);
  });
  await waitForWorker();

  const unauthorized = await jsonRequest("/api/providers", { authenticated: false });
  assert.equal(unauthorized.response.status, 401, "unauthenticated management request");
  assertBaselineSecurityHeaders(unauthorized.response, "unauthenticated API response");

  for (const [path, status] of [
    ["/url-test", 204],
    ["/url-test?timestamp=123", 204],
    ["/url-test?feature=unknown", 403],
    ["/url-test?feature=", 403],
    ["/url-test?feature=ai&feature=openai", 403],
  ]) {
    const result = await publicRequest(path);
    assert.equal(result.response.status, status, `Client URL Test ${path}`);
    assert.equal(result.response.headers.get("cache-control"), "no-store", `Client URL Test no-store ${path}`);
    assert.equal(result.text, "", `Client URL Test empty body ${path}`);
    assertBaselineSecurityHeaders(result.response, `Client URL Test ${path}`);
  }
  const urlTestHead = await publicRequest("/url-test", { method: "HEAD" });
  assert.equal(urlTestHead.response.status, 204, "Client URL Test HEAD");
  assert.equal(urlTestHead.response.headers.get("cache-control"), "no-store", "Client URL Test HEAD no-store");
  assert.equal(urlTestHead.text, "", "Client URL Test HEAD empty body");
  const urlTestWrongMethod = await publicRequest("/url-test", { method: "POST" });
  assert.equal(urlTestWrongMethod.response.status, 404, "Client URL Test rejects POST");
  assert.doesNotMatch(urlTestWrongMethod.response.headers.get("content-type") ?? "", /^text\/html\b/i);

  cookie = smokeSessionCookie();
  const nonCapabilityCookie = smokeSessionCookie(`${adminCapability}:extra`);
  const sessionIat = Math.floor(Date.now() / 1000);
  const expiredCookie = smokeSessionCookie(adminCapability, { iat: sessionIat - 120, exp: sessionIat - 60 });
  const legacyCookie = signSmokeSession(`s1.${adminCapability}`);
  for (const sessionCookie of [cookie, nonCapabilityCookie, expiredCookie, legacyCookie]) {
    sensitiveValues.add(sessionCookie);
  }
  for (const [label, sessionCookie, expectedAuthenticated] of [
    ["unexpired admin Session", cookie, true],
    ["non-capability Session", nonCapabilityCookie, false],
    ["expired admin Session", expiredCookie, false],
    ["legacy s1 admin Session", legacyCookie, false],
  ]) {
    const me = await jsonRequest("/api/auth/me", {
      authenticated: false,
      headers: { cookie: sessionCookie },
    });
    assert.equal(me.response.status, 200, `${label} session status`);
    assert.deepEqual(me.data, { authenticated: expectedAuthenticated }, `${label} /me authentication`);
    const business = await jsonRequest("/api/providers", {
      authenticated: false,
      headers: { cookie: sessionCookie },
    });
    assert.equal(business.response.status, expectedAuthenticated ? 200 : 401, `${label} business API authentication`);
  }
  const crossOriginMe = await jsonRequest("/api/auth/me", {
    authenticated: false,
    headers: { cookie, origin: baseUrl },
  });
  assert.deepEqual(crossOriginMe.data, { authenticated: true }, "session status GET does not require Origin");

  const legacyLogin = await publicRequest("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: publicOrigin },
    body: JSON.stringify({ username: "root", password: "removed" }),
  });
  assert.equal(legacyLogin.response.status, 404, "legacy API_TOKEN login removed");

  const initialPasskeyStatus = await jsonRequest("/api/auth/passkey/status", { authenticated: false });
  assert.deepEqual(initialPasskeyStatus.data, { enabled: false }, "passkey initially unconfigured");
  const initialPasskeys = await jsonRequest("/api/settings/passkeys");
  assert.deepEqual(initialPasskeys.data, { items: [] }, "passkey management list initially empty");

  const pubkeyKeys = await jsonRequest("/api/auth/pubkey/keys", { authenticated: false });
  assert.equal(pubkeyKeys.response.status, 200, "anonymous initial PGP key resolution");
  assert.equal(pubkeyKeys.data?.status, "ready", "inline smoke PGP key ready");
  assert.deepEqual(
    pubkeyKeys.data?.keys?.map((key) => key.fingerprint),
    [pgpKey.fingerprint],
    "resolved smoke PGP fingerprint",
  );

  const registrationBody = await createRegistration(passkeyCredential);
  const registered = await jsonRequest("/api/auth/pubkey/register", {
    method: "POST",
    body: registrationBody,
    authenticated: false,
    headers: { origin: publicOrigin },
  });
  assert.equal(registered.response.status, 200, "anonymous credential-only PGP registration");
  assert.deepEqual(registered.data, { registered: true, id: passkeyCredential.id }, "PGP registration response");
  assert.equal(registered.response.headers.get("set-cookie"), null, "PGP registration does not create a session");

  const durableStatus = await jsonRequest("/api/auth/passkey/status", { authenticated: false });
  assert.deepEqual(
    durableStatus.data,
    { enabled: true },
    "successful registration response follows durable credential visibility",
  );
  const durablePasskeys = await jsonRequest("/api/settings/passkeys");
  assert.equal(durablePasskeys.response.status, 200, "registered passkey management list");
  assert.equal(durablePasskeys.data?.items?.length, 1, "registered passkey persisted once");
  const durablePasskey = durablePasskeys.data?.items?.[0];
  assert.equal(durablePasskey?.id, passkeyCredential.id, "registered credential id persisted");
  assert.equal(durablePasskey?.public_key, passkeyCredential.public_key, "registered COSE public key persisted");
  assert.equal(durablePasskey?.name, null, "registered passkey has no invented name");
  assert.deepEqual(durablePasskey?.metadata, registrationMetadata, "registration metadata persisted");
  assert.equal(durablePasskey?.provider, null, "zero AAGUID does not require a provider lookup");
  assert.equal(typeof durablePasskey?.createdAt, "string", "registered credential has a durable timestamp");

  const replayedRegistration = await jsonRequest("/api/auth/pubkey/register", {
    method: "POST",
    body: registrationBody,
  });
  assert.equal(replayedRegistration.response.status, 200, "same PGP proof is an idempotent retry");
  assert.deepEqual(replayedRegistration.data, { registered: true, id: passkeyCredential.id });
  const replayedPasskeys = await jsonRequest("/api/settings/passkeys");
  assert.deepEqual(replayedPasskeys.data, durablePasskeys.data, "idempotent retry leaves one unchanged record");

  const conflictingRegistration = await jsonRequest("/api/auth/pubkey/register", {
    method: "POST",
    body: await createRegistration({ ...passkeyCredential, public_key: cosePublicKey(3) }),
  });
  assert.equal(conflictingRegistration.response.status, 409, "same credential id with another COSE key conflicts");
  assert.deepEqual(conflictingRegistration.data, { error: "Conflict" }, "PGP registration conflict response");
  const conflictPasskeys = await jsonRequest("/api/settings/passkeys");
  assert.deepEqual(conflictPasskeys.data, durablePasskeys.data, "conflict does not replace credential or metadata");

  const initialTokenStatus = await jsonRequest("/api/settings/api-token");
  assert.deepEqual(initialTokenStatus.data, { configured: false }, "management token initially unconfigured");
  const createdManagementToken = await jsonRequest("/api/settings/api-token", { method: "POST" });
  assert.equal(createdManagementToken.response.status, 200, "management token generation");
  managementApiToken = createdManagementToken.data?.token ?? "";
  assert.match(managementApiToken, /^v2r_[A-Za-z0-9_-]{43}$/, "management token format");
  assert.equal(createdManagementToken.data?.enabled, true, "management token initially enabled");
  assert.ok(!("hash" in createdManagementToken.data), "management token hash is never returned");
  sensitiveValues.add(managementApiToken);

  const bearerProviders = await jsonRequest("/api/providers", { bearer: true });
  assert.equal(bearerProviders.response.status, 200, "management token business API access");
  const bearerSettings = await jsonRequest("/api/settings/api-token", { bearer: true });
  assert.equal(bearerSettings.response.status, 403, "management token cannot read security settings");

  const disabledManagementToken = await jsonRequest("/api/settings/api-token/enabled", {
    method: "PATCH",
    body: { enabled: false },
  });
  assert.equal(disabledManagementToken.data?.enabled, false, "management token disabled");
  const disabledBearer = await jsonRequest("/api/providers", { bearer: true });
  assert.equal(disabledBearer.response.status, 401, "disabled management token rejected");
  const enabledManagementToken = await jsonRequest("/api/settings/api-token/enabled", {
    method: "PATCH",
    body: { enabled: true },
  });
  assert.equal(enabledManagementToken.data?.enabled, true, "management token re-enabled");
  const reenabledBearer = await jsonRequest("/api/providers", { bearer: true });
  assert.equal(reenabledBearer.response.status, 200, "re-enabled management token accepted");

  const previousManagementToken = managementApiToken;
  const rotatedManagementToken = await jsonRequest("/api/settings/api-token/rotate", { method: "POST" });
  managementApiToken = rotatedManagementToken.data?.token ?? "";
  assert.equal(rotatedManagementToken.response.status, 200, "management token rotation");
  assert.match(managementApiToken, /^v2r_[A-Za-z0-9_-]{43}$/, "rotated management token format");
  assert.notEqual(managementApiToken, previousManagementToken, "rotated management token changed");
  sensitiveValues.add(managementApiToken);
  const oldManagementBearer = await jsonRequest("/api/providers", {
    authenticated: false,
    headers: { authorization: `Bearer ${previousManagementToken}` },
  });
  assert.equal(oldManagementBearer.response.status, 401, "rotated management token immediately invalidated");
  const rotatedBearer = await jsonRequest("/api/providers", { bearer: true });
  assert.equal(rotatedBearer.response.status, 200, "new management token accepted");
  const tokenStatus = await jsonRequest("/api/settings/api-token");
  assert.ok(
    !("token" in tokenStatus.data) && !("hash" in tokenStatus.data),
    "token status never returns reusable secret material",
  );

  await jsonRequest("/api/settings/api-token/enabled", { method: "PATCH", body: { enabled: false } });
  const disabledRotation = await jsonRequest("/api/settings/api-token/rotate", { method: "POST" });
  managementApiToken = disabledRotation.data?.token ?? "";
  assert.equal(disabledRotation.data?.enabled, false, "rotation preserves disabled state");
  sensitiveValues.add(managementApiToken);
  const disabledRotatedBearer = await jsonRequest("/api/providers", { bearer: true });
  assert.equal(disabledRotatedBearer.response.status, 401, "disabled rotated token remains disabled");
  await jsonRequest("/api/settings/api-token/enabled", { method: "PATCH", body: { enabled: true } });
  const finalBearer = await jsonRequest("/api/providers", { bearer: true });
  assert.equal(finalBearer.response.status, 200, "disabled rotated token works after explicit enable");

  const bearerNoSessionFallback = await jsonRequest("/api/providers", {
    headers: { cookie, authorization: `Bearer ${previousManagementToken}` },
  });
  assert.equal(bearerNoSessionFallback.response.status, 401, "invalid bearer cannot fall back to session");

  const invalidBearerAuthRegistration = await jsonRequest("/api/auth/passkey/register/options", {
    method: "POST",
    authenticated: false,
    headers: { cookie, origin: publicOrigin, authorization: `Bearer ${previousManagementToken}` },
  });
  assert.equal(invalidBearerAuthRegistration.response.status, 401, "invalid bearer cannot use auth-route session");
  const validBearerAuthRegistration = await jsonRequest("/api/auth/passkey/register/options", {
    method: "POST",
    bearer: true,
    headers: { cookie, origin: publicOrigin },
  });
  assert.equal(
    validBearerAuthRegistration.response.status,
    401,
    "automation bearer cannot register passkeys with a session fallback",
  );

  const validBearerMe = await jsonRequest("/api/auth/me", {
    authenticated: false,
    headers: { cookie, authorization: `Bearer ${managementApiToken}` },
  });
  assert.equal(validBearerMe.response.status, 200, "valid Bearer reaches the auth mount");
  assert.deepEqual(validBearerMe.data, { authenticated: false }, "valid Bearer never falls back to Session");
  const invalidBearerMe = await jsonRequest("/api/auth/me", {
    authenticated: false,
    headers: { cookie, authorization: `Bearer ${previousManagementToken}` },
  });
  assert.equal(invalidBearerMe.response.status, 401, "invalid Bearer is rejected before the auth mount exclusion");
  const nonBearerAuthorizationMe = await jsonRequest("/api/auth/me", {
    authenticated: false,
    headers: { cookie, authorization: "Basic YWRtaW46cGFzc3dvcmQ=" },
  });
  assert.equal(nonBearerAuthorizationMe.response.status, 401, "any Authorization header selects the Bearer path");

  for (const [label, headers, expectedStatus] of [
    ["admin Session", { cookie, origin: publicOrigin }, 200],
    ["admin Session without Origin", { cookie }, 403],
    ["admin Session with request Origin", { cookie, origin: baseUrl }, 403],
    ["admin Session with malformed Origin", { cookie, origin: "not a URL" }, 403],
    ["non-capability Session", { cookie: nonCapabilityCookie, origin: publicOrigin }, 200],
    ["non-capability Session with cross Origin", { cookie: nonCapabilityCookie, origin: baseUrl }, 403],
    [
      "valid Bearer with admin Session",
      { cookie, origin: publicOrigin, authorization: `Bearer ${managementApiToken}` },
      200,
    ],
    [
      "invalid Bearer with admin Session",
      { cookie, origin: publicOrigin, authorization: `Bearer ${previousManagementToken}` },
      401,
    ],
  ]) {
    const logout = await jsonRequest("/api/auth/logout", {
      method: "POST",
      authenticated: false,
      headers,
    });
    assert.equal(logout.response.status, expectedStatus, `${label} logout`);
    if (expectedStatus === 200) {
      assert.deepEqual(logout.data, { ok: true }, `${label} logout response`);
      assert.match(
        logout.response.headers.get("set-cookie") ?? "",
        /__Host-acrux_session=/,
        `${label} logout clears cookie`,
      );
    }
  }

  const sessionRegistrationBody = await createRegistration(passkeyCredential);
  for (const [label, headers, expectedStatus] of [
    ["admin Session", { cookie, origin: publicOrigin }, 200],
    ["admin Session without Origin", { cookie }, 200],
    ["admin Session with request Origin", { cookie, origin: baseUrl }, 403],
    ["admin Session with malformed Origin", { cookie, origin: "not a URL" }, 403],
    ["non-capability Session", { cookie: nonCapabilityCookie, origin: publicOrigin }, 401],
    ["non-capability Session with cross Origin", { cookie: nonCapabilityCookie, origin: baseUrl }, 401],
    ["missing credentials", { origin: publicOrigin }, 401],
    [
      "valid Bearer with admin Session",
      { cookie, origin: publicOrigin, authorization: `Bearer ${managementApiToken}` },
      401,
    ],
    [
      "invalid Bearer with admin Session",
      { cookie, origin: publicOrigin, authorization: `Bearer ${previousManagementToken}` },
      401,
    ],
  ]) {
    const passkeyRegistration = await jsonRequest("/api/auth/passkey/register/options", {
      method: "POST",
      authenticated: false,
      headers,
    });
    assert.equal(passkeyRegistration.response.status, expectedStatus, `${label} Passkey registration`);
    if (expectedStatus === 200) {
      assert.equal(typeof passkeyRegistration.data?.challenge, "string", `${label} Passkey registration options`);
    }

    const pgpRegistration = await jsonRequest("/api/auth/pubkey/register", {
      method: "POST",
      body: sessionRegistrationBody,
      authenticated: false,
      headers,
    });
    assert.equal(pgpRegistration.response.status, expectedStatus, `${label} PGP registration`);
    if (expectedStatus === 200) {
      assert.deepEqual(
        pgpRegistration.data,
        { registered: true, id: passkeyCredential.id },
        `${label} PGP idempotent registration`,
      );
    }
  }

  for (const [label, headers, expectedStatus] of [
    ["admin Session without Origin", { cookie }, 403],
    ["admin Session with request Origin", { cookie, origin: baseUrl }, 403],
    ["admin Session with malformed Origin", { cookie, origin: "not a URL" }, 403],
    ["non-capability Session", { cookie: nonCapabilityCookie, origin: publicOrigin }, 401],
    ["non-capability Session without Origin", { cookie: nonCapabilityCookie }, 401],
    [
      "invalid Bearer with admin Session",
      { cookie, origin: publicOrigin, authorization: `Bearer ${previousManagementToken}` },
      401,
    ],
  ]) {
    const write = await jsonRequest("/api/providers", {
      method: "POST",
      body: { name: label, url: "", syncTags: false },
      authenticated: false,
      headers,
    });
    assert.equal(write.response.status, expectedStatus, `${label} business write`);
  }

  const bearerCreatedProvider = await jsonRequest("/api/providers", {
    method: "POST",
    body: { name: "Bearer Origin bypass", url: "", syncTags: false },
    bearer: true,
    headers: { cookie, origin: baseUrl },
  });
  assert.equal(bearerCreatedProvider.response.status, 200, "valid Bearer business write ignores Session and Origin");
  const bearerProviderId = bearerCreatedProvider.data?.id;
  assert.equal(typeof bearerProviderId, "string", "Bearer business write created a Provider");
  const bearerDeletedProvider = await jsonRequest(`/api/providers/${bearerProviderId}`, {
    method: "DELETE",
    bearer: true,
  });
  assert.equal(bearerDeletedProvider.response.status, 200, "valid Bearer business write does not require Origin");

  for (const [entity, label] of [
    ["providers", "Provider"],
    ["tags", "Tag"],
  ]) {
    const missing = await jsonRequest(`/api/${entity}/${missingId}`);
    assert.equal(missing.response.status, 404, `${label} missing UUID status`);
    assert.deepEqual(missing.data, { status: 404, error: `${label} not found` }, `${label} missing UUID body`);
  }

  const initialProviders = await jsonRequest("/api/providers");
  assert.equal(initialProviders.response.status, 200, "Provider list");
  assert.deepEqual(initialProviders.data, [], "Provider initial list");

  const createdProvider = await jsonRequest("/api/providers", {
    method: "POST",
    body: { name: "Smoke provider", url: "", syncTags: false },
  });
  assert.equal(createdProvider.response.status, 200, "Provider create");
  const providerId = createdProvider.data?.id;
  assert.ok(typeof providerId === "string" && providerId.length > 0, "Provider id");

  const fetchedProvider = await jsonRequest(`/api/providers/${providerId}`);
  assert.equal(fetchedProvider.response.status, 200, "Provider get");
  assert.equal(fetchedProvider.data?.name, "Smoke provider", "Provider get name");

  const updatedProvider = await jsonRequest(`/api/providers/${providerId}`, {
    method: "PUT",
    body: { name: "Smoke provider updated", url: "", syncTags: true },
  });
  assert.equal(updatedProvider.response.status, 200, "Provider update");
  assert.equal(updatedProvider.data?.name, "Smoke provider updated", "Provider update name");
  assert.equal(updatedProvider.data?.syncTags, true, "Provider update syncTags");

  const providerList = await jsonRequest("/api/providers");
  assert.equal(providerList.data?.length, 1, "Provider list after update");
  assert.equal(providerList.data?.[0]?.name, "Smoke provider updated", "Provider persisted update");

  const deletedProvider = await jsonRequest(`/api/providers/${providerId}`, { method: "DELETE" });
  assert.equal(deletedProvider.response.status, 200, "Provider delete");
  const missingProvider = await jsonRequest(`/api/providers/${providerId}`);
  assert.equal(missingProvider.response.status, 404, "Provider deleted get");

  const fileName = "fixtures/smoke.txt";
  const createdFile = await jsonRequest("/api/static-files", {
    method: "POST",
    body: { name: fileName, url: fixture.url, expire: 60 },
  });
  assert.equal(createdFile.response.status, 200, "StaticFile create");
  const fileId = createdFile.data?.id;
  assert.ok(typeof fileId === "string" && fileId.length > 0, "StaticFile id");

  for (const publicName of [fileName, fileId]) {
    const accessKind = publicName === fileId ? "UUID" : "name";
    const encodedPath = publicName.split("/").map(encodeURIComponent).join("/");
    const content = await publicRequest(`/files/${encodedPath}`, { headers: { "accept-encoding": "identity" } });
    assert.equal(content.response.status, 200, `StaticFile public content ${accessKind}`);
    assert.equal(content.text, fixtureBody, "StaticFile public body");
    assert.equal(content.response.headers.get("content-type"), "text/plain; charset=utf-8", "StaticFile content type");
    assert.equal(
      content.response.headers.get("content-length"),
      String(Buffer.byteLength(fixtureBody)),
      "StaticFile content length",
    );
    assertStaticFileDownloadHeaders(content.response, `StaticFile ${accessKind} GET`);
    assert.equal(content.response.headers.get("etag"), `"${fixtureSha256}"`, `StaticFile ${accessKind} ETag`);

    const fileHead = await publicRequest(`/files/${encodedPath}`, {
      method: "HEAD",
      headers: { "accept-encoding": "identity" },
    });
    assert.equal(fileHead.response.status, 200, `StaticFile ${accessKind} HEAD`);
    assert.equal(fileHead.text, "", `StaticFile ${accessKind} HEAD empty body`);
    assert.equal(fileHead.response.headers.get("content-length"), String(Buffer.byteLength(fixtureBody)));
    assert.equal(fileHead.response.headers.get("etag"), `"${fixtureSha256}"`, `StaticFile ${accessKind} HEAD ETag`);
    assertStaticFileDownloadHeaders(fileHead.response, `StaticFile ${accessKind} HEAD`);

    for (const method of ["GET", "HEAD"]) {
      const notModified = await publicRequest(`/files/${encodedPath}`, {
        method,
        headers: { "if-none-match": `"${fixtureSha256}"` },
      });
      assert.equal(notModified.response.status, 304, `StaticFile ${accessKind} ${method} 304`);
      assert.equal(notModified.text, "", `StaticFile ${accessKind} ${method} 304 empty body`);
      assert.equal(notModified.response.headers.get("etag"), `"${fixtureSha256}"`);
      assertStaticFileDownloadHeaders(notModified.response, `StaticFile ${accessKind} ${method} 304`);
    }

    const digest = await publicRequest(`/files/${encodedPath}/sha256`);
    assert.equal(digest.response.status, 200, "StaticFile public sha256 status");
    assert.equal(digest.text, fixtureSha256, "StaticFile public sha256 body");
    assert.equal(digest.response.headers.get("content-disposition"), null, "StaticFile sha256 is not an attachment");
    assertBaselineSecurityHeaders(digest.response, "StaticFile sha256");
  }

  for (const specialFileName of ["fixtures/查询 空格?#%.txt", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]) {
    const specialFile = await jsonRequest("/api/static-files", {
      method: "POST",
      body: { name: specialFileName, url: fixture.url, expire: 60 },
    });
    assert.equal(specialFile.response.status, 200, `StaticFile special-name create ${specialFileName}`);
    const encodedPath = specialFileName.split("/").map(encodeURIComponent).join("/");
    const content = await publicRequest(`/files/${encodedPath}`);
    assert.equal(content.response.status, 200, `StaticFile special-name public content ${specialFileName}`);
    assert.equal(content.text, fixtureBody, `StaticFile special-name body ${specialFileName}`);
    assertStaticFileDownloadHeaders(content.response, `StaticFile special name ${specialFileName}`);
  }

  const htmlFile = await jsonRequest("/api/static-files", {
    method: "POST",
    body: { name: "fixtures/active.html", url: fixture.htmlUrl, expire: 60 },
  });
  assert.equal(htmlFile.response.status, 200, "StaticFile HTML create");
  const htmlContent = await publicRequest("/files/fixtures/active.html");
  assert.equal(htmlContent.response.status, 200, "StaticFile active HTML status");
  assert.equal(htmlContent.text, htmlFixtureBody, "StaticFile active HTML body preserved");
  assert.equal(htmlContent.response.headers.get("content-type"), "text/html; charset=utf-8");
  assertStaticFileDownloadHeaders(htmlContent.response, "StaticFile active HTML");

  const malformedFilePath = await publicRequest("/files/%");
  assert.equal(malformedFilePath.response.status, 400, "StaticFile malformed percent encoding");
  assert.doesNotMatch(malformedFilePath.response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const actionProvider = await jsonRequest("/api/providers", {
    method: "POST",
    body: { name: "Management action provider", url: "", syncTags: false },
  });
  assert.equal(actionProvider.response.status, 200, "management action Provider create");
  const actionSubscription = await jsonRequest("/api/subscriptions", {
    method: "POST",
    body: {
      providerId: actionProvider.data?.id,
      name: "Management action subscription",
      remark: "",
      urls: [fixture.subscriptionUrl],
      enabled: true,
      price: 0,
    },
  });
  assert.equal(actionSubscription.response.status, 200, "management action Subscription create");
  const actionSubscriptionId = actionSubscription.data?.id;
  assert.equal(typeof actionSubscriptionId, "string", "management action Subscription id");
  const actionRuleset = await jsonRequest("/api/rulesets", {
    method: "POST",
    body: { name: "Management action ruleset", description: "", url: fixture.url, rules: "" },
  });
  assert.equal(actionRuleset.response.status, 200, "management action Ruleset create");
  const actionRulesetId = actionRuleset.data?.id;
  assert.equal(typeof actionRulesetId, "string", "management action Ruleset id");

  const legacyUnsafeGets = [
    {
      label: "Subscription status",
      path: `/api/subscriptions/${actionSubscriptionId}/status`,
      validate: (text) => {
        const data = JSON.parse(text);
        assert.equal(data.sourceUrl, fixture.subscriptionUrl, "Subscription status source URL");
        assert.equal(data.contentType, "application/yaml", "Subscription status content type");
      },
    },
    {
      label: "Subscription cache-first content",
      path: `/api/subscriptions/${actionSubscriptionId}/content`,
      expectedBody: subscriptionFixtureBody,
    },
    {
      label: "Subscription forced content",
      path: `/api/subscriptions/${actionSubscriptionId}/content?force_reload=true`,
      expectedBody: subscriptionFixtureBody,
    },
    {
      label: "Ruleset max_age=0 content",
      path: `/api/rulesets/${actionRulesetId}/content?max_age=0`,
      expectedBody: fixtureBody,
    },
    {
      label: "Ruleset force_reload content",
      path: `/api/rulesets/${actionRulesetId}/content?force_reload=true`,
      expectedBody: fixtureBody,
    },
    {
      label: "Ruleset max_age=0 parsed",
      path: `/api/rulesets/${actionRulesetId}/parsed?max_age=0`,
      validate: (text) => {
        const data = JSON.parse(text);
        for (const key of ["classical", "domain", "ipcidr"]) assert.ok(Array.isArray(data[key]), `parsed ${key}`);
      },
    },
    {
      label: "StaticFile forced content",
      path: `/api/static-files/${fileId}/content?force_reload=true`,
      expectedBody: fixtureBody,
    },
  ];
  for (const { label, path, expectedBody, validate } of legacyUnsafeGets) {
    for (const [attempt, credential, origin, expectedStatus] of [
      ["same-origin Session", "session", publicOrigin, 200],
      ["cross-origin Session", "session", baseUrl, 403],
      ["Session without Origin", "session", undefined, 403],
      ["cross-origin Bearer", "bearer", baseUrl, 200],
      ["Bearer without Origin", "bearer", undefined, 200],
    ]) {
      const result = await managementRawRequest(path, { credential, origin });
      assert.equal(result.response.status, expectedStatus, `${label}: ${attempt}`);
      if (expectedStatus === 200 && expectedBody !== undefined) {
        assert.equal(result.text, expectedBody, `${label}: ${attempt} body`);
      }
      if (expectedStatus === 200) validate?.(result.text);
    }
  }

  for (const { path, expectedBody, json } of [
    { path: `/api/rulesets/${actionRulesetId}/content?max_age=60`, expectedBody: fixtureBody },
    { path: `/api/static-files/${fileId}/content?force_reload=false`, expectedBody: fixtureBody },
    { path: `/api/rulesets/${actionRulesetId}/status`, json: true },
    { path: `/api/rulesets/${actionRulesetId}/parsed?max_age=60`, json: true },
    { path: `/api/static-files/${fileId}/status`, json: true },
  ]) {
    for (const origin of [undefined, baseUrl]) {
      const result = await managementRawRequest(path, { origin });
      assert.equal(result.response.status, 200, `ordinary management GET remains safe for Session: ${path}`);
      if (expectedBody !== undefined) assert.equal(result.text, expectedBody, `ordinary management GET body: ${path}`);
      if (json) assert.ok(JSON.parse(result.text), `ordinary management GET JSON: ${path}`);
    }
  }

  const managementActions = [
    {
      label: "Subscription cache-first sync",
      path: `/api/subscriptions/${actionSubscriptionId}/sync`,
      body: { forceReload: false },
      expectedBody: subscriptionFixtureBody,
    },
    {
      label: "Subscription forced sync",
      path: `/api/subscriptions/${actionSubscriptionId}/sync`,
      body: { forceReload: true },
      expectedBody: subscriptionFixtureBody,
    },
    {
      label: "Ruleset refresh",
      path: `/api/rulesets/${actionRulesetId}/refresh`,
      body: undefined,
      expectedBody: fixtureBody,
    },
    {
      label: "StaticFile refresh",
      path: `/api/static-files/${fileId}/refresh`,
      body: undefined,
      expectedBody: fixtureBody,
    },
  ];
  for (const { label, path, body, expectedBody } of managementActions) {
    for (const [attempt, credential, origin, expectedStatus] of [
      ["same-origin Session", "session", publicOrigin, 200],
      ["cross-origin Session", "session", baseUrl, 403],
      ["Session without Origin", "session", undefined, 403],
      ["cross-origin Bearer", "bearer", baseUrl, 200],
      ["Bearer without Origin", "bearer", undefined, 200],
    ]) {
      const result = await managementRawRequest(path, { method: "POST", credential, origin, body });
      assert.equal(result.response.status, expectedStatus, `${label}: ${attempt}`);
      if (expectedStatus === 200) assert.equal(result.text, expectedBody, `${label}: ${attempt} body`);
    }
  }
  const defaultSync = await managementRawRequest(`/api/subscriptions/${actionSubscriptionId}/sync`, {
    method: "POST",
    origin: publicOrigin,
    body: {},
  });
  assert.equal(defaultSync.response.status, 200, "Subscription sync defaults to cache-first");
  assert.equal(defaultSync.text, subscriptionFixtureBody, "Subscription default sync body");

  const createdConfig = await jsonRequest("/api/app-configs", {
    method: "PUT",
    body: {
      name: "Smoke config",
      overrideName: "Smoke 配置",
      template: "port: 7890\n",
      config: {},
      nodeFilter: { type: "none" },
      keepNoResolve: false,
    },
  });
  assert.equal(createdConfig.response.status, 200, "AppConfig PUT create");
  const configId = createdConfig.data?.id;
  const oldToken = createdConfig.data?.apiToken;
  assert.ok(typeof configId === "string" && configId.length > 0, "AppConfig id");
  assert.ok(typeof oldToken === "string" && oldToken.length > 0, "AppConfig generated token");
  assert.deepEqual(createdConfig.data?.config, { routes: [] }, "AppConfig legacy config normalization");
  sensitiveValues.add(oldToken);

  // Bypass API normalization to prove a historical raw {} row can still be rendered.
  await run("pnpm", [
    "wrangler",
    "d1",
    "execute",
    "v2relay",
    "--local",
    "--persist-to",
    state,
    "--command",
    `UPDATE "AppConfig" SET "config" = '{}' WHERE "id" = '${configId}'`,
  ]);

  const subscription = await publicRequest(`/sub/${oldToken}`);
  assert.equal(subscription.response.status, 200, "public subscription GET");
  assert.match(subscription.response.headers.get("content-type") ?? "", /^text\/yaml\b/, "subscription content type");
  assert.match(subscription.text, /port: 7890/, "subscription rendered template");
  assert.match(subscription.text, /MATCH,DIRECT/, "subscription fallback rule");
  assertBaselineSecurityHeaders(subscription.response, "subscription GET");
  const etag = subscription.response.headers.get("etag");
  assert.ok(etag, "subscription ETag");

  const head = await publicRequest(`/sub/${oldToken}`, { method: "HEAD" });
  assert.equal(head.response.status, 200, "public subscription HEAD");
  assert.equal(head.text, "", "subscription HEAD empty body");
  assert.equal(head.response.headers.get("etag"), etag, "subscription HEAD ETag");
  assertBaselineSecurityHeaders(head.response, "subscription HEAD");

  const notModified = await publicRequest(`/sub/${oldToken}`, { headers: { "if-none-match": etag } });
  assert.equal(notModified.response.status, 304, "subscription conditional GET");
  assert.equal(notModified.text, "", "subscription 304 empty body");
  assert.equal(notModified.response.headers.get("etag"), etag, "subscription 304 ETag");
  assertBaselineSecurityHeaders(notModified.response, "subscription 304");

  const rotated = await jsonRequest(`/api/app-configs/${configId}/rotate-api-token`, { method: "POST" });
  assert.equal(rotated.response.status, 200, "AppConfig token rotation");
  const newToken = rotated.data?.apiToken;
  assert.ok(typeof newToken === "string" && newToken.length > 0 && newToken !== oldToken, "rotated AppConfig token");
  sensitiveValues.add(newToken);

  const oldSubscription = await publicRequest(`/sub/${oldToken}`);
  assert.equal(oldSubscription.response.status, 404, "old subscription token");
  const newSubscription = await publicRequest(`/sub/${newToken}`);
  assert.equal(newSubscription.response.status, 200, "new subscription token");
  assert.equal(newSubscription.text, subscription.text, "rotated subscription body");

  const compileProvider = await jsonRequest("/api/providers", {
    method: "POST",
    body: { name: "Compile provider", url: "", syncTags: false },
  });
  assert.equal(compileProvider.response.status, 200, "compile Provider create");
  const compileSubscription = await jsonRequest("/api/subscriptions", {
    method: "POST",
    body: {
      providerId: compileProvider.data?.id,
      name: "Compile subscription",
      remark: "",
      urls: [],
      enabled: false,
      price: 0,
    },
  });
  assert.equal(compileSubscription.response.status, 200, "compile Subscription create");
  const compileNode = await jsonRequest("/api/nodes", {
    method: "POST",
    body: {
      subscriptionId: compileSubscription.data?.id,
      name: "Smoke node",
      protocol: "ss",
      remark: "",
      ip: "127.0.0.1",
      priceRate: 1,
      price: 0,
      tags: [],
      connInfo: { name: "Smoke node", type: "ss", server: "127.0.0.1", port: 8388 },
    },
  });
  assert.equal(compileNode.response.status, 200, "compile Node create");
  const compileNodeId = compileNode.data?.id;
  assert.ok(typeof compileNodeId === "string", "compile Node id");

  const manualNode = await jsonRequest("/api/nodes", {
    method: "POST",
    body: {
      subscriptionId: null,
      appConfigId: configId,
      name: "Manual association node",
      protocol: "ss",
      remark: "Management-only association",
      ip: "198.51.100.1",
      priceRate: 1,
      price: 0,
      tags: [],
      connInfo: { name: "Manual association node", type: "ss", server: "198.51.100.1", port: 8388 },
    },
  });
  assert.equal(manualNode.response.status, 200, "self-created Node with AppConfig association");
  assert.equal(manualNode.data?.subscriptionId, null, "self-created Node has no Subscription");
  assert.equal(manualNode.data?.appConfigId, configId, "self-created Node association persisted");
  const manualNodeId = manualNode.data?.id;
  assert.ok(typeof manualNodeId === "string", "self-created Node id");

  const invalidAssociation = await jsonRequest("/api/nodes", {
    method: "POST",
    body: {
      subscriptionId: compileSubscription.data?.id,
      appConfigId: configId,
      name: "Invalid associated subscription node",
      protocol: "ss",
      remark: "",
      ip: "198.51.100.2",
      priceRate: 1,
      price: 0,
      tags: [],
      connInfo: {},
    },
  });
  assert.equal(invalidAssociation.response.status, 400, "subscription-managed Node cannot store AppConfig association");

  const missingConfigAssociation = await jsonRequest("/api/nodes", {
    method: "POST",
    body: {
      subscriptionId: null,
      appConfigId: "44444444-4444-4444-8444-444444444444",
      name: "Missing config association",
      protocol: "ss",
      remark: "",
      ip: "198.51.100.3",
      priceRate: 1,
      price: 0,
      tags: [],
      connInfo: {},
    },
  });
  assert.equal(missingConfigAssociation.response.status, 400, "Node rejects a missing AppConfig reference");

  const nodeList = await jsonRequest("/api/nodes");
  assert.equal(nodeList.response.status, 200, "Node aggregate list with self-created rows");
  const listedManualNode = nodeList.data?.find((item) => item.id === manualNodeId);
  assert.equal(
    listedManualNode?.subscription,
    null,
    "Node aggregate list uses null Subscription for self-created rows",
  );
  assert.equal(listedManualNode?.appConfigId, configId, "Node aggregate list retains AppConfig association");

  const compileRuleset = await jsonRequest("/api/rulesets", {
    method: "POST",
    body: { name: "Smoke ruleset", description: "", url: "", rules: "DOMAIN-SUFFIX,ruleset.example" },
  });
  assert.equal(compileRuleset.response.status, 200, "compile Ruleset create");
  const compileRulesetId = compileRuleset.data?.id;
  assert.ok(typeof compileRulesetId === "string", "compile Ruleset id");

  const compileRoute = await jsonRequest("/api/routes", {
    method: "POST",
    body: {
      name: "Smoke route",
      overrideName: "Smoke egress",
      outbound: "PROXY",
      rulesets: [compileRulesetId],
      rules: "SRC-IP-CIDR,192.168.0.0/16,no-resolve",
      features: ["direct", "reject"],
      config: {
        type: "fallback",
        url: "https://www.gstatic.com/generate_204",
        "expected-status": 204,
        interval: 300,
        lazy: true,
      },
      lb_config: {
        url: "https://www.gstatic.com/generate_204",
        "expected-status": 204,
        interval: 300,
        lazy: true,
        strategy: "round-robin",
        "hash-key": "",
      },
      filter: { type: "nodes", value: [compileNodeId] },
    },
  });
  assert.equal(compileRoute.response.status, 200, "compile Route create");
  const compileRouteId = compileRoute.data?.id;
  assert.ok(typeof compileRouteId === "string", "compile Route id");
  assert.deepEqual(compileRoute.data?.features, ["direct", "reject"], "Route features JSON roundtrip");
  assert.equal(compileRoute.data?.config?.type, "fallback", "Route config JSON roundtrip");
  assert.equal(compileRoute.data?.lb_config?.strategy, "round-robin", "Route lb_config JSON roundtrip");

  const updatedConfig = await jsonRequest("/api/app-configs", {
    method: "PUT",
    body: {
      id: configId,
      name: "Smoke config",
      overrideName: "Smoke 配置",
      template: "port: 7890\n",
      config: { routes: [compileRouteId] },
      nodeFilter: { type: "all" },
      keepNoResolve: true,
    },
  });
  assert.equal(updatedConfig.response.status, 200, "non-empty AppConfig update");
  assert.deepEqual(updatedConfig.data?.config, { routes: [compileRouteId] }, "non-empty AppConfig routes");

  const preview = await publicRequest(`/api/app-configs/${configId}/sub`, { headers: { cookie } });
  assert.equal(preview.response.status, 200, "management AppConfig compile preview");
  const compiled = await publicRequest(`/sub/${newToken}`);
  assert.equal(compiled.response.status, 200, "non-empty public AppConfig compile");
  assert.equal(compiled.text, preview.text, "management and public AppConfig compiler output");
  assert.match(compiled.text, /name: Smoke node/, "compiled Node proxy");
  assert.doesNotMatch(
    compiled.text,
    /Manual association node/,
    "management-only association does not change publication",
  );
  assert.match(compiled.text, /name: Smoke egress - 🔀/, "compiled Route load-balance group");
  assert.match(compiled.text, /name: Smoke egress\n\s+type: fallback/, "compiled Route configured proxy group");
  assert.match(compiled.text, /type: load-balance/, "compiled Route load-balance type");
  assert.match(compiled.text, /strategy: round-robin/, "compiled Route load-balance strategy");
  assert.match(compiled.text, /RULE-SET,Smoke_egress-domain,Smoke egress/, "compiled Ruleset provider");
  assert.match(compiled.text, /ruleset\.example/, "compiled Ruleset payload");
  assert.match(compiled.text, /SRC-IP-CIDR,192\.168\.0\.0\/16,Smoke egress,no-resolve/, "compiled keepNoResolve rule");
  assert.match(
    compiled.response.headers.get("content-disposition") ?? "",
    /filename\*=UTF-8''Smoke%20%E9%85%8D%E7%BD%AE/,
    "compiled AppConfig displayName",
  );

  const compiledEtag = compiled.response.headers.get("etag");
  assert.ok(compiledEtag, "compiled AppConfig ETag");
  const compiledHead = await publicRequest(`/sub/${newToken}`, { method: "HEAD" });
  assert.equal(compiledHead.response.status, 200, "compiled AppConfig HEAD");
  assert.equal(compiledHead.text, "", "compiled AppConfig HEAD empty body");
  assert.equal(compiledHead.response.headers.get("etag"), compiledEtag, "compiled AppConfig HEAD ETag");
  const compiledNotModified = await publicRequest(`/sub/${newToken}`, {
    headers: { "if-none-match": compiledEtag },
  });
  assert.equal(compiledNotModified.response.status, 304, "compiled AppConfig conditional GET");
  assert.equal(compiledNotModified.text, "", "compiled AppConfig 304 empty body");
  assert.equal(compiledNotModified.response.headers.get("etag"), compiledEtag, "compiled AppConfig 304 ETag");

  const cachedCompiled = await publicRequest(`/sub/${newToken}`);
  assert.equal(cachedCompiled.response.status, 200, "compiled AppConfig cache hit");
  assert.equal(cachedCompiled.text, compiled.text, "compiled AppConfig cache hit body");
  assert.equal(cachedCompiled.response.headers.get("etag"), compiledEtag, "compiled AppConfig cache hit ETag");

  const renamedNode = await jsonRequest(`/api/nodes/${compileNodeId}`, {
    method: "PUT",
    body: {
      subscriptionId: compileSubscription.data?.id,
      name: "Smoke node renamed",
      protocol: "ss",
      remark: "NodeSet invalidation",
      ip: "127.0.0.1",
      priceRate: 1,
      price: 0,
      tags: [],
      connInfo: { name: "Smoke node renamed", type: "ss", server: "127.0.0.1", port: 8388 },
    },
  });
  assert.equal(renamedNode.response.status, 200, "compile Node rename");
  const recompiled = await publicRequest(`/sub/${newToken}`);
  assert.equal(recompiled.response.status, 200, "NodeSet change republishes AppConfig");
  assert.match(recompiled.text, /name: Smoke node renamed/, "NodeSet change invalidates old YAML");
  assert.notEqual(recompiled.response.headers.get("etag"), compiledEtag, "NodeSet change invalidates old ETag");

  const deletedRuleset = await jsonRequest(`/api/rulesets/${compileRulesetId}`, { method: "DELETE" });
  assert.equal(deletedRuleset.response.status, 200, "referenced Ruleset delete");
  const unavailable = await publicRequest(`/sub/${newToken}`, {
    headers: { "if-none-match": recompiled.response.headers.get("etag") ?? "" },
  });
  assert.equal(unavailable.response.status, 503, "missing Ruleset fails public publication instead of 304");
  const unavailablePreview = await publicRequest(`/api/app-configs/${configId}/sub`, { headers: { cookie } });
  assert.equal(unavailablePreview.response.status, 503, "missing Ruleset fails management preview");

  const deletedConfig = await jsonRequest(`/api/app-configs/${configId}`, { method: "DELETE" });
  assert.equal(deletedConfig.response.status, 200, "associated AppConfig delete");
  const detachedManualNode = await jsonRequest(`/api/nodes/${manualNodeId}`);
  assert.equal(detachedManualNode.response.status, 200, "self-created Node survives AppConfig delete");
  assert.equal(detachedManualNode.data?.appConfigId, null, "AppConfig delete clears Node association");

  const indexPage = await publicRequest("/");
  assert.equal(indexPage.response.status, 200, "static index status");
  assert.match(indexPage.response.headers.get("content-type") ?? "", /^text\/html\b/, "static index content type");
  assert.equal(
    indexPage.response.headers.get("cache-control"),
    "public, max-age=0, must-revalidate",
    "HTML revalidates immediately",
  );
  assertBaselineSecurityHeaders(indexPage.response, "static index");
  const assetPath = /<script[^>]*src="(\/assets\/[^"]+)"/.exec(indexPage.text)?.[1];
  assert.ok(assetPath, "built index references a hashed asset");
  const hashedAsset = await publicRequest(assetPath, { method: "HEAD" });
  assert.equal(hashedAsset.response.status, 200, "hashed static asset status");
  assert.equal(
    hashedAsset.response.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
    "hashed asset immutable cache",
  );
  assertBaselineSecurityHeaders(hashedAsset.response, "hashed static asset");

  const spa = await publicRequest("/login");
  assert.equal(spa.response.status, 200, "SPA login route");
  assert.match(spa.response.headers.get("content-type") ?? "", /^text\/html\b/, "SPA login content type");
  assertBaselineSecurityHeaders(spa.response, "SPA fallback");
  const spaHead = await publicRequest("/login", { method: "HEAD" });
  assert.equal(spaHead.response.status, 200, "SPA login HEAD");
  assert.equal(spaHead.text, "", "SPA login HEAD empty body");
  assert.match(spaHead.response.headers.get("content-type") ?? "", /^text\/html\b/, "SPA login HEAD content type");

  for (const path of [
    "/api",
    "/api/auth/not-a-route",
    "/sub",
    "/sub/token/extra",
    "/files",
    "/files/not-a-file",
    "/url-test/not-a-route",
    "/assets/not-a-real-asset.js",
  ]) {
    const unknown = await publicRequest(path, { headers: { cookie } });
    assert.equal(unknown.response.status, 404, `unknown service path ${path}`);
    assert.doesNotMatch(
      unknown.response.headers.get("content-type") ?? "",
      /^text\/html\b/i,
      `${path} is not SPA HTML`,
    );
  }

  console.log(
    "Worker smoke passed: durable PGP passkey registration, session, management token lifecycle, CRUD, explicit management actions, legacy GET CSRF policy, secure local files, Client URL Test, subscription revalidation, asset headers, and HTTP fallback boundaries",
  );
  await rm(logPath, { force: true });
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Worker smoke failed: ${redact(message)}`);
  await writeFile(logPath, redact(`${diagnosticOutput}\n${workerOutput}`), { mode: 0o600 });
  console.error(`Sanitized diagnostic log: ${logPath}`);
  process.exitCode = 1;
} finally {
  await stopWorker();
  if (fixture) await fixture.close();
  await rm(state, { recursive: true, force: true });
}
