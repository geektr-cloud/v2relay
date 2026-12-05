import { fileURLToPath, URL } from "node:url";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";

import { defineConfig, searchForWorkspaceRoot } from "vite";
import vue from "@vitejs/plugin-vue";
import vueDevTools from "vite-plugin-vue-devtools";
import tailwindcss from "@tailwindcss/vite";

import { cloudflare } from "@cloudflare/vite-plugin";

const acruxRoot = fileURLToPath(new URL("../arcux", import.meta.url));
const acruxSourceRoots = ["acrux", "acrux-auth", "acrux-server", "acrux-ui"].map((name) =>
  fileURLToPath(new URL(`../arcux/packages/${name}/src`, import.meta.url)),
);

function compilerSourceFiles(path: string): string[] {
  const absolute = resolve(path);
  if (statSync(absolute).isFile()) return [absolute];
  return readdirSync(absolute, { recursive: true })
    .map((entry) => resolve(absolute, entry.toString()))
    .filter(
      (entry) =>
        entry.endsWith(".ts") &&
        !entry.endsWith(".test.ts") &&
        !entry.endsWith("memory-snapshot.ts") &&
        statSync(entry).isFile(),
    );
}

const compilerHash = createHash("sha256");
const compilerInputs = [
  "server/core/app-configs/publishing",
  "server/core/nodes/node-filter.ts",
  "server/core/routes/config.ts",
  "server/core/rulesets/ruleset-manager.ts",
  "server/pkgs/rules",
  "package.json",
  "pnpm-lock.yaml",
]
  .flatMap(compilerSourceFiles)
  .sort();
for (const path of compilerInputs) {
  compilerHash.update(relative(process.cwd(), path)).update(readFileSync(path));
}
const compilerVersion = `clash-${compilerHash.digest("hex")}`;

// https://vite.dev/config/
export default defineConfig({
  define: {
    __V2RELAY_COMPILER_VERSION__: JSON.stringify(compilerVersion),
  },
  plugins: [
    {
      name: "watch-acrux-sources",
      configureServer(server) {
        server.watcher.add(acruxSourceRoots);
      },
    },
    vue(),
    vueDevTools(),
    cloudflare(),
    tailwindcss(),
  ],
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd()), acruxRoot],
    },
  },
  build: {
    manifest: true,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@server": fileURLToPath(new URL("./server", import.meta.url)),
    },
    dedupe: ["hono", "vue", "vue-router", "vue-final-modal", "@vueuse/core", "reka-ui"],
  },
});
