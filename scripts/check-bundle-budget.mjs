import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const KIB = 1024;
const clientRoot = new URL("../dist/client/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL(".vite/manifest.json", clientRoot), "utf8"));
const verbose = process.argv.includes("--verbose");

const requireChunk = (key) => {
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Missing ${key} in the Vite client manifest`);
  return chunk;
};

const collectStaticFiles = (keys) => {
  const files = new Set();
  const visited = new Set();
  const visit = (key) => {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = requireChunk(key);
    if (chunk.file.endsWith(".js")) files.add(chunk.file);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  for (const key of keys) visit(key);
  return [...files].sort();
};

const measure = (files) => {
  const chunks = files.map((file) => {
    const source = readFileSync(new URL(file, clientRoot));
    return { file, raw: source.length, gzip: gzipSync(source).length };
  });
  return {
    chunks,
    raw: chunks.reduce((total, chunk) => total + chunk.raw, 0),
    gzip: chunks.reduce((total, chunk) => total + chunk.gzip, 0),
  };
};

const kib = (bytes) => (bytes / KIB).toFixed(2);
let failed = false;
const check = (label, files, budgetKib) => {
  const result = measure(files);
  const overBudget = result.gzip > budgetKib * KIB;
  failed ||= overBudget;
  const status = overBudget ? "FAIL" : "PASS";
  console.log(
    `${status} ${label}: ${kib(result.gzip)} / ${budgetKib} KiB gzip (${kib(result.raw)} KiB raw, ${files.length} JS chunks)`,
  );
  if (verbose || overBudget) {
    for (const chunk of result.chunks) {
      console.log(`  ${kib(chunk.gzip).padStart(7)} KiB gzip  ${chunk.file}`);
    }
  }
};

const entry = requireChunk("index.html");
check("Entry JS", [entry.file], 160);
check("Home cold-start JS", collectStaticFiles(["index.html", "src/views/provider/ProviderPage.vue"]), 200);

const appConfigEditor = requireChunk("src/views/app-config/AppConfigEditor.vue");
requireChunk("src/views/app-config/MonacoYamlEditor.vue");
check("AppConfig editor shell JS", [appConfigEditor.file], 40);

if (failed) process.exitCode = 1;
