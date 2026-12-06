const PLAN_IMAGE = "./rasters/hoddlesden-windfarm-3857.png";
const WORLD_FILE = "./rasters/hoddlesden-windfarm-3857.wld";
const BUFFER_DATA_URL = "./vectors/turbines-buffer.geojson?v=leaflet-sphere-360-1600";
const SSSI_DATA_URL = "./vectors/sssi-units.geojson";

const map = L.map("map", { zoomControl: false, preferCanvas: true });
map.createPane("rasterPane");
map.getPane("rasterPane").style.zIndex = "400";
map.createPane("sssiPane");
map.getPane("sssiPane").style.zIndex = "430";
map.createPane("bufferPane");
map.getPane("bufferPane").style.zIndex = "450";
map.createPane("measurementPane");
map.getPane("measurementPane").style.zIndex = "455";
map.createPane("pointPane");
map.getPane("pointPane").style.zIndex = "460";
map.createPane("gpsPane");
map.getPane("gpsPane").style.zIndex = "470";
map.createPane("distancePane");
map.getPane("distancePane").style.zIndex = "1000";
L.control.zoom({ position: "bottomright" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
}).addTo(map);
map.setView([53.7, -2.4], 10);

const planToggle = document.getElementById("windfarm-toggle");
const pointToggle = document.getElementById("turbine-points-toggle");
const sssiToggle = document.getElementById("sssi-units-toggle");
const bufferToggle = document.getElementById("turbine-buffers-toggle");
const bufferLabelToggle = document.getElementById("turbine-buffers-label-toggle");
const bufferDistance = document.getElementById("buffer-distance");
const bufferDistanceValue = document.getElementById("buffer-distance-value");
const bufferDistanceMiles = document.getElementById("buffer-distance-miles");
const distancePinToggle = document.getElementById("distance-pin-toggle");
const distanceInstruction = document.getElementById("distance-instruction");
const distanceList = document.getElementById("distance-list");
const gpsToggle = document.getElementById("gps-toggle");
const gpsStatus = document.getElementById("gps-status");
const fitButton = document.getElementById("fit-map");
const downloadMapButton = document.getElementById("download-map");
const downloadDialog = document.getElementById("download-dialog");
const downloadStatus = document.getElementById("download-status");
const downloadDialogClose = document.getElementById("download-dialog-close");
const status = document.getElementById("map-status");
const connectionLabel = document.getElementById("connection-label");
const aboutContent = document.getElementById("about-content");
const sssiInfoDetails = document.getElementById("sssi-info-details");
const sssiInfoContent = document.getElementById("sssi-info-content");
const appVersionLabel = document.getElementById("app-version");
const updateBanner = document.getElementById("update-banner");
const updateMessage = document.getElementById("update-message");
const updateNowButton = document.getElementById("update-now");
const updateLaterButton = document.getElementById("update-later");
appVersionLabel.textContent = window.HODDLESDEN_VERSION;
const SETTINGS_KEY = "hoddlesden-map-settings";
function readSavedSettings() {
  try {
    const serialized = window.localStorage.getItem(SETTINGS_KEY);
    if (!serialized) return {};
    const settings = JSON.parse(serialized);
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      throw new Error("Saved map settings must be an object.");
    }
    return settings;
  } catch (error) {
    console.error("Unable to read saved map settings:", error);
    return {};
  }
}
const savedSettings = readSavedSettings();
const accordionSections = Array.from(document.querySelectorAll(".accordion-section"));
function restoreCheckbox(input, key) {
  if (typeof savedSettings[key] === "boolean") input.checked = savedSettings[key];
}
restoreCheckbox(planToggle, "windfarm");
restoreCheckbox(pointToggle, "turbinePoints");
restoreCheckbox(sssiToggle, "sssiUnits");
restoreCheckbox(bufferToggle, "turbineBuffers");
restoreCheckbox(bufferLabelToggle, "turbineBuffersLabel");
restoreCheckbox(distancePinToggle, "distancePin");
restoreCheckbox(gpsToggle, "gps");

const savedBufferDistance = savedSettings.bufferDistance;
const minimumBufferDistance = Number(bufferDistance.min);
const maximumBufferDistance = Number(bufferDistance.max);
const bufferDistanceStep = Number(bufferDistance.step);
if (Number.isInteger(savedBufferDistance)
  && savedBufferDistance >= minimumBufferDistance
  && savedBufferDistance <= maximumBufferDistance
  && (savedBufferDistance - minimumBufferDistance) % bufferDistanceStep === 0) {
  bufferDistance.value = String(savedBufferDistance);
}

const savedAccordionKey = savedSettings.openAccordion === "map-view" ? "other" : savedSettings.openAccordion;
if (savedAccordionKey === null || typeof savedAccordionKey === "string") {
  const savedSection = accordionSections.find(section => section.dataset.accordionKey === savedAccordionKey);
  if (savedAccordionKey === null || savedSection) {
    accordionSections.forEach(section => {
      section.open = section === savedSection;
    });
  }
}

function saveSettings() {
  const openSection = accordionSections.find(section => section.open);
  const pinLocation = measurementMarker && measurementMarker.getLatLng();
  const settings = {
    windfarm: planToggle.checked,
    turbinePoints: pointToggle.checked,
    sssiUnits: sssiToggle.checked,
    turbineBuffers: bufferToggle.checked,
    turbineBuffersLabel: bufferLabelToggle.checked,
    bufferDistance: Number(bufferDistance.value),
    distancePin: distancePinToggle.checked,
    gps: gpsToggle.checked,
    measurementPosition: pinLocation ? { lat: pinLocation.lat, lng: pinLocation.lng } : null,
    openAccordion: openSection ? openSection.dataset.accordionKey : null
  };
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.error("Unable to save map settings:", error);
  }
}
const panel = document.getElementById("controls-panel");
const panelToggle = document.getElementById("panel-toggle");
const panelClose = document.getElementById("panel-close");
const backdrop = document.getElementById("panel-backdrop");
let planLayer;
let planBounds;
let pointLayer;
let sssiLayer;
const pointTooltipLayers = new Map();
let bufferLayers = new Map();
const bufferLabelCandidates = new Map();
const bufferLabelGeometries = new Map();
let activeBufferLayer;
let bufferDistanceMapLabel;
let turbineLocations = [];
let measuredDistances = new Map();
let measurementMarker;
let measurementLines = [];
let measurementPlacementArmed = false;
let gpsWatchId = null;
let gpsMarker;
let gpsHasCentered = false;
const useTapToMovePin = window.matchMedia("(pointer: coarse)").matches;
const distancePinSvg = '<svg viewBox="0 0 36 44" width="36" height="44" aria-hidden="true"><path d="M18 42S33 23.8 33 16A15 15 0 1 0 3 16c0 7.8 15 26 15 26Z" fill="#d000a8" stroke="#fff" stroke-width="2"/><circle cx="18" cy="16" r="5" fill="#000"/></svg>';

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

for (const section of accordionSections) {
  section.addEventListener("toggle", () => {
    if (section.open) {
      for (const other of accordionSections) {
        if (other !== section) other.open = false;
      }
      saveSettings();
    } else if (!accordionSections.some(other => other.open)) {
      saveSettings();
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
  updateBufferDistanceMapLabel();
}

function updateSssiVisibility() {
  if (!sssiLayer) return;
  if (sssiToggle.checked && !map.hasLayer(sssiLayer)) sssiLayer.addTo(map);
  if (!sssiToggle.checked && map.hasLayer(sssiLayer)) map.removeLayer(sssiLayer);
  updateBufferDistanceMapLabel();
}

function updateBufferVisibility() {
  if (activeBufferLayer && map.hasLayer(activeBufferLayer)) map.removeLayer(activeBufferLayer);
  activeBufferLayer = bufferLayers.get(Number(bufferDistance.value));
  if (bufferToggle.checked && activeBufferLayer) activeBufferLayer.addTo(map);
  updateBufferDistanceMapLabel();
}

function updateBufferDistanceMapLabel() {
  if (!bufferToggle.checked || !bufferLabelToggle.checked || !activeBufferLayer) {
    if (bufferDistanceMapLabel && map.hasLayer(bufferDistanceMapLabel)) map.removeLayer(bufferDistanceMapLabel);
    return;
  }

  const metres = Number(bufferDistance.value);
  const candidates = bufferLabelCandidates.get(metres) || [];
  const geometry = bufferLabelGeometries.get(metres);
  if (!candidates.length || !geometry) {
    if (bufferDistanceMapLabel && map.hasLayer(bufferDistanceMapLabel)) map.removeLayer(bufferDistanceMapLabel);
    return;
  }

  if (!bufferDistanceMapLabel) {
    bufferDistanceMapLabel = L.tooltip({
      permanent: true,
      direction: "center",
      className: "buffer-distance-label"
    }).setLatLng(candidates[0]);
  } else {
    bufferDistanceMapLabel.setLatLng(candidates[0]);
  }

  const miles = (Math.ceil((metres / 1609.344) * 100) / 100).toFixed(2);
  bufferDistanceMapLabel.setContent(`${metres} metres · ${miles} miles`);
  if (!map.hasLayer(bufferDistanceMapLabel)) bufferDistanceMapLabel.addTo(map);

  const mapRect = map.getContainer().getBoundingClientRect();
  const otherLabels = Array.from(map.getContainer().querySelectorAll(".leaflet-tooltip:not(.buffer-distance-label)"));
  const polygons = getProjectedBufferPolygons(geometry);
  let bestCandidate;
  let lowestScore = Infinity;

  function scoreCandidate(candidate) {
    if (!map.getBounds().contains(candidate)) return null;
    bufferDistanceMapLabel.setLatLng(candidate);
    const element = bufferDistanceMapLabel.getElement();
    if (!element) return null;

    const rect = element.getBoundingClientRect();
    const localRect = {
      left: rect.left - mapRect.left - 2,
      right: rect.right - mapRect.left + 2,
      top: rect.top - mapRect.top - 2,
      bottom: rect.bottom - mapRect.top + 2
    };
    if (bufferIntersectsRect(localRect, polygons)) return null;

    const overflow = Math.max(0, mapRect.left - rect.left)
      + Math.max(0, rect.right - mapRect.right)
      + Math.max(0, mapRect.top - rect.top)
      + Math.max(0, rect.bottom - mapRect.bottom);
    let overlap = 0;
    for (const otherLabel of otherLabels) {
      if (!otherLabel.getClientRects().length) continue;
      const otherRect = otherLabel.getBoundingClientRect();
      const width = Math.max(0, Math.min(rect.right, otherRect.right) - Math.max(rect.left, otherRect.left));
      const height = Math.max(0, Math.min(rect.bottom, otherRect.bottom) - Math.max(rect.top, otherRect.top));
      overlap += width * height;
    }

    return overflow * 1000000 + overlap;
  }

  for (const candidate of candidates) {
    const score = scoreCandidate(candidate);
    if (score === null) continue;
    if (score < lowestScore) {
      lowestScore = score;
      bestCandidate = candidate;
    }
    if (score === 0) break;
  }

  if (lowestScore > 0) {
    const directions = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    search: for (const base of candidates) {
      const point = map.latLngToContainerPoint(base);
      for (const radius of [48, 96, 144]) {
        for (const [x, y] of directions) {
          const candidate = map.containerPointToLatLng(L.point(point.x + x * radius, point.y + y * radius));
          const score = scoreCandidate(candidate);
          if (score === null) continue;
          if (score < lowestScore) {
            lowestScore = score;
            bestCandidate = candidate;
          }
          if (score === 0) break search;
        }
      }
    }
  }

  if (bestCandidate) bufferDistanceMapLabel.setLatLng(bestCandidate);
  else if (map.hasLayer(bufferDistanceMapLabel)) map.removeLayer(bufferDistanceMapLabel);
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
  updateBufferDistanceMapLabel();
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
        color: "#d000a8",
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
      const savedPosition = savedSettings.measurementPosition;
      const pinLocation = savedPosition
        && Number.isFinite(savedPosition.lat)
        && Number.isFinite(savedPosition.lng)
        && Math.abs(savedPosition.lat) <= 90
        && Math.abs(savedPosition.lng) <= 180
        ? L.latLng(savedPosition.lat, savedPosition.lng)
        : initialLocation;
      measurementMarker = L.marker(pinLocation, {
        icon: createDistancePinIcon(false),
        pane: "distancePane",
        title: "Distance measurement pin",
        draggable: !useTapToMovePin,
        autoPan: true
      });
      measurementMarker.on("drag", updateDistanceMeasurements);
      measurementMarker.on("dragend", saveSettings);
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
  saveSettings();
  updateDistanceMeasurements();
});
map.on("moveend zoomend resize", updateBufferDistanceMapLabel);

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

function getBufferLabelCandidates(feature) {
  const polygons = feature.geometry.type === "Polygon"
    ? [feature.geometry.coordinates]
    : feature.geometry.type === "MultiPolygon"
      ? feature.geometry.coordinates
      : [];
  const candidates = [];

  for (const polygon of polygons) {
    const ring = polygon[0];
    const vertices = ring.slice(0, -1);
    if (!vertices.length) continue;

    const center = vertices.reduce((sum, coordinate) => [
      sum[0] + coordinate[0] / vertices.length,
      sum[1] + coordinate[1] / vertices.length
    ], [0, 0]);
    const sampleCount = Math.min(32, vertices.length);

    for (let sample = 0; sample < sampleCount; sample += 1) {
      const [lng, lat] = vertices[Math.floor(sample * vertices.length / sampleCount)];
      for (const factor of [0.7, 0.9, 1.1, 1.3, 1.5]) {
        candidates.push(L.latLng(
          center[1] + (lat - center[1]) * factor,
          center[0] + (lng - center[0]) * factor
        ));
      }
    }
  }

  return candidates;
}

function getProjectedBufferPolygons(geometry) {
  const polygons = geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.type === "MultiPolygon"
      ? geometry.coordinates
      : [];

  return polygons.map(polygon => {
    const rings = polygon.map(ring => ring.map(([lng, lat]) => map.latLngToContainerPoint([lat, lng])));
    const outerRing = rings[0];
    return {
      rings,
      bounds: {
        left: Math.min(...outerRing.map(point => point.x)),
        right: Math.max(...outerRing.map(point => point.x)),
        top: Math.min(...outerRing.map(point => point.y)),
        bottom: Math.max(...outerRing.map(point => point.y))
      }
    };
  });
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const current = ring[i];
    const previous = ring[j];
    const crosses = (current.y > point.y) !== (previous.y > point.y)
      && point.x < (previous.x - current.x) * (point.y - current.y) / (previous.y - current.y) + current.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function segmentIntersectsRect(start, end, rect) {
  let min = 0;
  let max = 1;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const p = [-dx, dx, -dy, dy];
  const q = [start.x - rect.left, rect.right - start.x, start.y - rect.top, rect.bottom - start.y];

  for (let i = 0; i < p.length; i += 1) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
      continue;
    }

    const ratio = q[i] / p[i];
    if (p[i] < 0) {
      if (ratio > max) return false;
      min = Math.max(min, ratio);
    } else {
      if (ratio < min) return false;
      max = Math.min(max, ratio);
    }
  }

  return true;
}

function bufferIntersectsRect(rect, polygons) {
  for (const polygon of polygons) {
    const bounds = polygon.bounds;
    if (rect.right < bounds.left || rect.left > bounds.right || rect.bottom < bounds.top || rect.top > bounds.bottom) continue;

    for (const ring of polygon.rings) {
      for (let i = 0; i < ring.length; i += 1) {
        const point = ring[i];
        if (point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom) return true;
        if (i > 0 && segmentIntersectsRect(ring[i - 1], point, rect)) return true;
      }
    }

    const corners = [
      { x: rect.left, y: rect.top },
      { x: rect.right, y: rect.top },
      { x: rect.right, y: rect.bottom },
      { x: rect.left, y: rect.bottom }
    ];
    if (corners.some(corner => pointInRing(corner, polygon.rings[0])
      && !polygon.rings.slice(1).some(ring => pointInRing(corner, ring)))) return true;
  }
  return false;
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
      color: "#000000",
      weight: 2,
      fillColor: "#e5484d",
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
    const reprojectedFeature = reprojectFeature(feature);
    bufferLabelCandidates.set(distance, getBufferLabelCandidates(reprojectedFeature));
    bufferLabelGeometries.set(distance, reprojectedFeature.geometry);
    bufferLayers.set(distance, L.geoJSON(reprojectedFeature, {
      pane: "bufferPane",
      style: {
        color: "#b42323",
        weight: 2,
        opacity: 0.95,
        fillColor: "#e5484d",
        fillOpacity: 0.2
      }
    }));
  }

  updatePointVisibility();
  updateBufferVisibility();
  updateDistanceMeasurements();
}

async function loadSssiLayer() {
  const response = await fetch(SSSI_DATA_URL);
  if (!response.ok) throw new Error(`Unable to load SSSI units (${response.status}).`);
  const data = await response.json();
  if (!Array.isArray(data.features)) throw new Error("SSSI units GeoJSON data is invalid.");

  sssiLayer = L.geoJSON({
    ...data,
    features: data.features.map(reprojectFeature)
  }, {
    pane: "sssiPane",
    style: {
      color: "#1d4ed8",
      weight: 2,
      opacity: 0.9,
      fillColor: "#3b82f6",
      fillOpacity: 0.25
    },
    onEachFeature: (feature, layer) => {
      const label = feature.properties && feature.properties.label;
      if (typeof label === "string" && label.trim()) {
        layer.bindTooltip(label, {
          permanent: true,
          direction: "center",
          className: "sssi-label"
        });
      }
    }
  });
  updateSssiVisibility();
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
  if (distancePinToggle.checked) updateMeasurementVisibility();
  status.textContent = "";
}

planToggle.addEventListener("change", () => {
  updatePlanVisibility();
  saveSettings();
});
pointToggle.addEventListener("change", () => {
  updatePointVisibility();
  saveSettings();
});
sssiToggle.addEventListener("change", () => {
  updateSssiVisibility();
  saveSettings();
});
bufferToggle.addEventListener("change", () => {
  updateBufferVisibility();
  saveSettings();
});
bufferLabelToggle.addEventListener("change", () => {
  updateBufferDistanceMapLabel();
  saveSettings();
});
distancePinToggle.addEventListener("change", () => {
  updateMeasurementVisibility();
  saveSettings();
});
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
  saveSettings();
});
updateBufferDistanceLabels();
fitButton.addEventListener("click", () => {
  if (planBounds) map.fitBounds(planBounds, { padding: [24, 24] });
});

async function loadAboutContent() {
  const response = await fetch("./about.html");
  if (!response.ok) throw new Error(`Unable to load About content (${response.status}).`);
  const markup = await response.text();
  const parsedContent = new DOMParser().parseFromString(markup, "text/html");
  aboutContent.replaceChildren(...parsedContent.body.childNodes);
}

let sssiInfoLoaded = false;
let sssiInfoLoading = false;
sssiInfoDetails.addEventListener("toggle", async () => {
  if (!sssiInfoDetails.open || sssiInfoLoaded || sssiInfoLoading) return;
  sssiInfoLoading = true;
  sssiInfoContent.textContent = "Loading information…";
  try {
    const response = await fetch("./sssi-info.txt");
    if (!response.ok) throw new Error(`Unable to load SSSI information (${response.status}).`);
    sssiInfoContent.textContent = await response.text();
    sssiInfoLoaded = true;
  } catch (error) {
    console.error("Unable to load SSSI information:", error);
    sssiInfoContent.textContent = "SSSI information could not be loaded. Close and reopen this section to try again.";
  } finally {
    sssiInfoLoading = false;
  }
});

function checkTileCors(tileUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = resolve;
    image.onerror = () => reject(new Error(`Map tile CORS check failed: ${tileUrl}`));
    image.src = tileUrl;
  });
}

async function downloadMapImage() {
  downloadMapButton.disabled = true;
  downloadDialog.showModal();
  downloadStatus.textContent = "Preparing map image…";

  try {
    const mapTiles = Array.from(map.getContainer().querySelectorAll(".leaflet-tile-pane img.leaflet-tile-loaded"));
    await Promise.all(mapTiles.map(tile => checkTileCors(tile.src)));
    const canvas = await html2canvas(map.getContainer(), {
      backgroundColor: "#e8eee8",
      scale: window.devicePixelRatio || 1,
      useCORS: true
    });
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(image => {
        if (image) resolve(image);
        else reject(new Error("The browser could not create a PNG image."));
      }, "image/png");
    });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = "hoddlesden-map.png";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    downloadStatus.textContent = "Map image downloaded.";
  } catch (error) {
    console.error("Map image download failed:", error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    downloadStatus.textContent = errorMessage.startsWith("Map tile CORS check failed:")
      ? "A map tile blocked CORS, so the map image could not be exported."
      : "The map image could not be created. See the browser console for details.";
  } finally {
    downloadMapButton.disabled = false;
  }
}

downloadMapButton.addEventListener("click", downloadMapImage);
downloadDialogClose.addEventListener("click", () => downloadDialog.close());
downloadDialog.addEventListener("click", event => {
  if (event.target === downloadDialog) downloadDialog.close();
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
    gpsMarker = L.marker(location, {
      pane: "gpsPane",
      icon: L.divIcon({
        className: "gps-position-icon",
        html: '<span class="gps-position-pulse"></span><span class="gps-position-dot"></span>',
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      })
    }).addTo(map);
  } else {
    gpsMarker.setLatLng(location);
  }

  if (!gpsHasCentered) {
    map.setView(location, Math.max(map.getZoom(), 14));
    gpsHasCentered = true;
  }
  gpsStatus.textContent = "";
  gpsStatus.hidden = true;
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
gpsToggle.addEventListener("change", () => {
  updateGpsVisibility();
  saveSettings();
});
if (gpsToggle.checked) updateGpsVisibility();

loadPlan().catch(error => {
  console.error(error);
  status.textContent = "The windfarm plan could not be loaded. Check your connection and reload.";
});
loadAboutContent().catch(error => {
  console.error("Unable to load About content:", error);
  aboutContent.textContent = "About information could not be loaded.";
}).finally(() => {
  aboutContent.setAttribute("aria-busy", "false");
});
loadVectorLayers().catch(error => {
  console.error(error);
  status.textContent = "The turbine layers could not be loaded. Check the GeoJSON files and reload.";
});
loadSssiLayer().catch(error => {
  console.error(error);
  status.textContent = "The SSSI units layer could not be loaded. Check the GeoJSON file and reload.";
});

let waitingUpdateWorker;
let dismissedUpdateWorker;
updateLaterButton.addEventListener("click", () => {
  dismissedUpdateWorker = waitingUpdateWorker;
  updateBanner.hidden = true;
});
updateNowButton.addEventListener("click", () => {
  if (!waitingUpdateWorker || waitingUpdateWorker.state === "redundant") {
    updateBanner.hidden = true;
    return;
  }
  updateNowButton.disabled = true;
  updateNowButton.textContent = "Updating…";
  try {
    waitingUpdateWorker.postMessage({ type: "ACTIVATE_UPDATE" });
  } catch (error) {
    console.error("Unable to activate the service worker update:", error);
    updateMessage.textContent = "The update could not be started. Please reload the app.";
    updateNowButton.disabled = false;
    updateNowButton.textContent = "Update now";
  }
});

if ("serviceWorker" in navigator) {
  let currentController = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    const nextController = navigator.serviceWorker.controller;
    if (currentController && nextController && nextController !== currentController) {
      window.location.reload();
      return;
    }
    currentController = nextController;
  });

  function showUpdateAvailable(worker) {
    if (!worker || worker === dismissedUpdateWorker || worker === waitingUpdateWorker) return;
    waitingUpdateWorker = worker;
    updateMessage.textContent = "A new version is available.";
    updateNowButton.disabled = false;
    updateNowButton.textContent = "Update now";
    updateBanner.hidden = false;

    const channel = new MessageChannel();
    channel.port1.onmessage = event => {
      if (event.data && typeof event.data.version === "string") {
        updateMessage.textContent = `Version ${event.data.version} is available.`;
      }
      channel.port1.close();
    };
    try {
      worker.postMessage({ type: "GET_VERSION" }, [channel.port2]);
    } catch (error) {
      console.warn("Unable to read the waiting service worker version:", error);
      channel.port1.close();
    }
  }

  function checkForServiceWorkerUpdate(registration) {
    if (!navigator.onLine) return;
    registration.update().then(() => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        showUpdateAvailable(registration.waiting);
      }
    }).catch(error => {
      console.warn("Service worker update check failed:", error);
    });
  }

  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js", {
        updateViaCache: "none"
      });
      if (registration.waiting && navigator.serviceWorker.controller) {
        showUpdateAvailable(registration.waiting);
      }
      registration.addEventListener("updatefound", () => {
        const installingWorker = registration.installing;
        if (!installingWorker) return;
        installingWorker.addEventListener("statechange", () => {
          if (installingWorker.state === "installed" && navigator.serviceWorker.controller) {
            showUpdateAvailable(registration.waiting || installingWorker);
          }
        });
      });
      window.addEventListener("online", () => checkForServiceWorkerUpdate(registration));
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) checkForServiceWorkerUpdate(registration);
      });
      checkForServiceWorkerUpdate(registration);
    } catch (error) {
      console.error("Service worker registration failed:", error);
    }
  });
}
