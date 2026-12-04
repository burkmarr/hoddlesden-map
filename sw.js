const CACHE_NAME = "hoddlesden-map-v1";
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./styles.css?v=t3-label-right",
  "./app.js?v=t3-label-right",
  "./manifest.webmanifest",
  "./icon.svg",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/LICENSE",
  "./rasters/hoddlesden-windfarm-3857.png",
  "./rasters/hoddlesden-windfarm-3857.wld",
  "./vectors/turbines.geojson",
  "./vectors/turbines-buffer.geojson?v=leaflet-sphere-360-1600"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith("hoddlesden-map-") && key !== CACHE_NAME)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;

      return fetch(request).then(response => {
        if (response.ok || response.type === "opaque") {
          return caches.open(CACHE_NAME)
            .then(cache => cache.put(request, response.clone()))
            .then(() => response);
        }
        return response;
      }).catch(error => {
        if (request.mode === "navigate") {
          return caches.match("./index.html").then(fallback => {
            if (fallback) return fallback;
            throw error;
          });
        }
        throw error;
      });
    })
  );
});
