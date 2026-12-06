const CACHE_VERSION = "vocab-trail-pwa-v11";
const scopeUrl = new URL(self.registration.scope);
const appUrl = (path) => new URL(path, scopeUrl).href;

const APP_SHELL = [
  "",
  "index.html",
  "styles.css",
  "app.js",
  "cloud-config.js",
  "version.json",
  "manifest.webmanifest",
  "favicon.svg",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "art/journey-landscape.svg",
  "art/daily/golden-dawn.webp",
  "art/daily/alpine-mist.webp",
  "art/daily/rose-summit.webp",
  "art/daily/blue-ice.webp",
  "art/daily/green-botany.webp",
  "art/daily/quiet-glacier.webp",
  "art/daily/snow-branch.webp",
  "assets/themes/watercolor-morning/desktop.webp",
  "assets/themes/watercolor-morning/mobile.webp",
  "assets/themes/alpine-journal/desktop.webp",
  "assets/themes/alpine-journal/mobile.webp",
  "assets/themes/rose-editorial/desktop.webp",
  "assets/themes/rose-editorial/mobile.webp",
  "assets/themes/glacier-line/desktop.webp",
  "assets/themes/glacier-line/mobile.webp",
  "assets/themes/botanical-notes/desktop.webp",
  "assets/themes/botanical-notes/mobile.webp",
  "assets/themes/quiet-study/desktop.webp",
  "assets/themes/quiet-study/mobile.webp",
  "assets/themes/snow-poetry/desktop.webp",
  "assets/themes/snow-poetry/mobile.webp",
  "assets/themes/sea-glass/desktop.svg",
  "assets/themes/sea-glass/mobile.svg",
  "assets/themes/sunset-canvas/desktop.svg",
  "assets/themes/sunset-canvas/mobile.svg",
  "assets/themes/forest-paper/desktop.svg",
  "assets/themes/forest-paper/mobile.svg",
  "assets/themes/line-mountain/desktop.svg",
  "assets/themes/line-mountain/mobile.svg",
  "assets/themes/rain-garden/desktop.svg",
  "assets/themes/rain-garden/mobile.svg",
  "assets/themes/night-stars/desktop.svg",
  "assets/themes/night-stars/mobile.svg",
  "assets/themes/retro-travel/desktop.svg",
  "assets/themes/retro-travel/mobile.svg",
  "js/cloud.js",
  "js/core.js",
  "js/db.js",
  "js/speech.js",
  "js/shared-wordbook-loader.js",
  "js/shared-wordbooks.js",
  "js/themes.js",
  "js/shared-word-details-academic.js",
  "js/shared-word-details-cet.js",
  "js/shared-word-details-trending.js",
].map(appUrl);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => undefined)
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (event.data?.type === "CLEAR_APP_CACHE") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .then(() => event.ports[0]?.postMessage({ cleared: true }))
        .catch(() => event.ports[0]?.postMessage({ cleared: false }))
    );
  }
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE_VERSION);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || (fallbackUrl && (await cache.match(fallbackUrl)));
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, appUrl("index.html")));
    return;
  }

  if (url.pathname.endsWith("/version.json")) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.pathname.includes("/data/wordbooks/shards/")) {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
