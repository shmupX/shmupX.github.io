import { resolve } from "node:path";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// The Svelte 5 app never imports Electrobun (src/bridge does), so this config
// needs no devkit aliases and also builds where Hutch hasn't run yet.
export default defineConfig({
  root: resolve(__dirname, "src/mainview"),
  base: "./",
  plugins: [svelte()],
  build: {
    outDir: resolve(__dirname, "dist/mainview"),
    emptyOutDir: true,
    target: "es2022",
  },
  server: { fs: { allow: [resolve(__dirname, "..")] } },
});
