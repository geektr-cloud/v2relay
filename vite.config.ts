import { fileURLToPath, URL } from "node:url";

import { defineConfig, searchForWorkspaceRoot } from "vite";
import vue from "@vitejs/plugin-vue";
import vueDevTools from "vite-plugin-vue-devtools";
import tailwindcss from "@tailwindcss/vite";

import { cloudflare } from "@cloudflare/vite-plugin";

const acruxRoot = fileURLToPath(new URL("../arcux", import.meta.url));
const acruxSourceRoots = ["acrux", "acrux-auth", "acrux-server", "acrux-ui"].map((name) =>
  fileURLToPath(new URL(`../arcux/packages/${name}/src`, import.meta.url)),
);

// https://vite.dev/config/
export default defineConfig({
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
