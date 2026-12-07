/*
 * AETHER OS service worker.
 *
 * No build-time manifest: the shell is precached by URL, and hashed module
 * chunks are cached on first use (stale-while-revalidate). That keeps the
 * offline story honest without a plugin, and without pinning file names that
 * Vite renames on every build.
 */

/**
 * Bump this whenever a deploy can leave a cached `index.html` pointing at chunks
 * that no longer exist on the server: `activate` deletes every cache with another
 * name, so the next load starts from the network.
 */
const VERSION = "aether-v2";
const SHELL = ["", "index.html", "manifest.webmanifest", "favicon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
// A worker whose scope cannot be parsed is useless, but it must fail by
// doing nothing rather than by throwing on every event.
function resolveScope() {
  try {
    return new URL(self.registration ? self.registration.scope : self.location.href);
  } catch {
    return null;
  }
}

const SCOPE = resolveScope();
const SHELL_URLS = SCOPE ? SHELL.map((entry) => new URL(entry, SCOPE).toString()) : [];
const INDEX_URL = SCOPE ? new URL("index.html", SCOPE).toString() : "";

self.addEventListener("install", (event) => {
  if (!SCOPE) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      // One failing entry must not abort the whole install.
      await Promise.all(
        SHELL_URLS.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== VERSION).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

function isCacheableAsset(url, request) {
  if (!SCOPE || url.origin !== SCOPE.origin) return false;
  if (request.destination === "document") return false;
  return /\.(?:js|css|png|svg|webp|woff2?|json|webmanifest)$/.test(url.pathname);
}

async function networkFirst(request) {
  if (!INDEX_URL) return fetch(request);
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(INDEX_URL, response.clone()).catch(() => undefined);
    return response;
  } catch (error) {
    const cached = (await cache.match(request)) || (await cache.match(INDEX_URL));
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone()).catch(() => undefined);
      return response;
    })
    .catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !SCOPE) return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return; // A request URL that cannot be parsed is not ours to intercept.
  }
  if (url.origin !== SCOPE.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }
  if (isCacheableAsset(url, request)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data === "aether:skip-waiting") void self.skipWaiting();
});
