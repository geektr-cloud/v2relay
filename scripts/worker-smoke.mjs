import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const state = await mkdtemp(join(tmpdir(), "v2relay-worker-smoke-"));
const logPath = join(tmpdir(), `v2relay-worker-smoke-${process.pid}-${Date.now()}.log`);
const testToken = "v2relay-local-smoke-only";
const missingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const fixtureBody = "v2relay local worker smoke\n";
const fixtureSha256 = createHash("sha256").update(fixtureBody).digest("hex");
const sensitiveValues = new Set([testToken]);
let diagnosticOutput = "";
let workerOutput = "";
let worker;
let workerExited;
let workerError;
let cookie = "";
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
      if (code === 0) resolveRun();
      else rejectRun(new Error(`${command} ${args.join(" ")} exited ${code ?? signal}`));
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

async function jsonRequest(path, { method = "GET", body, authenticated = true, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders["content-type"] = "application/json";
  if (authenticated && cookie) requestHeaders.cookie = cookie;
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

let fixture;
try {
  if (process.env.SKIP_BUILD !== "1") await run("pnpm", ["build"]);
  await run("pnpm", ["wrangler", "d1", "migrations", "apply", "v2relay", "--local", "--persist-to", state, "--force"]);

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
      `API_TOKEN:${testToken}`,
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

  const login = await jsonRequest("/api/auth/login", {
    method: "POST",
    authenticated: false,
    body: { username: "root", password: testToken },
  });
  assert.equal(login.response.status, 200, "local smoke login");
  cookie = login.response.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  assert.ok(cookie, "local smoke auth cookie");
  sensitiveValues.add(cookie);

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
    const encodedPath = publicName.split("/").map(encodeURIComponent).join("/");
    const content = await publicRequest(`/files/${encodedPath}`);
    assert.equal(content.response.status, 200, `StaticFile public content ${publicName === fileId ? "UUID" : "name"}`);
    assert.equal(content.text, fixtureBody, "StaticFile public body");

    const digest = await publicRequest(`/files/${encodedPath}/sha256`);
    assert.equal(digest.response.status, 200, "StaticFile public sha256 status");
    assert.equal(digest.text, fixtureSha256, "StaticFile public sha256 body");
  }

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
  const etag = subscription.response.headers.get("etag");
  assert.ok(etag, "subscription ETag");

  const head = await publicRequest(`/sub/${oldToken}`, { method: "HEAD" });
  assert.equal(head.response.status, 200, "public subscription HEAD");
  assert.equal(head.text, "", "subscription HEAD empty body");
  assert.equal(head.response.headers.get("etag"), etag, "subscription HEAD ETag");

  const notModified = await publicRequest(`/sub/${oldToken}`, { headers: { "if-none-match": etag } });
  assert.equal(notModified.response.status, 304, "subscription conditional GET");
  assert.equal(notModified.text, "", "subscription 304 empty body");
  assert.equal(notModified.response.headers.get("etag"), etag, "subscription 304 ETag");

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

  const spa = await publicRequest("/login");
  assert.equal(spa.response.status, 200, "SPA login route");
  assert.match(spa.response.headers.get("content-type") ?? "", /^text\/html\b/, "SPA login content type");

  console.log(
    "Worker smoke passed: auth, CRUD, local files, subscription revalidation, token rotation, and SPA fallback",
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
