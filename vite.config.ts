import { defineConfig } from "vite";

// Served from https://<user>.github.io/gim-interactive/
export default defineConfig({
  base: "/gim-interactive/",
  build: {
    outDir: "dist",
    assetsDir: "assets",
    rolldownOptions: { input: ["index.html", "stages.html"] },
  },
});
