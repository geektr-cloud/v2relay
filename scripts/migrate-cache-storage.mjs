#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { gzip as gzipCallback } from "node:zlib";
import { fileURLToPath } from "node:url";

const BUCKET = "v2relay-blobs";
const RULESET_TTL_MS = 24 * 60 * 60 * 1000;
// Legacy v1 copies do not serialize MATCH. Keep their version so the current
// parser v2 rejects them and rebuilds from raw instead of freezing a mismatch.
const PARSER_VERSION = "1";
const gzip = promisify(gzipCallback);
const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function usage() {
  console.log(`Usage: node scripts/migrate-cache-storage.mjs [--local|--remote] [--apply] [--persist-to PATH]

Defaults to --local and dry-run. --apply performs the migration.
Subscription/Ruleset KV entries are copied to R2 and left in place.
StaticFile KV entries are deleted without being copied.
No remote operation occurs unless --remote is explicit.`);
}

function parseArgs(argv) {
  const options = { remote: false, apply: false, persistTo: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--local") {
      if (options.remote) throw new Error("--local and --remote are mutually exclusive");
      options.remote = false;
    } else if (arg === "--remote") {
      if (argv.includes("--local")) throw new Error("--local and --remote are mutually exclusive");
      options.remote = true;
    } else if (arg === "--apply") {
      options.apply = true;
    } else if (arg === "--persist-to") {
      const value = argv[++index];
      if (!value) throw new Error("--persist-to requires a path");
      options.persistTo = resolve(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

async function wrangler(args, { binary = false, allowFailure = false } = {}) {
  const child = spawn(process.execPath, [join(projectRoot, "node_modules/wrangler/bin/wrangler.js"), ...args], {
    cwd: projectRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stdout = [];
  const stderr = [];
  child.stdout.on("data", (chunk) => stdout.push(chunk));
  child.stderr.on("data", (chunk) => stderr.push(chunk));
  const exitCode = await new Promise((resolveExit, reject) => {
    child.once("error", reject);
    child.once("close", resolveExit);
  });
  if (exitCode !== 0 && !allowFailure) {
    throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed: ${Buffer.concat(stderr).toString("utf8").trim()}`);
  }
  if (exitCode !== 0) return null;
  const output = Buffer.concat(stdout);
  return binary ? output : output.toString("utf8");
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function manifestKey(namespace, id) {
  return `${namespace}/${id}/current.json`;
}

function blobKey(namespace, contentHash) {
  return `${namespace}/blobs/${contentHash}.gz`;
}

function resourceId(key) {
  return key.slice(key.indexOf(":") + 1);
}

function metadataOf(entry) {
  if (!entry.metadata || typeof entry.metadata !== "object") {
    throw new Error(`${entry.name} has no cache metadata; refusing to migrate or delete it`);
  }
  return entry.metadata;
}

function rulesetExpiry(entry, cacheStatus) {
  if (Number.isFinite(entry.expiration)) return new Date(entry.expiration * 1000).toISOString();
  const cachedAt = Date.parse(cacheStatus.cachedAt);
  if (!Number.isFinite(cachedAt)) throw new Error(`${entry.name} has no valid expiration or cachedAt`);
  return new Date(cachedAt + RULESET_TTL_MS).toISOString();
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }

  const target = [options.remote ? "--remote" : "--local"];
  if (options.persistTo) target.push("--persist-to", options.persistTo);
  const temporary = await mkdtemp(join(tmpdir(), "v2relay-cache-migration-"));
  let fileSequence = 0;

  const listPrefix = async (prefix) => {
    const output = await wrangler(["kv", "key", "list", "--binding", "kv", "--prefix", prefix, ...target]);
    return JSON.parse(output);
  };
  const readKv = async (key) => wrangler(["kv", "key", "get", key, "--binding", "kv", ...target], { binary: true });
  const deleteKv = async (key) => {
    await wrangler(["kv", "key", "delete", key, "--binding", "kv", ...target]);
  };
  const putR2 = async (key, value, contentType, contentEncoding) => {
    const path = join(temporary, `object-${fileSequence++}`);
    await writeFile(path, contentEncoding === "gzip" ? await gzip(value) : value);
    await wrangler([
      "r2",
      "object",
      "put",
      `${BUCKET}/${key}`,
      "--file",
      path,
      "--content-type",
      contentType,
      ...target,
    ]);
  };
  const r2Exists = async (key) =>
    (await wrangler(["r2", "object", "get", `${BUCKET}/${key}`, "--pipe", ...target], { allowFailure: true })) !== null;

  try {
    // Sequential Wrangler processes avoid local persist lock contention and
    // make reruns deterministic before existing R2 manifests are checked.
    const subscriptions = await listPrefix("subscription:");
    const rawRulesets = await listPrefix("ruleset:");
    const parsedRulesets = await listPrefix("ruleset-parsed:");
    const staticFiles = await listPrefix("static-file:");
    const mode = options.apply ? (options.remote ? "REMOTE APPLY" : "LOCAL APPLY") : "DRY RUN";
    console.log(
      `${mode}: subscription=${subscriptions.length}, ruleset=${rawRulesets.length}, ` +
        `ruleset-parsed=${parsedRulesets.length}, static-file-delete=${staticFiles.length}`,
    );
    if (!options.apply) {
      console.log("No values were read or changed. Re-run with --apply to execute.");
      return;
    }
    if (options.remote) console.log("Explicit --remote confirmed; migrating the configured remote bindings.");

    const rawHashes = new Map();
    for (const entry of subscriptions) {
      const old = metadataOf(entry);
      const body = await readKv(entry.name);
      const id = resourceId(entry.name);
      const contentHash = sha256(body);
      const cacheStatus = {
        sourceUrl: old.sourceUrl,
        size: old.size,
        cachedAt: old.cachedAt,
        contentType: old.contentType,
      };
      const manifest = { version: 1, contentHash, cacheStatus, expiresAt: null, blobEncoding: "gzip" };
      const currentKey = manifestKey("subscription", id);
      if (await r2Exists(currentKey)) {
        console.log(`kept existing R2 manifest for ${entry.name}`);
        continue;
      }
      await putR2(blobKey("subscription", contentHash), body, cacheStatus.contentType, "gzip");
      await putR2(currentKey, JSON.stringify(manifest), "application/json");
      console.log(`copied ${entry.name}`);
    }

    for (const entry of rawRulesets) {
      const old = metadataOf(entry);
      const body = await readKv(entry.name);
      const id = resourceId(entry.name);
      const contentHash = sha256(body);
      rawHashes.set(id, contentHash);
      const cacheStatus = {
        sourceUrl: old.sourceUrl,
        sourceFingerprint: old.sourceFingerprint ?? sha256(JSON.stringify({ url: old.sourceUrl, rules: "" })),
        size: old.size,
        cachedAt: old.cachedAt,
        contentType: old.contentType,
      };
      const manifest = {
        version: 1,
        contentHash,
        cacheStatus,
        expiresAt: rulesetExpiry(entry, cacheStatus),
        blobEncoding: "gzip",
      };
      const currentKey = manifestKey("ruleset-raw", id);
      if (await r2Exists(currentKey)) {
        console.log(`kept existing R2 manifest for ${entry.name}`);
        continue;
      }
      await putR2(blobKey("ruleset-raw", contentHash), body, cacheStatus.contentType, "gzip");
      await putR2(currentKey, JSON.stringify(manifest), "application/json");
      console.log(`copied ${entry.name}`);
    }

    for (const entry of parsedRulesets) {
      const old = metadataOf(entry);
      const body = await readKv(entry.name);
      new TextDecoder("utf-8", { fatal: true }).decode(body);
      const id = resourceId(entry.name);
      const contentHash = sha256(body);
      const cacheStatus = {
        cachedAt: old.cachedAt,
        sourceFingerprint: old.sourceFingerprint ?? "",
        counts: old.counts,
      };
      const manifest = {
        version: 1,
        contentHash,
        cacheStatus,
        expiresAt: rulesetExpiry(entry, cacheStatus),
        rawHash: rawHashes.get(id) ?? "",
        parserVersion: PARSER_VERSION,
        blobEncoding: "gzip",
      };
      const currentKey = manifestKey("ruleset-parsed", id);
      if (await r2Exists(currentKey)) {
        console.log(`kept existing R2 manifest for ${entry.name}`);
        continue;
      }
      await putR2(blobKey("ruleset-parsed", contentHash), body, "application/json", "gzip");
      await putR2(currentKey, JSON.stringify(manifest), "application/json");
      if (!manifest.rawHash) console.warn(`copied ${entry.name} without a raw generation; runtime will rebuild it`);
      else console.log(`copied ${entry.name}`);
    }

    for (const entry of staticFiles) {
      await deleteKv(entry.name);
      console.log(`deleted ${entry.name}`);
    }
    console.log("Migration completed. No namespace was cleared.");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
