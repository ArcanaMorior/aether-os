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
    rollupOptions: {
      output: {
        /**
         * The entry keeps a stable name; every other chunk keeps its hash.
         *
         * This is a deploy-survival decision, learned the hard way. The host serves
         * `index.html` with `max-age=60, stale-while-revalidate=3600`, so a visitor
         * can load a page that references a bundle a newer deploy has replaced —
         * and gets a black screen. With a hashed entry, *every* deploy can break
         * *every* cached page. With a stable one, a cached page always finds an
         * entry that exists, and `scripts/deploy-pages.mjs` keeps the old chunks in
         * the branch so that entry still finds *its* chunks: a stale page boots an
         * older version instead of dying.
         *
         * The entry is fetched network-first by the service worker, so the cost is
         * one revalidated file, not a stale app.
         */
        entryFileNames: "assets/entry.js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
