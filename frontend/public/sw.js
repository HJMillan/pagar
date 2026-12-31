const CACHE_NAME = "pagar-static-v4";
const PRECACHE_URLS = [
  "/",
  "/theme-init.js",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // Skip the HTTP cache: a new version must not store files from the previous one
      .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

/** A missing build file can come back as the HTML shell with status 200. */
function isUsableAsset(response) {
  const contentType = response.headers.get("content-type") || "";
  return response.ok && !contentType.includes("text/html");
}

/** Retries past the HTTP cache, which may hold a bad answer from an earlier deploy. */
async function fetchAsset(request) {
  const response = await fetch(request);
  if (isUsableAsset(response)) return response;
  return fetch(request, { cache: "reload" }).catch(() => response);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  // Never cache API responses or user-scoped financial data
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // Static assets: cache-first
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/theme-init.js" ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/favicon.svg" ||
    url.pathname === "/og-image.png" ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetchAsset(request).then((response) => {
          if (isUsableAsset(response) && response.type === "basic") {
            const copy = response.clone();
            event.waitUntil(
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(request, copy))
                .catch(() => {}),
            );
          }
          return response;
        });
      }),
    );
    return;
  }

  // HTML navigations: network-first with offline fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response.headers.get("content-type") || "";
          if (
            response.ok &&
            response.type === "basic" &&
            !response.redirected &&
            contentType.includes("text/html")
          ) {
            const copy = response.clone();
            event.waitUntil(
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put("/", copy))
                .catch(() => {}),
            );
          }
          return response;
        })
        .catch(async () => {
          const cachedShell = await caches.match("/");
          if (cachedShell) return cachedShell;
          return new Response(
            "<!doctype html><html lang='es-AR'><head><meta charset='utf-8'><title>pag.ar — Sin conexión</title></head><body><h1>Sin conexión</h1><p>Revisá tu conexión a internet para actualizar tus datos en pag.ar.</p></body></html>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          );
        }),
    );
  }
});
