const CACHE_NAME = "openbid-shell-v1";
const SHELL_ASSETS = [
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

// Sensitive origins/paths that MUST NEVER be cached by the Service Worker
function isSensitiveOrDynamic(url) {
  const href = url.href.toLowerCase();
  if (url.origin !== self.location.origin) {
    return true; // Never cache Supabase API, auth, or signed storage URLs
  }
  return (
    href.includes("/auth") ||
    href.includes("/functions/") ||
    href.includes("identity-documents") ||
    href.includes("token_hash=") ||
    href.includes("/api/")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (isSensitiveOrDynamic(url)) {
    return;
  }

  // Navigation requests: network-first with /offline.html fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/offline.html")),
    );
    return;
  }

  // Static public assets only (icons, demo svg, manifest, compiled css/js assets)
  const isCacheableStatic =
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/demo-properties/") ||
    url.pathname.startsWith("/assets/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico";

  if (!isCacheableStatic) return;

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkRes;
        }),
    ),
  );
});
