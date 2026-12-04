importScripts("./release.js");

const APP_CACHE_NAME = `hoddlesden-app-${self.HODDLESDEN_VERSION}`;
const TILE_CACHE_NAME = "hoddlesden-map-tiles-v1";
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./about.html",
  "./styles.css?v=other-button-stack",
  "./vendor/html2canvas/html2canvas.min.js",
  "./app.js?v=about-content",
  "./release.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/LICENSE",
  "./rasters/hoddlesden-windfarm-3857.png",
  "./rasters/hoddlesden-windfarm-3857.wld",
  "./vectors/turbines.geojson",
  "./vectors/sssi-units.geojson",
  "./sssi-info.txt",
  "./vectors/turbines-buffer.geojson?v=leaflet-sphere-360-1600"
];

function hasLegacySharedCache(cacheNames) {
  return cacheNames.some(name => /^hoddlesden-map-v\d+$/.test(name));
}

async function migrateLegacyTileCaches() {
  const cacheNames = await caches.keys();
  const migratingLegacyApp = hasLegacySharedCache(cacheNames);
  const legacyMapCaches = cacheNames.filter(name =>
    name.startsWith("hoddlesden-map-") && name !== TILE_CACHE_NAME
  );
  const tileCache = await caches.open(TILE_CACHE_NAME);

  for (const cacheName of legacyMapCaches) {
    const legacyCache = await caches.open(cacheName);
    for (const request of await legacyCache.keys()) {
      if (new URL(request.url).hostname !== "tile.openstreetmap.org") continue;
      if (await tileCache.match(request)) continue;
      const response = await legacyCache.match(request);
      if (response) await tileCache.put(request, response);
    }
  }

  const oldAppCaches = cacheNames.filter(name =>
    name.startsWith("hoddlesden-app-") && name !== APP_CACHE_NAME
  );
  await Promise.all([...legacyMapCaches, ...oldAppCaches].map(name => caches.delete(name)));
  return migratingLegacyApp;
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.keys().then(cacheNames =>
      caches.open(APP_CACHE_NAME)
        .then(cache => cache.addAll(PRECACHE_URLS))
        .then(() => {
          if (hasLegacySharedCache(cacheNames)) return self.skipWaiting();
        })
    )
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    migrateLegacyTileCaches()
      .then(async migratingLegacyApp => {
        await self.clients.claim();
        if (!migratingLegacyApp) return;
        const clients = await self.clients.matchAll({ type: "window" });
        clients.forEach(client => {
          client.navigate(client.url).catch(error => {
            console.error("Unable to refresh a client after the legacy update:", error);
          });
        });
      })
  );
});

self.addEventListener("message", event => {
  if (!event.data || typeof event.data.type !== "string") return;
  if (event.data.type === "ACTIVATE_UPDATE") {
    event.waitUntil(self.skipWaiting());
  } else if (event.data.type === "GET_VERSION" && event.ports[0]) {
    event.ports[0].postMessage({ version: self.HODDLESDEN_VERSION });
  }
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  event.respondWith((async () => {
    const isMapTile = new URL(request.url).hostname === "tile.openstreetmap.org";
    const cache = await caches.open(isMapTile ? TILE_CACHE_NAME : APP_CACHE_NAME);
    const cached = await cache.match(request);
    if (cached && !(request.mode === "cors" && cached.type === "opaque")) return cached;

    try {
      const response = await fetch(request);
      if (response.ok || response.type === "opaque") {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      if (request.mode === "navigate") {
        const appCache = await caches.open(APP_CACHE_NAME);
        const fallback = await appCache.match("./index.html");
        if (fallback) return fallback;
      }
      throw error;
    }
  })());
});
