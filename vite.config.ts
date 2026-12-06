import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages serves project sites from /<repo>/; set AETHER_BASE there.
  base: process.env.AETHER_BASE || "/",
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
  build: {
    // Broad compatibility without polyfills; AETHER only needs ES2019 APIs.
    target: ["es2019", "safari13"],
    cssTarget: ["chrome80", "safari14"],
    sourcemap: false,
  },
});
