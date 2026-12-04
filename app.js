const PLAN_IMAGE = "./rasters/hoddlesden-windfarm-3857.png";
const WORLD_FILE = "./rasters/hoddlesden-windfarm-3857.wld";
const BUFFER_DATA_URL = "./vectors/turbines-buffer.geojson?v=leaflet-sphere-360-1600";

const map = L.map("map", { zoomControl: false, preferCanvas: true });
map.createPane("rasterPane");
map.getPane("rasterPane").style.zIndex = "400";
map.createPane("bufferPane");
map.getPane("bufferPane").style.zIndex = "450";
map.createPane("measurementPane");
map.getPane("measurementPane").style.zIndex = "455";
map.createPane("pointPane");
map.getPane("pointPane").style.zIndex = "460";
map.createPane("gpsPane");
map.getPane("gpsPane").style.zIndex = "470";
L.control.zoom({ position: "bottomright" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
}).addTo(map);
map.setView([53.7, -2.4], 10);

const planToggle = document.getElementById("windfarm-toggle");
const pointToggle = document.getElementById("turbine-points-toggle");
const bufferToggle = document.getElementById("turbine-buffers-toggle");
const bufferDistance = document.getElementById("buffer-distance");
const bufferDistanceValue = document.getElementById("buffer-distance-value");
const bufferDistanceMiles = document.getElementById("buffer-distance-miles");
const distancePinToggle = document.getElementById("distance-pin-toggle");
const distanceInstruction = document.getElementById("distance-instruction");
const distanceList = document.getElementById("distance-list");
const gpsToggle = document.getElementById("gps-toggle");
const gpsStatus = document.getElementById("gps-status");
const fitButton = document.getElementById("fit-map");
const status = document.getElementById("map-status");
const connectionLabel = document.getElementById("connection-label");
const panel = document.getElementById("controls-panel");
const panelToggle = document.getElementById("panel-toggle");
const panelClose = document.getElementById("panel-close");
const backdrop = document.getElementById("panel-backdrop");
let planLayer;
let planBounds;
let pointLayer;
const pointTooltipLayers = new Map();
let bufferLayers = new Map();
let activeBufferLayer;
let turbineLocations = [];
let measuredDistances = new Map();
let measurementMarker;
let measurementLines = [];
let measurementPlacementArmed = false;
let gpsWatchId = null;
let gpsMarker;
let gpsHasCentered = false;
const useTapToMovePin = window.matchMedia("(pointer: coarse)").matches;
const distancePinSvg = '<svg viewBox="0 0 36 44" width="36" height="44" aria-hidden="true"><path d="M18 42S33 23.8 33 16A15 15 0 1 0 3 16c0 7.8 15 26 15 26Z" fill="#183c35" stroke="#fff" stroke-width="2"/><circle cx="18" cy="16" r="5" fill="#f0aa3c"/></svg>';

function createDistancePinIcon(armed) {
  return L.divIcon({
    className: armed ? "distance-pin distance-pin-armed" : "distance-pin",
    html: distancePinSvg,
    iconSize: [36, 44],
    iconAnchor: [18, 42]
  });
}

function setPanelOpen(open) {
  panel.classList.toggle("is-open", open);
  panelToggle.setAttribute("aria-expanded", String(open));
  backdrop.hidden = !open;
  if (open) panelClose.focus();
  else panelToggle.focus();
}

panelToggle.addEventListener("click", () => setPanelOpen(true));
panelClose.addEventListener("click", () => setPanelOpen(false));
backdrop.addEventListener("click", () => setPanelOpen(false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && panel.classList.contains("is-open")) setPanelOpen(false);
});

for (const section of document.querySelectorAll(".accordion-section")) {
  section.addEventListener("toggle", () => {
    if (!section.open) return;
    for (const other of document.querySelectorAll(".accordion-section")) {
      if (other !== section) other.open = false;
    }
  });
}

function updatePlanVisibility() {
  if (!planLayer) return;
  if (planToggle.checked && !map.hasLayer(planLayer)) planLayer.addTo(map);
  if (!planToggle.checked && map.hasLayer(planLayer)) map.removeLayer(planLayer);
}

function updatePointVisibility() {
  if (!pointLayer) return;
  if (pointToggle.checked && !map.hasLayer(pointLayer)) {
    updateTurbineMapLabels();
    pointLayer.addTo(map);
  }
  if (!pointToggle.checked && map.hasLayer(pointLayer)) map.removeLayer(pointLayer);
}

function updateBufferVisibility() {
  if (activeBufferLayer && map.hasLayer(activeBufferLayer)) map.removeLayer(activeBufferLayer);
  activeBufferLayer = bufferLayers.get(Number(bufferDistance.value));
  if (bufferToggle.checked && activeBufferLayer) activeBufferLayer.addTo(map);
}

function setMeasurementPlacementArmed(armed) {
  measurementPlacementArmed = armed;
  distanceInstruction.hidden = !armed;
  distanceInstruction.textContent = armed ? "Click anywhere on the map to move the pin." : "";
  if (measurementMarker && useTapToMovePin) {
    measurementMarker.setIcon(createDistancePinIcon(armed));
  }
}

function formatTurbineDistance(metres) {
  const miles = (Math.ceil((metres / 1609.344) * 100) / 100).toFixed(2);
  return `${Math.round(metres).toLocaleString()} metres · ${miles} miles`;
}

function updateTurbineMapLabels() {
  pointTooltipLayers.forEach((layer, name) => {
    const metres = measuredDistances.get(name);
    const label = distancePinToggle.checked && Number.isFinite(metres)
      ? `${name} · ${formatTurbineDistance(metres)}`
      : name;
    layer.setTooltipContent(label);
  });
}

function updateDistanceMeasurements() {
  if (!distancePinToggle.checked || !measurementMarker || !turbineLocations.length) return;

  const pinLocation = measurementMarker.getLatLng();
  const rows = [];
  const distances = new Map();

  turbineLocations.forEach((turbine, index) => {
    const metres = pinLocation.distanceTo(turbine.location);
    distances.set(turbine.name, metres);
    if (!measurementLines[index]) {
      measurementLines[index] = L.polyline([pinLocation, turbine.location], {
        pane: "measurementPane",
        color: "#315e49",
        weight: 2,
        opacity: 0.82,
        dashArray: "6 6",
        interactive: false
      }).addTo(map);
    } else {
      measurementLines[index].setLatLngs([pinLocation, turbine.location]);
    }

    const row = document.createElement("li");
    const name = document.createElement("span");
    const value = document.createElement("span");
    name.className = "distance-name";
    value.className = "distance-value";
    const turbineNumber = /^T(\d+)$/i.exec(turbine.name || "");
    name.textContent = turbineNumber ? `Turbine ${turbineNumber[1]}` : (turbine.name || `Turbine ${index + 1}`);
    value.textContent = formatTurbineDistance(metres);
    row.append(name, value);
    rows.push(row);
  });

  measuredDistances = distances;
  distanceList.replaceChildren(...rows);
  updateTurbineMapLabels();
}

function updateMeasurementVisibility() {
  if (distancePinToggle.checked) {
    if (!measurementMarker) {
      const initialLocation = planBounds ? planBounds.getCenter() : map.getCenter();
      measurementMarker = L.marker(initialLocation, {
        icon: createDistancePinIcon(false),
        title: "Distance measurement pin",
        draggable: !useTapToMovePin,
        autoPan: true
      });
      measurementMarker.on("drag", updateDistanceMeasurements);
      measurementMarker.on("click", () => {
        if (useTapToMovePin) setMeasurementPlacementArmed(true);
      });
    }
    measurementMarker.addTo(map);
    updateDistanceMeasurements();
    return;
  }

  setMeasurementPlacementArmed(false);
  if (measurementMarker && map.hasLayer(measurementMarker)) map.removeLayer(measurementMarker);
  measurementLines.forEach(line => map.removeLayer(line));
  measurementLines = [];
  measuredDistances.clear();
  updateTurbineMapLabels();
  distanceList.replaceChildren();
}

map.on("click", event => {
  if (!measurementPlacementArmed || !measurementMarker) return;
  measurementMarker.setLatLng(event.latlng);
  setMeasurementPlacementArmed(false);
  updateDistanceMeasurements();
});

function reprojectCoordinates(coordinates) {
  if (typeof coordinates[0] === "number") {
    const latLng = map.options.crs.unproject(L.point(coordinates[0], coordinates[1]));
    return [latLng.lng, latLng.lat, ...coordinates.slice(2)];
  }
  return coordinates.map(reprojectCoordinates);
}

function reprojectFeature(feature) {
  return {
    ...feature,
    geometry: {
      ...feature.geometry,
      coordinates: reprojectCoordinates(feature.geometry.coordinates)
    }
  };
}

async function loadVectorLayers() {
  const [pointsResponse, buffersResponse] = await Promise.all([
    fetch("./vectors/turbines.geojson"),
    fetch(BUFFER_DATA_URL)
  ]);
  if (!pointsResponse.ok) throw new Error(`Unable to load turbine points (${pointsResponse.status}).`);
  if (!buffersResponse.ok) throw new Error(`Unable to load turbine buffers (${buffersResponse.status}).`);

  const [pointsData, buffersData] = await Promise.all([
    pointsResponse.json(),
    buffersResponse.json()
  ]);
  if (!Array.isArray(pointsData.features) || !Array.isArray(buffersData.features)) {
    throw new Error("Turbine GeoJSON data is invalid.");
  }

  const reprojectedPointFeatures = pointsData.features.map(reprojectFeature);
  turbineLocations = reprojectedPointFeatures.map(feature => ({
    name: feature.properties && feature.properties.turbine,
    location: L.latLng(feature.geometry.coordinates[1], feature.geometry.coordinates[0])
  }));
  pointLayer = L.geoJSON({
    ...pointsData,
    features: reprojectedPointFeatures
  }, {
    pointToLayer: (feature, latLng) => L.circleMarker(latLng, {
      pane: "pointPane",
      radius: 7,
      color: "#183c35",
      weight: 2,
      fillColor: "#f0aa3c",
      fillOpacity: 1
    }),
    onEachFeature: (feature, layer) => {
      if (feature.properties && feature.properties.turbine) {
        const name = feature.properties.turbine;
        pointTooltipLayers.set(name, layer);
        layer.bindTooltip(name, {
          permanent: true,
          direction: name === "T3" ? "right" : "top",
          offset: name === "T3" ? [8, 0] : [0, -8],
          className: "turbine-label"
        });
      }
    }
  });

  bufferLayers = new Map();
  for (let distance = 100; distance <= 1600; distance += 100) {
    const feature = buffersData.features.find(item => Number(item.properties.distance_m) === distance);
    if (!feature) throw new Error(`The ${distance} m turbine buffer is missing.`);
    bufferLayers.set(distance, L.geoJSON(reprojectFeature(feature), {
      pane: "bufferPane",
      style: {
        color: "#a7611f",
        weight: 2,
        opacity: 0.95,
        fillColor: "#efa94a",
        fillOpacity: 0.2
      }
    }));
  }

  updatePointVisibility();
  updateBufferVisibility();
  updateDistanceMeasurements();
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Unable to load map image: ${url}`));
    image.src = url;
  });
}

async function loadPlan() {
  const [worldResponse, image] = await Promise.all([
    fetch(WORLD_FILE),
    loadImage(PLAN_IMAGE)
  ]);
  if (!worldResponse.ok) throw new Error(`Unable to load world file (${worldResponse.status}).`);

  const values = (await worldResponse.text()).trim().split(/\s+/).map(Number);
  if (values.length !== 6 || values.some(value => !Number.isFinite(value))) {
    throw new Error("The plan world file is invalid.");
  }

  const [pixelX, rotationY, rotationX, pixelY, topLeftX, topLeftY] = values;
  if (rotationX !== 0 || rotationY !== 0 || pixelX <= 0 || pixelY >= 0) {
    throw new Error("The plan world file uses an unsupported raster orientation.");
  }

  const west = topLeftX - pixelX / 2;
  const east = topLeftX + pixelX * (image.naturalWidth - 0.5);
  const north = topLeftY - pixelY / 2;
  const south = topLeftY + pixelY * (image.naturalHeight - 0.5);
  planBounds = L.latLngBounds(
    map.options.crs.unproject(L.point(west, south)),
    map.options.crs.unproject(L.point(east, north))
  );
  planLayer = L.imageOverlay(PLAN_IMAGE, planBounds, {
    pane: "rasterPane",
    opacity: 0.88,
    alt: "Hoddlesden windfarm plan"
  });
  updatePlanVisibility();
  map.fitBounds(planBounds, { padding: [24, 24] });
  status.textContent = "";
}

planToggle.addEventListener("change", updatePlanVisibility);
pointToggle.addEventListener("change", updatePointVisibility);
bufferToggle.addEventListener("change", updateBufferVisibility);
distancePinToggle.addEventListener("change", updateMeasurementVisibility);
function updateBufferDistanceLabels() {
  const metres = Number(bufferDistance.value);
  const miles = (Math.ceil((metres / 1609.344) * 100) / 100).toFixed(2);
  bufferDistanceValue.value = `${metres} metres`;
  bufferDistanceValue.textContent = `${metres} metres`;
  bufferDistanceMiles.value = `${miles} miles`;
  bufferDistanceMiles.textContent = `${miles} miles`;
}

bufferDistance.addEventListener("input", () => {
  updateBufferDistanceLabels();
  updateBufferVisibility();
});
updateBufferDistanceLabels();
fitButton.addEventListener("click", () => {
  if (planBounds) map.fitBounds(planBounds, { padding: [24, 24] });
});

function updateConnectionStatus() {
  const offline = !navigator.onLine;
  connectionLabel.textContent = offline ? "Offline · cached areas available" : "Map ready";
  document.querySelector(".panel-footer").classList.toggle("is-offline", offline);
}
function reportGpsError(error) {
  const messages = {
    1: "Location permission was denied. Allow location access in your browser and try again.",
    2: "Your position is unavailable right now. Try again when GPS reception improves.",
    3: "Getting your position timed out. Try again."
  };
  gpsStatus.textContent = messages[error.code] || "Unable to determine your position.";
  gpsStatus.hidden = false;
  if (error.code === 1 && gpsWatchId !== null) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }
}

function showGpsPosition(position) {
  const location = L.latLng(position.coords.latitude, position.coords.longitude);
  if (!gpsMarker) {
    gpsMarker = L.circleMarker(location, {
      pane: "gpsPane",
      radius: 9,
      color: "#fff",
      weight: 3,
      fillColor: "#2878db",
      fillOpacity: 1
    }).bindTooltip("My position", {
      permanent: true,
      direction: "top",
      className: "gps-label"
    }).addTo(map);
  } else {
    gpsMarker.setLatLng(location);
  }

  if (!gpsHasCentered) {
    map.setView(location, Math.max(map.getZoom(), 14));
    gpsHasCentered = true;
  }
  gpsStatus.textContent = "Your position is shown on the map.";
  gpsStatus.hidden = false;
}

function updateGpsVisibility() {
  if (!gpsToggle.checked) {
    if (gpsWatchId !== null) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
    if (gpsMarker && map.hasLayer(gpsMarker)) map.removeLayer(gpsMarker);
    gpsMarker = null;
    gpsHasCentered = false;
    gpsStatus.textContent = "";
    gpsStatus.hidden = true;
    return;
  }

  gpsStatus.textContent = "Requesting your position…";
  gpsStatus.hidden = false;
  if (!navigator.geolocation) {
    gpsStatus.textContent = "Location is not available in this browser.";
    return;
  }
  gpsWatchId = navigator.geolocation.watchPosition(showGpsPosition, reportGpsError, {
    enableHighAccuracy: true,
    maximumAge: 10000,
    timeout: 15000
  });
}

window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);
updateConnectionStatus();
gpsToggle.addEventListener("change", updateGpsVisibility);

loadPlan().catch(error => {
  console.error(error);
  status.textContent = "The windfarm plan could not be loaded. Check your connection and reload.";
});
loadVectorLayers().catch(error => {
  console.error(error);
  status.textContent = "The turbine layers could not be loaded. Check the GeoJSON files and reload.";
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(error => {
      console.error("Service worker registration failed:", error);
    });
  });
}
