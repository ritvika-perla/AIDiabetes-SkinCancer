/* global L */
"use strict";

const SOURCES = {
  census: "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/0/query",
  censusAreas: "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer",
  diabetesCsv: "data/Diabetes_Tracts.csv",
  diabetesStateSummaryCsv: "data/Diabetes_State_Summary.csv",
  diabetesCountySummaryCsv: "data/Diabetes_County_Summary.csv",
  sviCountyCsv: "data/SVI_County_Summary.csv",
  sviTractCsv: "data/SVI_Tracts.csv",
  shortageCountyCsv: "data/HRSA_Shortage_Counties.csv",
  shortageTractCsv: "data/HRSA_Shortage_Tracts.csv",
  eyeCareCsv: "data/EyeCare_Practice_Locations.csv",
  sviCounty: "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/CDC_SVI_2022_(Archive)/FeatureServer/1/query",
  svi: "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/CDC_SVI_2022_(Archive)/FeatureServer/2/query",
  hrsa: "https://gisportal.hrsa.gov/server/rest/services/HealthCareFacilities/HealthCareFacilities/MapServer/18/query"
};
const COUNTY_MIN_ZOOM = 5;
const TRACT_MIN_ZOOM = 7;
const DIABETES_COLOR_LOW = "#ffffff";
const DIABETES_COLOR_HIGH = "#c2410c";
const SVI_COLOR_LOW = "#eff6ff";
const SVI_COLOR_HIGH = "#1d4ed8";
const OVERLAP_COLOR_LOW = "#ddd6fe";
const OVERLAP_COLOR_HIGH = "#3b0764";
const DIABETES_HPSA_COLOR_LOW = "#fff7ed";
const DIABETES_HPSA_COLOR_HIGH = "#c2410c";
const SVI_HPSA_COLOR_LOW = "#f0fdf4";
const SVI_HPSA_COLOR_HIGH = "#15803d";
const ALL_LAYERS_COLOR_LOW = "#fffbeb";
const ALL_LAYERS_COLOR_HIGH = "#713f12";
const HPSA_SCORE_MIN = 1;
const HPSA_SCORE_MAX = 25;
const HPSA_SCORE_COLOR_LOW = "#fff4bf";
const HPSA_SCORE_COLOR_HIGH = "#854d0e";
const HPSA_SCORE_MISSING_COLOR = "#d6d3cd";
const layerKeys = ["diabetes", "svi", "hrsa", "eye", "shortage"];
const checked = Object.fromEntries(layerKeys.map((key) => [key, document.getElementById(`toggle-${key}`).checked]));
const dataByTract = { diabetes: new Map(), svi: new Map() };
const custom = {};
let diabetesMaximum = 1;
const diabetesMaximums = { state: 1, county: 1, tract: 1 };
let diabetesRowsByTract = new Map();
const diabetesSummaryRows = { state: new Map(), county: new Map() };
const diabetesSummaryPromises = { state: null, county: null };
const sviSummaryRows = { state: new Map(), county: new Map() };
let sviCountyRecordsPromise = null;
let sviTractOverridesPromise = null;
let sviTractsLoaded = false;
let sviCountyRecords = null;
let shortageDataPromise = null;
let shortageCountyRecords = new Map();
let shortageTractRecords = new Map();
let shortageStateRecords = new Map();
let eyeCareLocationsPromise = null;
let openPopupCount = 0;
let popupRefreshPending = false;
let visibleTracts = null;
let currentRequest = null;
let refreshSequence = 0;
let diabetesCsvPromise = null;
let countySearchRequestId = 0;
let countySearchMatches = [];
let countySearchActiveIndex = -1;
let countyBoundaryController = null;
let countySelectionRequestId = 0;

const map = L.map("map", { zoomControl: true, minZoom: 3, preferCanvas: true }).setView([38.4, -97.3], 4);
const CARE_LOCATION_PANE = "careLocations";
map.createPane(CARE_LOCATION_PANE).style.zIndex = "625";
const missingDiabetesPattern = createMissingDataPattern();
const hrsaMarkerIcon = L.divIcon({
  className: "hrsa-marker-icon",
  html: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1 11 11H1Z" fill="#397fbb" stroke="#fff" stroke-width="1"/></svg>',
  iconSize: [12, 12],
  iconAnchor: [6, 6]
});
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: ""
}).addTo(map);

const tractLines = L.geoJSON(null, {
  interactive: true,
  style: { color: "#34473f", weight: 0.8, opacity: 0.88, fillOpacity: 0 },
  onEachFeature: (feature, layer) => {
    bindAreaNameTooltip(feature, layer, "tract");
    layer.on("click", () => showTractPopup(feature, layer));
  }
}).addTo(map);
const diabetesPolygons = L.geoJSON(null, { interactive: false, style: (feature) => tractColorStyle("diabetes", feature) });
const sviPolygons = L.geoJSON(null, { interactive: false, style: (feature) => tractColorStyle("svi", feature) });
const diabetesStatePolygons = L.geoJSON(null, {
  style: (feature) => summaryColorStyle("state", feature),
  onEachFeature: (feature, layer) => {
    bindAreaNameTooltip(feature, layer, "state");
    layer.on("click", () => showAreaSummaryPopup("state", feature, layer));
  }
});
const diabetesCountyPolygons = L.geoJSON(null, {
  style: (feature) => summaryColorStyle("county", feature),
  onEachFeature: (feature, layer) => {
    bindAreaNameTooltip(feature, layer, "county");
    layer.on("click", () => showAreaSummaryPopup("county", feature, layer));
  }
});
const sviStatePolygons = L.geoJSON(null, {
  style: (feature) => sviSummaryColorStyle("state", feature),
  onEachFeature: (feature, layer) => {
    bindAreaNameTooltip(feature, layer, "state");
    layer.on("click", () => showAreaSummaryPopup("state", feature, layer));
  }
});
const shortageStatePolygons = L.geoJSON(null, {
  style: (feature) => shortageStateStyle(feature),
  onEachFeature: (feature, layer) => {
    bindAreaNameTooltip(feature, layer, "state");
    layer.on("click", () => showAreaSummaryPopup("state", feature, layer));
  }
});
const sviCountyPolygons = L.geoJSON(null, {
  style: (feature) => sviSummaryColorStyle("county", feature),
  onEachFeature: (feature, layer) => {
    bindAreaNameTooltip(feature, layer, "county");
    layer.on("click", () => showAreaSummaryPopup("county", feature, layer));
  }
});
const hrsaPoints = L.geoJSON(null, {
  pointToLayer: (_feature, latlng) => L.marker(latlng, { icon: hrsaMarkerIcon, pane: CARE_LOCATION_PANE }),
  onEachFeature: (feature, layer) => bindPointPopup(feature, layer, "HRSA health center")
});
const eyePoints = L.geoJSON(null, {
  pointToLayer: (_feature, latlng) => L.circleMarker(latlng, { pane: CARE_LOCATION_PANE, radius: 4, color: "#fff", weight: 1, fillColor: "#198754", fillOpacity: 0.95 }),
  onEachFeature: (feature, layer) => bindPointPopup(feature, layer, "Eye-care location")
});
const shortagePolygons = L.geoJSON(null, {
  style: (feature) => shortageAreaStyle(feature),
  onEachFeature: (feature, layer) => {
    if (map.getZoom() < TRACT_MIN_ZOOM) {
      bindAreaNameTooltip(feature, layer, "county");
      layer.on("click", () => showAreaSummaryPopup("county", feature, layer));
    } else {
      layer.on("click", () => showTractPopup(feature, layer));
    }
  }
});
const customGroups = Object.fromEntries(layerKeys.map((key) => [key, L.layerGroup()]));

const statusEl = document.getElementById("map-status");
const mapStateEl = statusEl.parentElement;
const tractFormatter = new Intl.NumberFormat("en-US");
const countySearchBox = document.getElementById("county-search");
const countySearchInput = document.getElementById("county-search-input");
const countySearchResults = document.getElementById("county-search-results");
const countySearchStatus = document.getElementById("county-search-status");

document.getElementById("reset-map").addEventListener("click", () => map.setView([38.4, -97.3], 4));
countySearchInput.addEventListener("input", searchCounties);
countySearchInput.addEventListener("focus", () => {
  if (countySearchInput.value.trim().length >= 2) searchCounties();
});
countySearchInput.addEventListener("keydown", handleCountySearchKeydown);
countySearchResults.addEventListener("pointerdown", (event) => {
  if (event.target instanceof Element && event.target.closest(".county-search-option")) event.preventDefault();
});
document.addEventListener("pointerdown", (event) => {
  if (!countySearchBox.contains(event.target)) closeCountySearchResults();
});
for (const key of layerKeys) {
  document.getElementById(`toggle-${key}`).addEventListener("change", (event) => {
    checked[key] = event.target.checked;
    syncLayers();
    refreshVisibleData();
  });
  const upload = document.getElementById(`upload-${key}`);
  if (upload) upload.addEventListener("change", (event) => handleUpload(key, event));
}
for (const key of ["shortage"]) {
  const field = document.getElementById(`field-${key}`);
  if (field) field.addEventListener("change", () => {
    if (key === "diabetes") updateDiabetesScale();
    redrawTracts();
    redrawCustomPolygons(key);
  });
}
updateDiabetesScale();
map.on("popupopen", () => {
  openPopupCount++;
});
map.on("popupclose", () => {
  openPopupCount = Math.max(0, openPopupCount - 1);
  if (openPopupCount || !popupRefreshPending) return;
  window.setTimeout(() => {
    if (openPopupCount || !popupRefreshPending) return;
    popupRefreshPending = false;
    refreshVisibleData();
  }, 0);
});
map.on("moveend", () => {
  if (openPopupCount) {
    popupRefreshPending = true;
    return;
  }
  refreshVisibleData();
});
syncLayers();
refreshVisibleData();

function setMapStatus(message, state) {
  statusEl.textContent = message;
  mapStateEl.dataset.state = state || "";
}

async function searchCounties() {
  const query = countySearchInput.value.trim().toLocaleLowerCase();
  const requestId = ++countySearchRequestId;
  countySearchMatches = [];
  countySearchActiveIndex = -1;
  countySearchInput.removeAttribute("aria-activedescendant");
  countySearchResults.replaceChildren();
  if (query.length < 2) {
    closeCountySearchResults();
    countySearchStatus.textContent = "Type at least two characters to search counties.";
    return;
  }
  countySearchResults.hidden = false;
  countySearchInput.setAttribute("aria-expanded", "true");
  showCountySearchMessage("Loading county list…");
  countySearchStatus.textContent = "Loading county search results.";
  try {
    const summaries = await loadDiabetesSummary("county");
    if (requestId !== countySearchRequestId) return;
    const matches = [];
    for (const [fips, record] of summaries) {
      const county = record.County || "";
      const state = record.State || "";
      const displayName = `${county}, ${state}`;
      const searchText = `${displayName} ${county} County, ${state} ${fips}`.toLocaleLowerCase();
      if (searchText.includes(query)) matches.push({ fips, record, displayName });
    }
    matches.sort((first, second) => {
      const firstCounty = String(first.record.County || "");
      const secondCounty = String(second.record.County || "");
      const firstStarts = firstCounty.toLocaleLowerCase().startsWith(query) ? 0 : 1;
      const secondStarts = secondCounty.toLocaleLowerCase().startsWith(query) ? 0 : 1;
      return firstStarts - secondStarts || firstCounty.localeCompare(secondCounty) || String(first.record.State || "").localeCompare(String(second.record.State || ""));
    });
    if (!matches.length) {
      showCountySearchMessage("No matching counties or areas. Try a name and state.");
      countySearchStatus.textContent = "No matching counties or areas found.";
      return;
    }
    countySearchMatches = matches.slice(0, 8);
    countySearchResults.replaceChildren();
    countySearchMatches.forEach((match) => {
      const option = document.createElement("button");
      option.id = `county-search-option-${match.fips}`;
      option.className = "county-search-option";
      option.type = "button";
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.tabIndex = -1;
      const countyName = document.createElement("span");
      countyName.className = "county-search-name";
      countyName.textContent = match.displayName;
      const countyCode = document.createElement("span");
      countyCode.className = "county-search-code";
      countyCode.textContent = match.fips;
      option.append(countyName, countyCode);
      option.addEventListener("click", () => locateCounty(match));
      countySearchResults.appendChild(option);
    });
    const countNote = matches.length > countySearchMatches.length ? ` Showing the first ${countySearchMatches.length} of ${matches.length}.` : "";
    const resultLabel = matches.length === 1 ? "1 county or area result." : `${matches.length} county or area results.`;
    countySearchStatus.textContent = `${resultLabel}${countNote} Use the arrow keys to choose a result.`;
  } catch (error) {
    if (requestId !== countySearchRequestId) return;
    const message = error instanceof Error ? error.message : "The county list could not be loaded.";
    showCountySearchMessage("County search is unavailable. Check your connection and try again.");
    countySearchStatus.textContent = `County search failed. ${message}`;
  }
}

function handleCountySearchKeydown(event) {
  if (!countySearchMatches.length) {
    if (event.key === "Escape") closeCountySearchResults();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    countySearchActiveIndex = countySearchActiveIndex < 0
      ? (direction > 0 ? 0 : countySearchMatches.length - 1)
      : (countySearchActiveIndex + direction + countySearchMatches.length) % countySearchMatches.length;
    const options = countySearchResults.querySelectorAll(".county-search-option");
    options.forEach((option, index) => option.setAttribute("aria-selected", String(index === countySearchActiveIndex)));
    const activeOption = options[countySearchActiveIndex];
    countySearchInput.setAttribute("aria-activedescendant", activeOption.id);
    activeOption.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter" && countySearchActiveIndex >= 0) {
    event.preventDefault();
    locateCounty(countySearchMatches[countySearchActiveIndex]);
  } else if (event.key === "Escape") {
    closeCountySearchResults();
  }
}

function showCountySearchMessage(message) {
  const item = document.createElement("div");
  item.className = "county-search-message";
  item.setAttribute("role", "presentation");
  item.textContent = message;
  countySearchResults.replaceChildren(item);
}

function closeCountySearchResults() {
  countySearchRequestId++;
  countySearchMatches = [];
  countySearchActiveIndex = -1;
  countySearchResults.hidden = true;
  countySearchInput.setAttribute("aria-expanded", "false");
  countySearchInput.removeAttribute("aria-activedescendant");
}

async function locateCounty(match) {
  closeCountySearchResults();
  countySearchInput.value = match.displayName;
  countySearchStatus.textContent = `Finding ${match.displayName}.`;
  setMapStatus(`Finding ${match.displayName}…`, "loading");
  const fips = String(match.fips || "");
  if (!/^\d{5}$/.test(fips)) {
    setMapStatus("County search failed", "error");
    countySearchStatus.textContent = "The selected county has an invalid FIPS code.";
    return;
  }
  if (countyBoundaryController) countyBoundaryController.abort();
  const controller = new AbortController();
  countyBoundaryController = controller;
  const requestId = ++countySelectionRequestId;
  try {
    const params = new URLSearchParams({
      where: `GEOID = '${fips}'`,
      outFields: "GEOID,STATE,NAME",
      returnGeometry: "true",
      outSR: "4326",
      f: "geojson",
      resultRecordCount: "1"
    });
    const data = await fetchJson(`${SOURCES.censusAreas}/1/query?${params}`, controller.signal);
    if (controller.signal.aborted || requestId !== countySelectionRequestId) return;
    if (!Array.isArray(data.features)) throw new Error("Census TIGERweb returned an unexpected county boundary response.");
    const feature = data.features.find((item) => summaryAreaKey("county", item.properties || {}) === fips);
    if (!feature) throw new Error("Census TIGERweb did not return the selected county boundary.");
    const bounds = L.geoJSON(feature).getBounds();
    if (!bounds.isValid()) throw new Error("The selected county boundary has no mappable extent.");
    map.fitBounds(bounds.pad(0.08), { maxZoom: 8, padding: [20, 20] });
    setMapStatus(`Located ${match.displayName}`, "");
    countySearchStatus.textContent = `Map moved to ${match.displayName}.`;
  } catch (error) {
    if (controller.signal.aborted || requestId !== countySelectionRequestId) return;
    const message = error instanceof Error ? error.message : "The county boundary could not be loaded.";
    setMapStatus("County search failed", "error");
    countySearchStatus.textContent = `Unable to locate ${match.displayName}. ${message}`;
    showMapMessage(`${escapeHTML(message)} Check your connection and try another county.`);
  }
}

function setLayerStatus(key, message, error) {
  const element = document.getElementById(`status-${key}`);
  if (!element) return;
  element.textContent = message;
  const dot = element.previousElementSibling;
  if (dot) {
    dot.classList.toggle("source-dot-muted", Boolean(error));
    if (error) dot.style.backgroundColor = "#c55252";
    else dot.style.removeProperty("background-color");
  }
}

function bindAreaNameTooltip(feature, layer, level) {
  const properties = feature.properties || {};
  const name = level === "state"
    ? properties.NAME
    : level === "county"
      ? properties.NAME || [properties.COUNTY, properties.STATE].filter(Boolean).join(", ")
      : properties.NAME || properties.GEOID;
  if (!name) return;
  layer.bindTooltip(escapeHTML(name), {
    className: `area-name-tooltip area-name-tooltip-${level}`,
    direction: "center",
    opacity: 1,
    permanent: level === "state"
  });
}

function updateAreaLabels(layer, level, enabled) {
  const labelLimits = { county: 90, tract: 45 };
  const permanent = enabled && (level === "state" || layer.getLayers().length <= labelLimits[level]);
  layer.eachLayer((featureLayer) => {
    const tooltip = featureLayer.getTooltip();
    if (!tooltip) return;
    tooltip.options.permanent = permanent;
    if (permanent) featureLayer.openTooltip();
    else featureLayer.closeTooltip();
  });
}

function updateOverviewAreaLabels(level) {
  const areaType = level === "state" || level === "county" ? level : null;
  if (!areaType) return;
  const diabetesLayer = areaType === "state" ? diabetesStatePolygons : diabetesCountyPolygons;
  const sviLayer = areaType === "state" ? sviStatePolygons : sviCountyPolygons;
  const primaryLayer = checked.diabetes && diabetesLayer.getLayers().length
    ? diabetesLayer
    : checked.svi && sviLayer.getLayers().length
      ? sviLayer
      : null;
  updateAreaLabels(diabetesLayer, areaType, primaryLayer === diabetesLayer);
  updateAreaLabels(sviLayer, areaType, primaryLayer === sviLayer);
}

function syncLayers() {
  const zoom = map.getZoom();
  const atTractZoom = zoom >= TRACT_MIN_ZOOM;
  const overviewLevel = diabetesOverviewLevel(map.getZoom());
  const toggles = {
    diabetes: diabetesPolygons,
    svi: sviPolygons,
    hrsa: hrsaPoints,
    eye: eyePoints,
    shortage: shortagePolygons
  };
  for (const key of layerKeys) {
    const shouldShow = checked[key] && (key === "shortage" ? zoom >= COUNTY_MIN_ZOOM : atTractZoom);
    if (shouldShow && !map.hasLayer(toggles[key])) map.addLayer(toggles[key]);
    if (!shouldShow && map.hasLayer(toggles[key])) map.removeLayer(toggles[key]);
    const group = customGroups[key];
    if (shouldShow && !map.hasLayer(group)) map.addLayer(group);
    if (!shouldShow && map.hasLayer(group)) map.removeLayer(group);
  }
  const overviewLayer = overviewLevel === "state" ? diabetesStatePolygons : overviewLevel === "county" ? diabetesCountyPolygons : null;
  for (const layer of [diabetesStatePolygons, diabetesCountyPolygons]) {
    const shouldShow = checked.diabetes && layer === overviewLayer;
    if (shouldShow && !map.hasLayer(layer)) map.addLayer(layer);
    if (!shouldShow && map.hasLayer(layer)) map.removeLayer(layer);
  }
  const sviOverviewLayer = overviewLevel === "state" ? sviStatePolygons : overviewLevel === "county" ? sviCountyPolygons : null;
  for (const layer of [sviStatePolygons, sviCountyPolygons]) {
    const shouldShow = checked.svi && layer === sviOverviewLayer;
    if (shouldShow && !map.hasLayer(layer)) map.addLayer(layer);
    if (!shouldShow && map.hasLayer(layer)) map.removeLayer(layer);
  }
  const showStandaloneStateHpsa = checked.shortage
    && overviewLevel === "state"
    && !checked.diabetes
    && !checked.svi;
  if (showStandaloneStateHpsa && !map.hasLayer(shortageStatePolygons)) map.addLayer(shortageStatePolygons);
  if (!showStandaloneStateHpsa && map.hasLayer(shortageStatePolygons)) map.removeLayer(shortageStatePolygons);
  updateOverviewAreaLabels(overviewLevel);
  if (atTractZoom) updateAreaLabels(tractLines, "tract", checked.diabetes || checked.svi);
  if (atTractZoom && (checked.diabetes || checked.svi || checked.shortage)) {
    if (!map.hasLayer(tractLines)) map.addLayer(tractLines);
  } else if (map.hasLayer(tractLines)) map.removeLayer(tractLines);
  document.getElementById("legend").setAttribute("aria-label", "Map layer key. Diabetes and SVI progress from states to counties to census tracts as you zoom in.");
}

function diabetesOverviewLevel(zoom) {
  if (zoom < COUNTY_MIN_ZOOM) return "state";
  if (zoom < TRACT_MIN_ZOOM) return "county";
  return "tract";
}

function boundsForQuery(bounds) {
  const southwest = bounds.getSouthWest();
  const northeast = bounds.getNorthEast();
  return {
    south: Math.max(-60, southwest.lat),
    north: Math.min(75, northeast.lat),
    west: Math.max(-180, southwest.lng),
    east: Math.min(180, northeast.lng)
  };
}

function refreshVisibleData() {
  popupRefreshPending = false;
  const requestId = ++refreshSequence;
  if (currentRequest) currentRequest.abort();
  currentRequest = new AbortController();
  const controller = currentRequest;
  const bounds = boundsForQuery(map.getBounds());
  const zoom = map.getZoom();
  const overviewLevel = diabetesOverviewLevel(zoom);
  syncLayers();
  updateDiabetesScale();
  document.getElementById("map-subheading").textContent = checked.diabetes
    ? ({ state: "State-level overview", county: "County-level summary", tract: "Census tract detail" })[overviewLevel]
    : checked.svi
      ? ({ state: "Average county SVI by state", county: "County-level SVI", tract: "Census tract SVI" })[overviewLevel]
      : checked.shortage
        ? ({ state: "State-level primary-care HPSA", county: "County-level primary-care HPSA", tract: "Census tract primary-care HPSA" })[overviewLevel]
        : "Census tract detail";
  if (zoom < TRACT_MIN_ZOOM) {
    visibleTracts = null;
    tractLines.clearLayers();
    diabetesPolygons.clearLayers();
    sviPolygons.clearLayers();
    hrsaPoints.clearLayers();
    eyePoints.clearLayers();
    setLayerStatus("eye", checked.eye ? `Eye-care locations load at zoom ${TRACT_MIN_ZOOM}+` : "CMS Doctors & Clinicians workbook");
    shortagePolygons.clearLayers();
    if (overviewLevel !== "state") shortageStatePolygons.clearLayers();
    if (overviewLevel !== "state") sviStatePolygons.clearLayers();
    if (overviewLevel !== "county") sviCountyPolygons.clearLayers();
    if (checked.svi) {
      setLayerStatus("svi", `Loading ${overviewLevel} SVI summary…`);
      loadSviOverview(overviewLevel, bounds, requestId, controller.signal).catch((error) => {
        if (error.name === "AbortError" || requestId !== refreshSequence) return;
        setLayerStatus("svi", "SVI overview unavailable", true);
        showMapMessage(`${escapeHTML(error.message)} Check your connection or try again.`);
      });
    } else {
      sviStatePolygons.clearLayers();
      sviCountyPolygons.clearLayers();
      setLayerStatus("svi", "CDC/ATSDR · 2022 SVI");
    }
    if (checked.diabetes) {
      setMapStatus(`Loading ${overviewLevel}-level diabetes summary…`, "loading");
      loadDiabetesOverview(overviewLevel, bounds, requestId, controller.signal).catch((error) => {
        if (error.name === "AbortError" || requestId !== refreshSequence) return;
        setMapStatus(`Could not load ${overviewLevel} diabetes summary`, "error");
        showMapMessage(`${escapeHTML(error.message)} Check your connection or try again.`);
      });
      if (!checked.svi) setLayerStatus("svi", "CDC/ATSDR · 2022 SVI");
      setLayerStatus("hrsa", checked.hrsa ? `Zoom to level ${TRACT_MIN_ZOOM}+ · HRSA service` : "HRSA GIS · live service");
      setLayerStatus("shortage", checked.shortage ? `Zoom to level ${COUNTY_MIN_ZOOM}+ · primary-care HPSA` : "HRSA primary-care HPSA");
      if (checked.shortage && overviewLevel === "county") {
        loadShortageOverview(bounds, requestId, controller.signal).catch((error) => {
          if (error.name === "AbortError" || requestId !== refreshSequence) return;
          setLayerStatus("shortage", "HRSA workbook unavailable", true);
          showMapMessage(`${escapeHTML(error.message)} Check your connection or try a closer map view.`);
        });
      } else if (checked.shortage) {
        loadShortageStateOverview(bounds, requestId, controller.signal).catch((error) => {
          if (error.name === "AbortError" || requestId !== refreshSequence) return;
          setLayerStatus("shortage", "HRSA workbook unavailable", true);
          showMapMessage(`${escapeHTML(error.message)} Check your connection or try again.`);
        });
      }
      return;
    }
    diabetesStatePolygons.clearLayers();
    diabetesCountyPolygons.clearLayers();
    sviStatePolygons.clearLayers();
    sviCountyPolygons.clearLayers();
    setMapStatus(checked.svi
      ? `Loading ${overviewLevel}-level SVI summary…`
      : checked.hrsa || checked.shortage
        ? checked.shortage && overviewLevel === "county" ? "Loading county shortage data…" : checked.shortage ? `Zoom to level ${COUNTY_MIN_ZOOM}+ for county shortage data` : `Tract layers load at zoom ${TRACT_MIN_ZOOM}+`
        : "Enable Diabetes or SVI for state and county summaries", checked.svi ? "loading" : "");
    setLayerStatus("diabetes", "Supplied state, county & tract data · vintage not stated");
    if (!checked.svi) setLayerStatus("svi", "CDC/ATSDR · 2022 SVI");
    setLayerStatus("hrsa", checked.hrsa ? "Zoom to level 7+ · HRSA service" : "HRSA GIS · live service");
    setLayerStatus("shortage", checked.shortage ? `Zoom to level ${COUNTY_MIN_ZOOM}+ · primary-care HPSA` : "HRSA primary-care HPSA");
    if (checked.shortage && overviewLevel === "county") {
      loadShortageOverview(bounds, requestId, controller.signal).catch((error) => {
        if (error.name === "AbortError" || requestId !== refreshSequence) return;
        setLayerStatus("shortage", "HRSA workbook unavailable", true);
        showMapMessage(`${escapeHTML(error.message)} Check your connection or try a closer map view.`);
      });
    } else if (checked.shortage) {
      loadShortageStateOverview(bounds, requestId, controller.signal).catch((error) => {
        if (error.name === "AbortError" || requestId !== refreshSequence) return;
        setLayerStatus("shortage", "HRSA workbook unavailable", true);
        showMapMessage(`${escapeHTML(error.message)} Check your connection or try again.`);
      });
    }
    return;
  }
  diabetesStatePolygons.clearLayers();
  diabetesCountyPolygons.clearLayers();
  sviStatePolygons.clearLayers();
  sviCountyPolygons.clearLayers();
  setMapStatus("Loading visible map data…", "loading");
  loadVisibleData(bounds, requestId, controller.signal).catch((error) => {
    if (error.name === "AbortError" || requestId !== refreshSequence) return;
    setMapStatus("Some data could not be loaded", "error");
    showMapMessage(`${escapeHTML(error.message)} Check your connection or try a closer map view.`);
  });
}

async function loadVisibleData(bounds, requestId, signal) {
  const jobs = [];
  if (checked.diabetes || checked.svi || checked.shortage) jobs.push(loadTracts(bounds, requestId, signal));
  if (checked.diabetes) jobs.push(loadDiabetes());
  if (checked.svi) jobs.push(loadSvi(bounds, signal));
  if (checked.hrsa) jobs.push(loadHrsa(bounds, signal));
  if (checked.eye) jobs.push(loadEyeCare(bounds, signal));
  if (checked.shortage) jobs.push(loadShortage(bounds, signal));
  const results = await Promise.allSettled(jobs);
  if (requestId !== refreshSequence) return;
  redrawTracts();
  redrawCustom();
  const failed = results.find((result) => result.status === "rejected");
  if (failed) {
    const message = failed.reason instanceof Error ? failed.reason.message : "A public data source could not be loaded.";
    setMapStatus("Some data could not be loaded", "error");
    showMapMessage(`${escapeHTML(message)} Check your connection or try a closer map view.`);
  } else setMapStatus("Visible data loaded", "");
}

async function loadTracts(bounds, requestId, signal) {
  if (checked.diabetes) setLayerStatus("diabetes", "Loading Census tract boundaries…");
  setLayerStatus("svi", checked.svi ? "Loading Census tract boundaries…" : "CDC/ATSDR · 2022 SVI");
  const params = {
    where: "1=1",
    geometry: `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "GEOID,STATE,NAME",
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: String(Math.min(0.001, Math.max(0.00005, (bounds.east - bounds.west) / Math.max(1, map.getSize().x) * 0.2))),
    f: "geojson",
    resultRecordCount: "5000"
  };
  const data = await fetchJson(`${SOURCES.census}?${new URLSearchParams(params)}`, signal);
  if (data.exceededTransferLimit || data.transferLimitExceeded) throw new Error("Too many tracts in this view. Zoom in to load a smaller area.");
  if (!Array.isArray(data.features)) throw new Error("Census TIGERweb returned an unexpected tract response.");
  if (requestId !== refreshSequence) return;
  visibleTracts = data;
  tractLines.clearLayers();
  tractLines.addData(data);
  updateAreaLabels(tractLines, "tract", true);
  redrawTracts();
  if (checked.diabetes) setLayerStatus("diabetes", `Attached CSV · ${tractFormatter.format(data.features.length)} visible tracts · vintage not stated`);
}

async function loadDiabetes() {
  if (!diabetesCsvPromise) {
    diabetesCsvPromise = fetch(SOURCES.diabetesCsv)
      .then((response) => {
        if (!response.ok) throw new Error(`Attached diabetes CSV returned HTTP ${response.status}.`);
        return response.text();
      })
      .then((text) => {
        const parsed = parseCsvUpload(text, "diabetes");
        const field = preferredUploadField("diabetes", parsed.numericFields);
        if (!field) throw new Error("The attached diabetes CSV has no recognizable prevalence column.");
        const result = new Map();
        let missingCount = 0;
        for (const [geoid, record] of parsed.tracts) {
          const value = numericValue(record[field]);
          if (value === null) {
            missingCount += 1;
            continue;
          }
          if (value < 0 || value > 100) throw new Error(`Diabetes prevalence value ${value} is outside the expected 0–100 percent range.`);
          result.set(geoid, { value, record });
        }
        if (!result.size) throw new Error("No usable diabetes prevalence values were found in the attached CSV.");
        return { values: result, rows: parsed.tracts, rowCount: parsed.count, missingCount, field };
      })
      .catch((error) => {
        diabetesCsvPromise = null;
        throw error;
      });
  }
  try {
    const data = await diabetesCsvPromise;
    dataByTract.diabetes = data.values;
    diabetesRowsByTract = data.rows;
    updateDiabetesScale();
    setLayerStatus("diabetes", `Attached CSV · ${tractFormatter.format(data.rowCount)} GEOIDs · ${tractFormatter.format(data.missingCount)} prevalence values missing · vintage not stated`);
    redrawTracts();
  } catch (error) {
    setLayerStatus("diabetes", "Attached CSV unavailable", true);
    throw error;
  }
}

async function loadDiabetesOverview(level, bounds, requestId, signal) {
  const summaries = await loadDiabetesSummary(level);
  setLayerStatus("diabetes", `Loading Census ${level} boundaries…`);
  const layerId = level === "state" ? "0" : "1";
  const params = {
    where: "1=1",
    geometry: `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: level === "state" ? "GEOID,STUSAB,NAME" : "GEOID,STATE,NAME",
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: level === "state" ? "0.01" : "0.001",
    f: "geojson",
    resultRecordCount: "5000"
  };
  const data = await fetchJson(`${SOURCES.censusAreas}/${layerId}/query?${new URLSearchParams(params)}`, signal);
  if (data.exceededTransferLimit || data.transferLimitExceeded) {
    throw new Error(`Too many ${level} areas in this view. Zoom in to load a smaller area.`);
  }
  if (!Array.isArray(data.features)) throw new Error(`Census TIGERweb returned an unexpected ${level} boundary response.`);
  if (requestId !== refreshSequence) return;
  const features = data.features.filter((feature) => summaries.has(summaryAreaKey(level, feature.properties || {})));
  const collection = { type: "FeatureCollection", features };
  const target = level === "state" ? diabetesStatePolygons : diabetesCountyPolygons;
  target.clearLayers();
  target.addData(collection);
  updateOverviewAreaLabels(level);
  refreshOverviewStyles(level);
  const areaName = level === "state" ? "states and D.C." : "counties";
  setLayerStatus("diabetes", `Supplied ${level} summaries · ${tractFormatter.format(features.length)} ${areaName} in view`);
  const nextLevel = level === "state" ? `zoom to ${COUNTY_MIN_ZOOM} for counties` : `zoom to ${TRACT_MIN_ZOOM}+ for tracts`;
  setMapStatus(features.length ? `Showing ${level}-level diabetes · ${nextLevel}` : `No ${level} summary areas in this view`, "");
}

async function loadDiabetesSummary(level) {
  if (!diabetesSummaryPromises[level]) {
    const source = level === "state" ? SOURCES.diabetesStateSummaryCsv : SOURCES.diabetesCountySummaryCsv;
    diabetesSummaryPromises[level] = fetch(source)
      .then((response) => {
        if (!response.ok) throw new Error(`Diabetes ${level} summary returned HTTP ${response.status}.`);
        return response.text();
      })
      .then((text) => {
        const summaries = parseDiabetesSummaryCsv(text, level);
        diabetesSummaryRows[level] = summaries;
        updateDiabetesScale();
        return summaries;
      })
      .catch((error) => {
        diabetesSummaryPromises[level] = null;
        throw error;
      });
  }
  return diabetesSummaryPromises[level];
}

function parseDiabetesSummaryCsv(text, level) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error(`Diabetes ${level} summary needs a header and data rows.`);
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  const idField = level === "state" ? "State_Abbr" : "County_FIPS";
  const prevalenceField = "Diabetes_Prevalence_Pct_(adult-pop-weighted)";
  if (!headers.includes(idField) || !headers.includes(prevalenceField)) {
    throw new Error(`Diabetes ${level} summary is missing its ${idField} or prevalence column.`);
  }
  const summaries = new Map();
  for (const row of rows.slice(1).filter((entry) => entry.some((value) => value.trim()))) {
    const record = Object.fromEntries(headers.map((header, index) => [header, (row[index] || "").trim()]));
    const key = record[idField].toUpperCase();
    if ((level === "state" && !/^[A-Z]{2}$/.test(key)) || (level === "county" && !/^\d{5}$/.test(key))) {
      throw new Error(`Diabetes ${level} summary contains an invalid ${idField} value.`);
    }
    if (summaries.has(key)) throw new Error(`Diabetes ${level} summary contains duplicate ID ${key}.`);
    const prevalence = numericValue(record[prevalenceField]);
    if (prevalence !== null && (prevalence < 0 || prevalence > 100)) {
      throw new Error(`Diabetes ${level} prevalence value ${prevalence} is outside the expected 0–100 percent range.`);
    }
    summaries.set(key, { ...record, prevalence });
  }
  if (!summaries.size) throw new Error(`Diabetes ${level} summary contains no usable records.`);
  return summaries;
}

function summaryAreaKey(level, properties) {
  if (level === "state") return String(properties.STUSAB || "").trim().toUpperCase();
  const geoid = String(properties.GEOID || properties.STCNTY || properties.FIPS || "").trim().replace(/\D/g, "");
  return geoid ? geoid.padStart(5, "0") : "";
}

async function loadSviOverview(level, bounds, requestId, signal) {
  const counties = await loadSviCountyRecords();
  if (signal.aborted || requestId !== refreshSequence) return;
  if (level === "state") {
    const summaries = aggregateSviByState(counties);
    sviSummaryRows.state.clear();
    for (const [state, summary] of summaries) sviSummaryRows.state.set(state, summary);
    const params = {
      where: "1=1",
      geometry: `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`,
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "GEOID,STUSAB,NAME",
      returnGeometry: "true",
      outSR: "4326",
      maxAllowableOffset: "0.01",
      f: "geojson",
      resultRecordCount: "5000"
    };
    const data = await fetchJson(`${SOURCES.censusAreas}/0/query?${new URLSearchParams(params)}`, signal);
    if (signal.aborted || requestId !== refreshSequence) return;
    if (data.exceededTransferLimit || !Array.isArray(data.features)) throw new Error("Census TIGERweb returned an unexpected state boundary response.");
    const features = data.features.filter((feature) => summaries.has(summaryAreaKey("state", feature.properties || {})));
    sviStatePolygons.clearLayers();
    sviStatePolygons.addData({ type: "FeatureCollection", features });
    updateOverviewAreaLabels("state");
    refreshOverviewStyles("state");
    setLayerStatus("svi", `CDC/ATSDR SVI 2022 · mean of ${tractFormatter.format(counties.size)} county scores`);
    if (!checked.diabetes) setMapStatus("Showing mean county SVI by state", "");
    return;
  }
  const params = arcgisBboxParams(bounds, "STCNTY,STATE,ST_ABBR,COUNTY,E_TOTPOP,RPL_THEMES", true);
  params.resultRecordCount = "5000";
  params.maxAllowableOffset = String(Math.min(0.001, Math.max(0.00005, (bounds.east - bounds.west) / Math.max(1, map.getSize().x) * 0.2)));
  const data = await fetchJson(`${SOURCES.sviCounty}?${new URLSearchParams(params)}`, signal);
  if (signal.aborted || requestId !== refreshSequence) return;
  if (data.exceededTransferLimit || !Array.isArray(data.features)) throw new Error("CDC/ATSDR returned an unexpected county SVI response.");
  const features = [];
  for (const feature of data.features) {
    const properties = feature.properties || {};
    const key = String(properties.STCNTY || "").trim().padStart(5, "0");
    const record = counties.get(key);
    if (!record) continue;
    feature.properties.SVI_Overall = record.value;
    feature.properties.E_TOTPOP = record.population;
    features.push(feature);
  }
  sviSummaryRows.county = counties;
  sviCountyPolygons.clearLayers();
  sviCountyPolygons.addData({ type: "FeatureCollection", features });
  updateOverviewAreaLabels("county");
  refreshOverviewStyles("county");
  setLayerStatus("svi", `CDC/ATSDR SVI 2022 · ${tractFormatter.format(features.length)} counties in view`);
  if (!checked.diabetes) setMapStatus("Showing county SVI · zoom to level 7+ for tracts", "");
}

async function loadSviCountyRecords() {
  if (!sviCountyRecordsPromise) {
    sviCountyRecordsPromise = Promise.all([
      fetchSviCountyRecords(),
      fetch(SOURCES.sviCountyCsv).then((response) => {
        if (!response.ok) throw new Error(`Bundled SVI county CSV returned HTTP ${response.status}.`);
        return response.text();
      })
    ]).then(([records, csv]) => {
      const overrides = parseSviCountyCsv(csv);
      for (const [fips, record] of overrides) {
        const existing = records.get(fips);
        records.set(fips, { ...existing, ...record, stateAbbr: existing ? existing.stateAbbr : "" });
      }
      sviCountyRecords = records;
      return records;
    }).catch((error) => {
      sviCountyRecordsPromise = null;
      throw error;
    });
  }
  return sviCountyRecordsPromise;
}

async function fetchSviCountyRecords() {
  const records = new Map();
  const pageSize = 1000;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const params = new URLSearchParams({
      where: "1=1",
      outFields: "STCNTY,STATE,ST_ABBR,COUNTY,E_TOTPOP,RPL_THEMES",
      returnGeometry: "false",
      orderByFields: "STCNTY",
      resultOffset: String(offset),
      resultRecordCount: String(pageSize),
      f: "json"
    });
    const data = await fetchJson(`${SOURCES.sviCounty}?${params}`);
    if (!Array.isArray(data.features)) throw new Error("CDC/ATSDR returned an unexpected county SVI response.");
    for (const feature of data.features) {
      const properties = feature.attributes || {};
      const fips = String(properties.STCNTY || "").trim().padStart(5, "0");
      const value = numericValue(properties.RPL_THEMES);
      if (!/^\d{5}$/.test(fips) || value === null || value < 0 || value > 1) continue;
      records.set(fips, {
        value,
        population: numericValue(properties.E_TOTPOP),
        state: properties.STATE || "",
        stateAbbr: properties.ST_ABBR || "",
        county: properties.COUNTY || ""
      });
    }
    if (data.features.length < pageSize) break;
  }
  if (!records.size) throw new Error("CDC/ATSDR returned no usable county SVI scores.");
  return records;
}

function parseSviCountyCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("Bundled SVI county CSV needs a header and data rows.");
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  if (!headers.includes("County_FIPS") || !headers.includes("SVI_Overall")) {
    throw new Error("Bundled SVI county CSV is missing County_FIPS or SVI_Overall.");
  }
  const records = new Map();
  for (const row of rows.slice(1).filter((entry) => entry.some((value) => value.trim()))) {
    const record = Object.fromEntries(headers.map((header, index) => [header, (row[index] || "").trim()]));
    const fips = String(record.County_FIPS).replace(/\D/g, "").padStart(5, "0");
    const value = numericValue(record.SVI_Overall);
    if (!/^\d{5}$/.test(fips)) throw new Error(`Bundled SVI county CSV contains an invalid county FIPS: ${record.County_FIPS}`);
    if (records.has(fips)) throw new Error(`Bundled SVI county CSV contains duplicate county FIPS ${fips}.`);
    if (value !== null && (value < 0 || value > 1)) throw new Error(`Bundled SVI score ${value} is outside the expected 0–1 range.`);
    if (value !== null) records.set(fips, {
      value,
      population: numericValue(record.Total_Population),
      state: record.State || "",
      stateAbbr: "",
      county: record.County || "",
      source: "workbook"
    });
  }
  return records;
}

function aggregateSviByState(counties) {
  const totals = new Map();
  for (const record of counties.values()) {
    const state = String(record.stateAbbr || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(state)) continue;
    if (!totals.has(state)) totals.set(state, { state: record.state, sum: 0, count: 0, weightedSum: 0, population: 0 });
    const total = totals.get(state);
    total.sum += record.value;
    total.count += 1;
    if (record.population !== null && record.population > 0) {
      total.weightedSum += record.value * record.population;
      total.population += record.population;
    }
  }
  return new Map([...totals].map(([state, total]) => [state, {
    ...total,
    value: total.sum / total.count,
    populationWeightedValue: total.population ? total.weightedSum / total.population : null
  }]));
}

async function loadSviTractOverrides() {
  if (!sviTractOverridesPromise) {
    sviTractOverridesPromise = fetch(SOURCES.sviTractCsv)
      .then((response) => {
        if (!response.ok) throw new Error(`Bundled SVI tract CSV returned HTTP ${response.status}.`);
        return response.text();
      })
      .then((text) => {
        const rows = parseCsv(text);
        if (rows.length < 2) throw new Error("Bundled SVI tract CSV needs a header and data rows.");
        const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
        if (!headers.includes("Tract_GEOID") || !headers.includes("SVI_Overall")) {
          throw new Error("Bundled SVI tract CSV is missing Tract_GEOID or SVI_Overall.");
        }
        const records = new Map();
        for (const row of rows.slice(1).filter((entry) => entry.some((value) => value.trim()))) {
          const record = Object.fromEntries(headers.map((header, index) => [header, (row[index] || "").trim()]));
          const geoid = normalizeGeoid(record.Tract_GEOID);
          const value = numericValue(record.SVI_Overall);
          if (!geoid) throw new Error(`Bundled SVI tract CSV contains an invalid GEOID: ${record.Tract_GEOID}`);
          if (records.has(geoid)) throw new Error(`Bundled SVI tract CSV contains duplicate GEOID ${geoid}.`);
          if (value !== null && (value < 0 || value > 1)) throw new Error(`Bundled SVI score ${value} is outside the expected 0–1 range.`);
          records.set(geoid, { value, ...record, source: "workbook" });
        }
        return records;
      })
      .catch((error) => {
        sviTractOverridesPromise = null;
        throw error;
      });
  }
  return sviTractOverridesPromise;
}

async function loadSvi(bounds, signal) {
  sviTractsLoaded = false;
  const params = arcgisBboxParams(bounds, "FIPS,RPL_THEMES,STATE,COUNTY,LOCATION", false);
  setLayerStatus("svi", "CDC/ATSDR SVI · querying visible tracts…");
  const [data, overrides] = await Promise.all([
    fetchJson(`${SOURCES.svi}?${new URLSearchParams(params)}`, signal),
    loadSviTractOverrides()
  ]);
  if (signal.aborted) return;
  if (data.exceededTransferLimit) throw new Error("Too many SVI tracts in this view. Zoom in to load a smaller area.");
  if (!Array.isArray(data.features)) throw new Error("CDC/ATSDR SVI returned an unexpected response.");
  const result = new Map();
  for (const feature of data.features) {
    const props = feature.properties || {};
    const geoid = normalizeGeoid(props.FIPS);
    const value = numericValue(props.RPL_THEMES);
    if (geoid && value !== null && value >= 0 && value <= 1) result.set(geoid, { value, location: props.LOCATION, state: props.STATE, county: props.COUNTY });
  }
  for (const [geoid, record] of overrides) {
    if (record.value !== null) result.set(geoid, { value: record.value, location: `${record.County}, ${record.State}`, state: record.State, county: record.County, source: "workbook" });
    else result.delete(geoid);
  }
  dataByTract.svi = result;
  sviTractsLoaded = true;
  setLayerStatus("svi", `CDC/ATSDR SVI 2022 · ${tractFormatter.format(result.size)} tracts · workbook overrides`);
  redrawTracts();
}

async function loadHrsa(bounds, signal) {
  const params = arcgisBboxParams(bounds, "*", true);
  params.resultRecordCount = "10000";
  setLayerStatus("hrsa", "Querying visible HRSA sites…");
  const data = await fetchJson(`${SOURCES.hrsa}?${new URLSearchParams(params)}`, signal);
  if (signal.aborted) return;
  if (data.exceededTransferLimit) throw new Error("Too many HRSA sites in this view. Zoom in to load fewer locations.");
  if (!Array.isArray(data.features)) throw new Error("HRSA returned an unexpected location response.");
  hrsaPoints.clearLayers();
  hrsaPoints.addData(data);
  setLayerStatus("hrsa", `HRSA service · ${tractFormatter.format(data.features.length)} visible sites`);
}

async function loadEyeCare(bounds, signal) {
  setLayerStatus("eye", "Loading CMS eye-care locations…");
  if (!eyeCareLocationsPromise) {
    eyeCareLocationsPromise = fetch(SOURCES.eyeCareCsv)
      .then((response) => {
        if (!response.ok) throw new Error(`Eye-care locations CSV returned HTTP ${response.status}.`);
        return response.text();
      })
      .then(parseEyeCareCsv)
      .catch((error) => {
        eyeCareLocationsPromise = null;
        throw error;
      });
  }
  const locations = await eyeCareLocationsPromise;
  if (signal.aborted) return;
  const features = locations.features.filter((feature) => {
    const [longitude, latitude] = feature.geometry.coordinates;
    return latitude >= bounds.south && latitude <= bounds.north && longitude >= bounds.west && longitude <= bounds.east;
  });
  eyePoints.clearLayers();
  eyePoints.addData({ type: "FeatureCollection", features });
  const approximateCount = features.filter((feature) => /zip|centroid/i.test(feature.properties.Coordinate_Method || "")).length;
  const approximateNote = approximateCount ? ` · ${tractFormatter.format(approximateCount)} ZIP-centroid locations approximate` : "";
  const unmappedNote = locations.unmapped ? ` · ${tractFormatter.format(locations.unmapped)} workbook rows lack coordinates` : "";
  setLayerStatus("eye", `CMS workbook · ${tractFormatter.format(features.length)} visible locations${approximateNote}${unmappedNote}`);
}

function parseEyeCareCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("Eye-care locations CSV needs a header and data rows.");
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  for (const required of ["Location_ID", "Latitude", "Longitude", "Facility_Name"]) {
    if (!headers.includes(required)) throw new Error(`Eye-care locations CSV is missing ${required}.`);
  }
  const ids = new Set();
  const features = [];
  let unmapped = 0;
  for (const row of rows.slice(1).filter((entry) => entry.some((value) => value.trim()))) {
    const properties = Object.fromEntries(headers.map((header, index) => [header, (row[index] || "").trim()]));
    const id = properties.Location_ID;
    if (!id) throw new Error("Eye-care locations CSV contains a blank Location_ID.");
    if (ids.has(id)) throw new Error(`Eye-care locations CSV contains duplicate Location_ID ${id}.`);
    ids.add(id);
    const latitude = numericValue(properties.Latitude);
    const longitude = numericValue(properties.Longitude);
    if (latitude === null || longitude === null || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      unmapped++;
      continue;
    }
    features.push({
      type: "Feature",
      id,
      properties,
      geometry: { type: "Point", coordinates: [longitude, latitude] }
    });
  }
  if (!ids.size) throw new Error("Eye-care locations CSV contains no usable practice locations.");
  return { features, unmapped, rowCount: ids.size };
}

async function loadShortage(bounds, signal) {
  setLayerStatus("shortage", "Loading HRSA tract designations…");
  await loadShortageData();
  if (signal.aborted) return;
  setLayerStatus("shortage", `HRSA workbook · ${tractFormatter.format(shortageTractRecords.size)} tract records · primary-care HPSA`);
}

async function loadShortageOverview(bounds, requestId, signal) {
  await loadShortageData();
  if (signal.aborted || requestId !== refreshSequence) return;
  const params = {
    where: "1=1",
    geometry: `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "GEOID,STATE,NAME",
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: "0.001",
    f: "geojson",
    resultRecordCount: "5000"
  };
  const data = await fetchJson(`${SOURCES.censusAreas}/1/query?${new URLSearchParams(params)}`, signal);
  if (signal.aborted || requestId !== refreshSequence) return;
  if (data.exceededTransferLimit || data.transferLimitExceeded || !Array.isArray(data.features)) {
    throw new Error("Census TIGERweb returned an unexpected county boundary response.");
  }
  const features = data.features.filter((feature) => {
    const record = shortageCountyRecords.get(summaryAreaKey("county", feature.properties || {}));
    return record && hasPrimaryCareHpsa("county", record);
  });
  shortagePolygons.clearLayers();
  shortagePolygons.addData({ type: "FeatureCollection", features });
  updateAreaLabels(shortagePolygons, "county", true);
  const covered = features.length;
  refreshOverviewStyles("county");
  setLayerStatus("shortage", `HRSA workbook · ${tractFormatter.format(covered)} county summaries · primary-care HPSA`);
}

async function loadShortageStateOverview(bounds, requestId, signal) {
  await loadShortageData();
  if (signal.aborted || requestId !== refreshSequence) return;
  const params = {
    where: "1=1",
    geometry: `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "GEOID,STUSAB,NAME",
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: "0.01",
    f: "geojson",
    resultRecordCount: "5000"
  };
  const data = await fetchJson(`${SOURCES.censusAreas}/0/query?${new URLSearchParams(params)}`, signal);
  if (signal.aborted || requestId !== refreshSequence) return;
  if (data.exceededTransferLimit || data.transferLimitExceeded || !Array.isArray(data.features)) {
    throw new Error("Census TIGERweb returned an unexpected state boundary response.");
  }
  shortageStatePolygons.clearLayers();
  shortageStatePolygons.addData({ type: "FeatureCollection", features: data.features });
  updateAreaLabels(shortageStatePolygons, "state", true);
  refreshOverviewStyles("state");
  const designatedStates = data.features.filter((feature) => {
    const record = shortageStateRecords.get(summaryAreaKey("state", feature.properties || {}));
    return record && hasPrimaryCareHpsa("state", record);
  }).length;
  setLayerStatus("shortage", `HRSA workbook · ${tractFormatter.format(designatedStates)} states · highest county HPSA score`);
  setMapStatus("Showing state-level primary-care HPSA · zoom to 5 for counties", "");
}

async function loadShortageData() {
  if (!shortageDataPromise) {
    shortageDataPromise = Promise.all([
      fetch(SOURCES.shortageCountyCsv).then((response) => {
        if (!response.ok) throw new Error(`HRSA county CSV returned HTTP ${response.status}.`);
        return response.text();
      }),
      fetch(SOURCES.shortageTractCsv).then((response) => {
        if (!response.ok) throw new Error(`HRSA tract CSV returned HTTP ${response.status}.`);
        return response.text();
      })
    ]).then(([countyText, tractText]) => {
      shortageCountyRecords = parseShortageCsv(countyText, "county");
      shortageTractRecords = parseShortageCsv(tractText, "tract");
      shortageStateRecords = aggregateShortageByState(shortageCountyRecords);
    }).catch((error) => {
      shortageDataPromise = null;
      throw error;
    });
  }
  return shortageDataPromise;
}

function parseShortageCsv(text, level) {
  const rows = parseCsv(text);
  const headers = rows[0] && rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  const idField = level === "county" ? "County_FIPS" : "Tract_GEOID";
  if (!headers || rows.length < 2 || !headers.includes(idField)) {
    throw new Error(`HRSA ${level} CSV is missing ${idField} or has no data rows.`);
  }
  const records = new Map();
  for (const row of rows.slice(1).filter((entry) => entry.some((value) => value.trim()))) {
    const record = Object.fromEntries(headers.map((header, index) => [header, (row[index] || "").trim()]));
    const rawId = String(record[idField] || "").trim().replace(/\.0$/, "").replace(/\D/g, "");
    const id = level === "county" && rawId.length <= 5 ? rawId.padStart(5, "0") : normalizeGeoid(rawId);
    if (!id) throw new Error(`HRSA ${level} CSV contains an invalid ${idField}: ${record[idField]}`);
    if (records.has(id)) throw new Error(`HRSA ${level} CSV contains duplicate ID ${id}.`);
    records.set(id, record);
  }
  if (!records.size) throw new Error(`HRSA ${level} CSV contains no usable records.`);
  return records;
}

function redrawShortageTracts() {
  shortagePolygons.clearLayers();
  if (!checked.shortage || !visibleTracts || !visibleTracts.features) return;
  const features = visibleTracts.features.filter((feature) => {
    const record = shortageTractRecords.get(normalizeGeoid(feature.properties && feature.properties.GEOID));
    return record && isDesignated(record.Primary_Care_HPSA);
  });
  shortagePolygons.addData({ type: "FeatureCollection", features });
}

function isDesignated(value) {
  return String(value || "").trim().toLowerCase() === "yes";
}

function shortageAreaStyle(feature) {
  const properties = feature.properties || {};
  const geoid = String(properties.GEOID || "").replace(/\D/g, "");
  const level = geoid.length === 5 ? "county" : "tract";
  const record = level === "county" ? shortageCountyRecords.get(geoid) : shortageTractRecords.get(normalizeGeoid(geoid));
  if (!record) return { fillOpacity: 0, weight: 0 };
  if (!hasPrimaryCareHpsa(level, record)) return { fillOpacity: 0, weight: 0 };
  const score = primaryCareHpsaScore(level, record);
  const composite = checked.shortage ? primaryCareCompositeColor(level, properties, record) : null;
  return {
    color: "#fff",
    weight: level === "county" ? 0.65 : 0,
    fillColor: composite || (score === null ? HPSA_SCORE_MISSING_COLOR : shortageScoreColor(score)),
    fillOpacity: composite ? 0 : 0.72
  };
}

function shortageStateStyle(feature) {
  const key = summaryAreaKey("state", feature.properties || {});
  const record = shortageStateRecords.get(key);
  const outline = { color: "#34473f", weight: 1.2, opacity: 0.88 };
  if (!record || !hasPrimaryCareHpsa("state", record)) {
    return { ...outline, fillColor: "#fff", fillOpacity: 0 };
  }
  const score = primaryCareHpsaScore("state", record);
  return {
    ...outline,
    fillColor: score === null ? HPSA_SCORE_MISSING_COLOR : shortageScoreColor(score),
    fillOpacity: 0.72
  };
}

function hasPrimaryCareHpsa(level, record) {
  return level === "county" || level === "state"
    ? (numericValue(record.Primary_Care_HPSA_Area_Designations) || 0) > 0
    : isDesignated(record.Primary_Care_HPSA);
}

function primaryCareHpsaScore(level, record) {
  return numericValue(level === "county" || level === "state"
    ? record.Primary_Care_Max_HPSA_Score
    : record.Primary_Care_HPSA_Score);
}

function aggregateShortageByState(counties) {
  const states = new Map();
  for (const record of counties.values()) {
    const abbreviation = String(record.State || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(abbreviation)) continue;
    if (!states.has(abbreviation)) {
      states.set(abbreviation, { Primary_Care_HPSA_Area_Designations: 0, Designated_Counties: 0, Primary_Care_Max_HPSA_Score: null });
    }
    const state = states.get(abbreviation);
    const designations = numericValue(record.Primary_Care_HPSA_Area_Designations) || 0;
    state.Primary_Care_HPSA_Area_Designations += designations;
    if (designations > 0) {
      state.Designated_Counties++;
      const score = numericValue(record.Primary_Care_Max_HPSA_Score);
      if (score !== null && (state.Primary_Care_Max_HPSA_Score === null || score > state.Primary_Care_Max_HPSA_Score)) {
        state.Primary_Care_Max_HPSA_Score = score;
      }
    }
  }
  return states;
}

function primaryCareCompositeColor(level, properties, hpsaRecord) {
  const key = summaryAreaKey(level, properties);
  const diabetes = level === "tract"
    ? lookupTractValue("diabetes", key)
    : diabetesSummaryRows[level].get(key);
  const svi = level === "tract"
    ? lookupTractValue("svi", key)
    : sviSummaryRows[level].get(key);
  const diabetesValue = level === "tract" ? diabetes && diabetes.value : diabetes && diabetes.prevalence;
  const diabetesIntensity = diabetesValue === null || diabetesValue === undefined
    ? null
    : Math.max(0, Math.min(1, diabetesValue / diabetesMaximums[level]));
  const sviIntensity = svi ? Math.max(0, Math.min(1, svi.value)) : null;
  const hpsaScore = primaryCareHpsaScore(level, hpsaRecord);
  if (hpsaScore === null) return null;
  const hpsaIntensity = Math.max(0, Math.min(1, hpsaScore / HPSA_SCORE_MAX));

  if (checked.diabetes && checked.svi && diabetesIntensity !== null && sviIntensity !== null) {
    return compositeHealthColor([diabetesIntensity, sviIntensity, hpsaIntensity], ALL_LAYERS_COLOR_LOW, ALL_LAYERS_COLOR_HIGH);
  }
  if (checked.diabetes && diabetesIntensity !== null) {
    return compositeHealthColor([diabetesIntensity, hpsaIntensity], DIABETES_HPSA_COLOR_LOW, DIABETES_HPSA_COLOR_HIGH);
  }
  if (checked.svi && sviIntensity !== null) {
    return compositeHealthColor([sviIntensity, hpsaIntensity], SVI_HPSA_COLOR_LOW, SVI_HPSA_COLOR_HIGH);
  }
  return null;
}

function compositeHealthColor(intensities, low, high) {
  const scaled = intensities.map((intensity) => Math.pow(intensity, 0.78));
  const combined = Math.pow(scaled.reduce((product, intensity) => product * intensity, 1), 1 / scaled.length);
  return scaleHealthColor(combined, 1, low, high);
}

function shortageScoreColor(score) {
  const intensity = (score - HPSA_SCORE_MIN) / (HPSA_SCORE_MAX - HPSA_SCORE_MIN);
  return scaleColor(intensity, 1, HPSA_SCORE_COLOR_LOW, HPSA_SCORE_COLOR_HIGH);
}

function arcgisBboxParams(bounds, fields, returnGeometry) {
  return {
    where: "1=1",
    geometry: `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: fields,
    returnGeometry: String(returnGeometry),
    outSR: "4326",
    f: "geojson"
  };
}

async function fetchJson(url, signal) {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Data source returned HTTP ${response.status}.`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.message || "The public data service reported an error.");
  return data;
}

function redrawTracts() {
  if (!visibleTracts || !visibleTracts.features) {
    diabetesPolygons.clearLayers();
    sviPolygons.clearLayers();
    if (map.getZoom() >= TRACT_MIN_ZOOM) shortagePolygons.clearLayers();
    return;
  }
  for (const key of ["diabetes", "svi"]) {
    const collection = {
      type: "FeatureCollection",
      features: visibleTracts.features.filter((feature) => {
        const geoid = normalizeGeoid(feature.properties && feature.properties.GEOID);
        return key === "diabetes" || lookupTractValue(key, geoid) !== null;
      })
    };
    const target = key === "diabetes" ? diabetesPolygons : sviPolygons;
    target.clearLayers();
    if (checked[key]) target.addData(collection);
  }
  redrawShortageTracts();
}

function tractColorStyle(key, feature) {
  const geoid = normalizeGeoid(feature.properties && feature.properties.GEOID);
  const record = lookupTractValue(key, geoid);
  if (!record) {
    if (key === "diabetes" && diabetesRowsByTract.size) {
      return { color: "transparent", weight: 0, fillColor: missingDiabetesPattern, fillOpacity: 1 };
    }
    return { fillOpacity: 0, weight: 0 };
  }
  if (key === "svi" && checked.diabetes && lookupTractValue("diabetes", geoid)) {
    return { fillOpacity: 0, weight: 0 };
  }
  const hpsa = checked.shortage && shortageTractRecords.get(geoid);
  if (hpsa && hasPrimaryCareHpsa("tract", hpsa)) {
    const composite = primaryCareCompositeColor("tract", feature.properties || {}, hpsa);
    if (composite) return { color: composite, weight: 0, fillColor: composite, fillOpacity: 0.82 };
  }
  if (key === "diabetes" && checked.svi) {
    const svi = lookupTractValue("svi", geoid);
    if (svi) {
      const color = combinedHealthColor(record.value, diabetesMaximums.tract, svi.value);
      return { color, weight: 0, fillColor: color, fillOpacity: 0.8 };
    }
  }
  const color = key === "diabetes"
    ? scaleHealthColor(record.value, diabetesMaximum, DIABETES_COLOR_LOW, DIABETES_COLOR_HIGH)
    : scaleHealthColor(record.value, 1, SVI_COLOR_LOW, SVI_COLOR_HIGH);
  return { color, weight: 0, fillColor: color, fillOpacity: key === "diabetes" ? 0.62 : 0.5 };
}

function summaryColorStyle(level, feature) {
  const key = summaryAreaKey(level, feature.properties || {});
  const record = diabetesSummaryRows[level].get(key);
  const hpsa = level === "state"
    ? shortageStateRecords.get(key)
    : shortageCountyRecords.get(key);
  if (!record) return summaryHpsaStyle(level, feature, hpsa) || { fillOpacity: 0, weight: 0 };
  if (record.prevalence === null) {
    const shortageStyle = summaryHpsaStyle(level, feature, hpsa);
    if (shortageStyle) return shortageStyle;
    return { color: "#34473f", weight: level === "state" ? 1.2 : 1.05, opacity: 0.88, fillColor: missingDiabetesPattern, fillOpacity: 1 };
  }
  const svi = sviSummaryRows[level].get(key);
  const shortageStyle = summaryHpsaStyle(level, feature, hpsa);
  if (shortageStyle) return shortageStyle;
  const hasOverlap = checked.svi && svi;
  const color = hasOverlap
    ? combinedHealthColor(record.prevalence, diabetesMaximums[level], svi.value)
    : scaleHealthColor(record.prevalence, diabetesMaximums[level], DIABETES_COLOR_LOW, DIABETES_COLOR_HIGH);
  return { color: "#34473f", weight: level === "state" ? 1.2 : 1.05, opacity: 0.88, fillColor: color, fillOpacity: hasOverlap ? 0.8 : 0.64 };
}

function sviSummaryColorStyle(level, feature) {
  const key = summaryAreaKey(level, feature.properties || {});
  const record = sviSummaryRows[level].get(key);
  const hpsa = level === "state"
    ? shortageStateRecords.get(key)
    : shortageCountyRecords.get(key);
  const shortageStyle = summaryHpsaStyle(level, feature, hpsa);
  if (shortageStyle) return shortageStyle;
  if (!record) return { fillOpacity: 0, weight: 0 };
  const diabetes = diabetesSummaryRows[level].get(key);
  if (checked.diabetes && diabetes && diabetes.prevalence !== null) {
    return { fillOpacity: 0, weight: 0 };
  }
  const color = scaleHealthColor(record.value, 1, SVI_COLOR_LOW, SVI_COLOR_HIGH);
  return { color: "#34473f", weight: level === "state" ? 1.2 : 1.05, opacity: 0.88, fillColor: color, fillOpacity: 0.56 };
}

function summaryHpsaStyle(level, feature, record) {
  if (!checked.shortage || !record || !hasPrimaryCareHpsa(level, record)) return null;
  const color = primaryCareCompositeColor(level, feature.properties || {}, record);
  const score = primaryCareHpsaScore(level, record);
  return {
    color: "#34473f",
    weight: level === "state" ? 1.2 : 1.05,
    opacity: 0.88,
    fillColor: color || (score === null ? HPSA_SCORE_MISSING_COLOR : shortageScoreColor(score)),
    fillOpacity: 0.8
  };
}

function refreshOverviewStyles(level) {
  const diabetesLayer = level === "state" ? diabetesStatePolygons : diabetesCountyPolygons;
  const sviLayer = level === "state" ? sviStatePolygons : sviCountyPolygons;
  diabetesLayer.eachLayer((featureLayer) => featureLayer.setStyle(summaryColorStyle(level, featureLayer.feature)));
  sviLayer.eachLayer((featureLayer) => featureLayer.setStyle(sviSummaryColorStyle(level, featureLayer.feature)));
  if (level === "county") shortagePolygons.setStyle(shortageAreaStyle);
}

function combinedHealthColor(diabetesValue, diabetesMax, sviValue) {
  const diabetesIntensity = Math.pow(Math.max(0, Math.min(1, diabetesValue / diabetesMax)), 0.78);
  const sviIntensity = Math.pow(Math.max(0, Math.min(1, sviValue)), 0.78);
  const combinedIntensity = Math.sqrt(diabetesIntensity * sviIntensity);
  return scaleHealthColor(combinedIntensity, 1, OVERLAP_COLOR_LOW, OVERLAP_COLOR_HIGH);
}

function scaleHealthColor(value, maximum, low, high) {
  const intensity = Math.max(0, Math.min(1, value / maximum));
  return scaleColor(Math.pow(intensity, 0.78), 1, low, high);
}

function showAreaSummaryPopup(level, feature, layer) {
  const properties = feature.properties || {};
  const key = summaryAreaKey(level, properties);
  const diabetes = checked.diabetes ? diabetesSummaryRows[level].get(key) : null;
  const svi = checked.svi ? sviSummaryRows[level].get(key) : null;
  const title = properties.NAME || (level === "state"
    ? diabetes && diabetes.State || svi && svi.state
    : diabetes && `${diabetes.County}, ${diabetes.State}` || svi && `${svi.county}, ${svi.state}`);
  const lines = [`<div class="popup-title">${escapeHTML(title || (level === "state" ? "State summary" : "County summary"))}</div>`];
  if (checked.diabetes) {
    lines.push(`<div class="popup-section-title">Diabetes burden</div>`);
    if (diabetes) {
      lines.push(`<div><span class="popup-label">Adult diabetes prevalence (weighted):</span> ${diabetes.prevalence === null ? "Not reported" : `${diabetes.prevalence.toFixed(2)}%`}</div>`);
      const population = numericValue(diabetes.Total_Population);
      const adults = numericValue(diabetes.Adult_Population_18plus);
      const estimatedAdults = numericValue(diabetes.Est_Adults_With_Diabetes);
      const tractsWithData = numericValue(diabetes.Tracts_With_Data);
      const tractCount = numericValue(diabetes.Num_Tracts);
      const maximumTract = numericValue(diabetes.Max_Tract_Prevalence_Pct);
      if (population !== null) lines.push(`<div><span class="popup-label">Total population:</span> ${tractFormatter.format(population)}</div>`);
      if (adults !== null) lines.push(`<div><span class="popup-label">Adults (18+):</span> ${tractFormatter.format(adults)}</div>`);
      if (estimatedAdults !== null) lines.push(`<div><span class="popup-label">Estimated adults with diabetes:</span> ${tractFormatter.format(estimatedAdults)}</div>`);
      if (tractsWithData !== null && tractCount !== null) {
        lines.push(`<div><span class="popup-label">Tracts with data:</span> ${tractFormatter.format(tractsWithData)} of ${tractFormatter.format(tractCount)}</div>`);
      }
      if (maximumTract !== null) lines.push(`<div><span class="popup-label">Highest tract estimate:</span> ${maximumTract.toFixed(1)}%</div>`);
      lines.push(`<div class="popup-note">Derived from tract estimates, weighted by adult population; not an official CDC PLACES ${level} estimate.</div>`);
    } else {
      lines.push(`<div>Diabetes summary is not available for this area.</div>`);
    }
  }
  if (checked.svi) {
    lines.push(`<div class="popup-section-title">Social vulnerability (SVI)</div>`);
    if (svi) {
      lines.push(`<div><span class="popup-label">${level === "state" ? "Unweighted average county SVI:" : "Overall SVI percentile:"}</span> ${svi.value.toFixed(4)}</div>`);
      if (level === "state") {
        lines.push(`<div><span class="popup-label">Counties with scores:</span> ${tractFormatter.format(svi.count)}</div>`);
        if (svi.populationWeightedValue !== null) {
          lines.push(`<div><span class="popup-label">Population-weighted mean county score:</span> ${svi.populationWeightedValue.toFixed(4)}</div>`);
        }
        lines.push(`<div class="popup-note">CDC/ATSDR 2022 county percentiles. The unweighted county mean is not an official state SVI score.</div>`);
      } else {
        if (svi.population !== null) lines.push(`<div><span class="popup-label">Population:</span> ${tractFormatter.format(svi.population)}</div>`);
        lines.push(`<div class="popup-note">CDC/ATSDR 2022 SVI · ACS 2018–2022.</div>`);
      }
    } else {
      lines.push(`<div>SVI summary is not available for this area.</div>`);
    }
  }
  if (checked.shortage) {
    const hpsa = level === "state" ? shortageStateRecords.get(key) : shortageCountyRecords.get(key);
    lines.push(`<div class="popup-section-title">Primary-care HPSA</div>`);
    if (!hpsa) {
      lines.push(`<div>HPSA data is still loading, unavailable, or not reported for this area.</div>`);
    } else {
      const designations = numericValue(hpsa.Primary_Care_HPSA_Area_Designations) || 0;
      const score = primaryCareHpsaScore(level, hpsa);
      if (level === "state") {
        lines.push(`<div><span class="popup-label">Counties with primary-care HPSA designations:</span> ${tractFormatter.format(hpsa.Designated_Counties || 0)}</div>`);
        lines.push(`<div><span class="popup-label">Primary-care HPSA designations:</span> ${tractFormatter.format(designations)}</div>`);
        lines.push(`<div><span class="popup-label">Highest county HPSA score:</span> ${score === null ? "Not reported" : score}</div>`);
        lines.push(`<div class="popup-note">Aggregated from county records in the supplied HRSA workbook snapshot.</div>`);
      } else {
        lines.push(`<div><span class="popup-label">Primary-care HPSA designations:</span> ${tractFormatter.format(designations)}</div>`);
        lines.push(`<div><span class="popup-label">Maximum primary-care HPSA score:</span> ${score === null ? "Not reported" : score}</div>`);
      }
    }
  }
  layer.bindPopup(lines.join("")).openPopup();
}

function createMissingDataPattern() {
  const tile = document.createElement("canvas");
  tile.width = 14;
  tile.height = 14;
  const context = tile.getContext("2d");
  context.fillStyle = "rgba(255, 249, 239, 0.78)";
  context.fillRect(0, 0, tile.width, tile.height);
  context.strokeStyle = "rgba(148, 106, 75, 0.55)";
  context.lineWidth = 0.8;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(14, 14);
  context.stroke();
  return context.createPattern(tile, "repeat");
}

function lookupTractValue(key, geoid) {
  if (!geoid) return null;
  const imported = custom[key];
  if (imported && imported.kind === "tract") {
    const selected = document.getElementById(`field-${key}`).value;
    const record = imported.tracts.get(geoid);
    if (record && selected && numericValue(record[selected]) !== null) return { value: numericValue(record[selected]), custom: true };
  }
  const value = dataByTract[key].get(geoid);
  return value ? { value: value.value, custom: false, ...value } : null;
}

function showTractPopup(feature, layer) {
  const props = feature.properties || {};
  const geoid = normalizeGeoid(props.GEOID);
  const lines = [
    `<div class="popup-title">${escapeHTML(props.NAME || "Census tract")}</div>`,
    `<div><span class="popup-label">Tract GEOID:</span> ${escapeHTML(geoid || "Not available")}</div>`
  ];
  if (checked.diabetes) {
    const diabetes = lookupTractValue("diabetes", geoid);
    if (diabetes) {
      const record = diabetes.record || {};
      const low = numericValue(record.Diabetes_95CI_Low);
      const high = numericValue(record.Diabetes_95CI_High);
      const interval = low !== null && high !== null
        ? ` <span class="popup-label">95% CI ${low.toFixed(1)}–${high.toFixed(1)}%</span>`
        : diabetes.interval ? ` <span class="popup-label">95% CI ${escapeHTML(diabetes.interval)}</span>` : "";
      lines.push(`<div><span class="popup-label">Diabetes prevalence:</span> ${diabetes.value.toFixed(1)}%${interval}${diabetes.custom ? " · uploaded" : ""}</div>`);
      if (record.State || record.County) lines.push(`<div><span class="popup-label">Area:</span> ${escapeHTML([record.County, record.State].filter(Boolean).join(", "))}</div>`);
      if (numericValue(record.Total_Population) !== null) lines.push(`<div><span class="popup-label">Total population:</span> ${tractFormatter.format(Number(record.Total_Population))}</div>`);
      if (numericValue(record.Adult_Population_18plus) !== null) lines.push(`<div><span class="popup-label">Adult population (18+):</span> ${tractFormatter.format(Number(record.Adult_Population_18plus))}</div>`);
      if (numericValue(record.Est_Adults_With_Diabetes) !== null) lines.push(`<div><span class="popup-label">Estimated adults with diabetes:</span> ${tractFormatter.format(Number(record.Est_Adults_With_Diabetes))}</div>`);
      const uninsured = numericValue(record["No_Health_Insurance_Pct_(ACCESS2)"]);
      if (uninsured !== null) lines.push(`<div><span class="popup-label">No health insurance (ACCESS2):</span> ${uninsured.toFixed(1)}%</div>`);
    } else if (diabetesRowsByTract.has(geoid)) {
      lines.push(`<div><span class="popup-label">Diabetes prevalence:</span> Not reported in the supplied CSV</div>`);
    } else {
      lines.push(`<div><span class="popup-label">Diabetes prevalence:</span> No matching tract GEOID in the supplied CSV</div>`);
    }
  }
  if (checked.svi) {
    const svi = lookupTractValue("svi", geoid);
    if (svi) {
      lines.push(`<div><span class="popup-label">Overall SVI percentile:</span> ${svi.value.toFixed(3)}${svi.custom ? " · uploaded" : ""}</div>`);
    } else {
      lines.push(`<div><span class="popup-label">Overall SVI percentile:</span> ${sviTractsLoaded ? "Not reported for this tract" : "Data is still loading or unavailable"}</div>`);
    }
  }
  if (checked.shortage) {
    const shortage = shortageTractRecords.get(geoid);
    lines.push(`<div class="popup-section-title">Primary-care HPSA</div>`);
    if (!shortage) {
      lines.push(`<div>HPSA data is still loading, unavailable, or not reported for this tract.</div>`);
    } else if (isDesignated(shortage.Primary_Care_HPSA)) {
      lines.push(`<div><span class="popup-label">Primary-care HPSA:</span> Designated</div>`);
      lines.push(`<div><span class="popup-label">Primary-care HPSA score:</span> ${escapeHTML(shortage.Primary_Care_HPSA_Score || "Not reported")}</div>`);
    } else {
      lines.push(`<div>Not flagged for primary-care HPSA in the supplied workbook.</div>`);
    }
  }
  const info = [props.STATE, props.GEOID].filter(Boolean).join(" · ");
  if (info) lines.push(`<div><span class="popup-label">Census TIGERweb:</span> ${escapeHTML(info)}</div>`);
  layer.bindPopup(lines.join("")).openPopup();
}

function bindPointPopup(feature, layer, defaultTitle) {
  const maxHeight = Math.max(180, Math.min(420, map.getSize().y - 48));
  layer.bindPopup(pointPopup(feature.properties, defaultTitle), { autoPan: true, maxWidth: 360, maxHeight });
}

function pointPopup(properties, defaultTitle) {
  const fields = properties || {};
  const preferred = ["Facility_Name", "SITE_NM", "NAME", "name", "Clinic", "clinic", "Facility", "facility", "HpsNM", "HPSA Name"];
  const titleField = preferred.find((key) => fields[key] !== undefined && String(fields[key]).trim());
  const title = titleField ? fields[titleField] : defaultTitle;
  const labels = {
    Facility_Name: "Practice location",
    Location_ID: "Location ID",
    Address: "Street address",
    City: "City",
    State: "State",
    ZIP: "ZIP code",
    Latitude: "Latitude",
    Longitude: "Longitude",
    Ophthalmologists: "Ophthalmologists",
    Optometrists: "Optometrists",
    Total_Eye_Care_Providers: "Total eye-care providers",
    Facility_Category: "Facility category",
    Coordinate_Method: "Coordinate method",
    Diabetic_Eye_Screening_Offered: "Diabetic eye screening offered",
    AI_Screening_Offered: "AI screening offered",
    Data_Year: "Source and retrieval date",
    Source_Link: "Source dataset",
    SITE_NM: "Center",
    SITE_ADDRESS: "Street address",
    SITE_CITY: "City",
    SITE_STATE_ABBR: "State",
    SITE_ZIP_CD: "ZIP code",
    SITE_PHONE_NUM: "Phone",
    SITE_URL: "Website",
    HCC_OPER_DESC: "Operating status",
    HRSA_GRANT_PROG_DESC: "HRSA program"
  };
  const rows = Object.entries(fields).filter(([key, value]) => key !== titleField && value !== null && value !== undefined && String(value).trim() && !key.startsWith("_"));
  const content = rows.map(([key, value]) => {
    const formattedValue = /DT$/i.test(key) && Number.isFinite(Number(value)) && Number(value) > 10000000000
      ? new Date(Number(value)).toISOString().slice(0, 10)
      : value;
    return `<div><span class="popup-label">${escapeHTML(labels[key] || key)}:</span> ${escapeHTML(formattedValue)}</div>`;
  }).join("");
  return `<div class="popup-title">${escapeHTML(title)}</div>${content}`;
}

function showMapMessage(message) {
  if (map._messageControl) map.removeControl(map._messageControl);
  map._messageControl = L.control({ position: "topright" });
  map._messageControl.onAdd = () => {
    const div = L.DomUtil.create("div", "map-message");
    div.innerHTML = message;
    L.DomEvent.disableClickPropagation(div);
    return div;
  };
  map._messageControl.addTo(map);
  window.setTimeout(() => {
    if (map._messageControl) {
      map.removeControl(map._messageControl);
      map._messageControl = null;
    }
  }, 7000);
}

async function handleUpload(key, event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const status = document.getElementById(`upload-status-${key}`);
  status.textContent = `Reading ${file.name}…`;
  try {
    const text = await file.text();
    const uploaded = file.name.toLowerCase().endsWith(".csv") ? parseCsvUpload(text, key) : parseGeoJsonUpload(text, key);
    custom[key] = uploaded;
    status.textContent = `${file.name} · ${uploaded.count} features/tracts · local only`;
    const field = document.getElementById(`field-${key}`);
    if (field && uploaded.kind === "tract") {
      field.replaceChildren(...uploaded.numericFields.map((name) => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        return option;
      }));
      const preferredField = preferredUploadField(key, uploaded.numericFields);
      field.value = preferredField || (uploaded.numericFields.length === 1 ? uploaded.numericFields[0] : "");
      field.hidden = uploaded.numericFields.length === 0;
      const label = field.previousElementSibling;
      if (label) label.hidden = uploaded.numericFields.length === 0;
    }
    if (uploaded.kind === "tract" && key === "diabetes") {
      updateDiabetesScale();
      const field = document.getElementById("field-diabetes");
      const selectionNote = field && field.value ? "" : " · select the prevalence field";
      status.textContent = `${file.name} · ${uploaded.count} tracts${selectionNote} · local only`;
      setLayerStatus(key, `${uploaded.count} uploaded tracts · matched GEOIDs override CDC`);
    }
    if (uploaded.kind === "points" && key === "hrsa") setLayerStatus(key, "Uploaded locations + HRSA service");
    if (uploaded.kind === "points" && key === "eye") setLayerStatus(key, "CMS NPPES or user-supplied locations");
    if (uploaded.kind === "areas" && key === "shortage") setLayerStatus(key, "Uploaded areas + HRSA HPSA");
    syncLayers();
    redrawTracts();
    redrawCustom();
  } catch (error) {
    status.textContent = `Upload not applied: ${error.message}`;
  } finally {
    event.target.value = "";
  }
}

function parseCsvUpload(text, layerKey) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("CSV needs a header row and at least one data row.");
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  if (!headers.length || headers.some((header) => !header)) throw new Error("CSV column names cannot be blank.");
  const records = rows.slice(1).filter((row) => row.some((value) => value.trim())).map((row) => Object.fromEntries(headers.map((header, index) => [header, (row[index] || "").trim()])));
  if (!records.length) throw new Error("CSV contains no data rows.");
  const geoidColumn = findColumn(headers, ["geoid", "tractgeoid", "tractfips", "fips", "census_tract", "censustract"]);
  const latColumn = findColumn(headers, ["latitude", "lat", "y"]);
  const lonColumn = findColumn(headers, ["longitude", "lon", "lng", "long", "x"]);
  if (geoidColumn) {
    if (!["diabetes", "svi", "shortage"].includes(layerKey)) throw new Error("Tract-linked CSV is supported for diabetes, SVI, and shortage-area layers. Use latitude/longitude for location layers.");
    const numericFields = headers.filter((header) => header !== geoidColumn && header !== latColumn && header !== lonColumn && records.some((record) => numericValue(record[header]) !== null));
    const tracts = new Map();
    for (const record of records) {
      const geoid = normalizeGeoid(record[geoidColumn]);
      if (geoid) tracts.set(geoid, record);
    }
    if (!tracts.size) throw new Error("No valid 11-digit census tract GEOIDs found.");
    if (!numericFields.length && layerKey !== "shortage") throw new Error("No numeric data columns found for tract shading.");
    return { kind: "tract", count: tracts.size, tracts, numericFields };
  }
  if (!latColumn || !lonColumn) throw new Error("CSV needs a GEOID/TRACTFIPS column or latitude and longitude columns.");
  if (["diabetes", "svi"].includes(layerKey)) throw new Error("Diabetes and SVI uploads must be linked by tract GEOID.");
  const features = [];
  for (const record of records) {
    const lat = numericValue(record[latColumn]);
    const lon = numericValue(record[lonColumn]);
    if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: record });
  }
  if (!features.length) throw new Error("No rows have valid latitude and longitude values.");
  return { kind: "points", count: features.length, features };
}

function parseGeoJsonUpload(text, layerKey) {
  let geojson;
  try {
    geojson = JSON.parse(text);
  } catch {
    throw new Error("File is not valid JSON or GeoJSON.");
  }
  const features = geojson.type === "FeatureCollection" ? geojson.features : geojson.type === "Feature" ? [geojson] : [];
  if (!Array.isArray(features) || !features.length || features.some((feature) => !feature || feature.type !== "Feature" || !feature.geometry)) {
    throw new Error("Upload a GeoJSON Feature or non-empty FeatureCollection.");
  }
  if (["diabetes", "svi"].includes(layerKey)) {
    const firstProperties = features[0].properties || {};
    const geoidColumn = findColumn(Object.keys(firstProperties), ["geoid", "tractgeoid", "tractfips", "fips", "census_tract", "censustract"]);
    if (!geoidColumn) throw new Error("Diabetes and SVI GeoJSON must have a GEOID property on each feature.");
    const numericFields = Object.keys(firstProperties).filter((field) => field !== geoidColumn && features.some((feature) => numericValue((feature.properties || {})[field]) !== null));
    const tracts = new Map();
    for (const feature of features) {
      const props = feature.properties || {};
      const geoidField = findColumn(Object.keys(props), ["geoid", "tractgeoid", "tractfips", "fips", "census_tract", "censustract"]);
      const geoid = normalizeGeoid(geoidField && props[geoidField]);
      if (geoid) tracts.set(geoid, props);
    }
    if (!tracts.size) throw new Error("No valid 11-digit census tract GEOIDs found.");
    if (!numericFields.length) throw new Error("No numeric tract data fields found.");
    return { kind: "tract", count: tracts.size, tracts, numericFields };
  }
  const geometryTypes = new Set(features.map((feature) => feature.geometry.type));
  const hasPoints = [...geometryTypes].every((type) => type === "Point" || type === "MultiPoint");
  const hasAreas = [...geometryTypes].every((type) => type === "Polygon" || type === "MultiPolygon");
  if (hasPoints) {
    if (["diabetes", "svi"].includes(layerKey)) throw new Error("Diabetes and SVI GeoJSON must have tract-linked properties; use a CSV with a GEOID column.");
    return { kind: "points", count: features.length, features: geojson.type === "FeatureCollection" ? geojson : { type: "FeatureCollection", features } };
  }
  if (hasAreas) {
    if (["hrsa", "eye"].includes(layerKey)) throw new Error("Location layers accept point GeoJSON or a CSV with latitude and longitude.");
    return { kind: "areas", count: features.length, features: geojson.type === "FeatureCollection" ? geojson : { type: "FeatureCollection", features } };
  }
  throw new Error("GeoJSON features must all be points or all be polygons.");
}

function redrawCustom() {
  for (const key of layerKeys) redrawCustomPolygons(key);
}

function redrawCustomPolygons(key) {
  const group = customGroups[key];
  group.clearLayers();
  const imported = custom[key];
  if (!checked[key] || !imported) return;
  if (imported.kind === "points") {
    const layer = L.geoJSON(imported.features, {
      pointToLayer: (_feature, latlng) => key === "hrsa"
        ? L.marker(latlng, { icon: hrsaMarkerIcon, pane: CARE_LOCATION_PANE })
        : L.circleMarker(latlng, { pane: CARE_LOCATION_PANE, radius: 4, color: "#fff", weight: 1, fillColor: "#198754", fillOpacity: 0.95 }),
      onEachFeature: (feature, child) => bindPointPopup(feature, child, key === "eye" ? "Eye-care location" : "Uploaded HRSA location")
    });
    group.addLayer(layer);
  } else if (imported.kind === "areas") {
    const layer = L.geoJSON(imported.features, {
      style: (feature) => customAreaStyle(key, feature),
      onEachFeature: (feature, child) => child.bindPopup(pointPopup(feature.properties, "Uploaded area"))
    });
    group.addLayer(layer);
  } else if (imported.kind === "tract" && key === "shortage" && visibleTracts) {
    const features = visibleTracts.features.filter((feature) => imported.tracts.has(normalizeGeoid(feature.properties && feature.properties.GEOID)));
    const layer = L.geoJSON({ type: "FeatureCollection", features }, {
      style: (feature) => customAreaStyle(key, imported.tracts.get(normalizeGeoid(feature.properties && feature.properties.GEOID))),
      interactive: false
    });
    group.addLayer(layer);
  }
}

function customAreaStyle(key, feature) {
  const selected = document.getElementById(`field-${key}`);
  const field = selected && selected.value;
  const value = field && numericValue((feature.properties || {})[field]);
  const color = value === null ? "#df8390" : scaleColor(value, 1, "#fae5a3", "#9d3e58");
  return { color: "#a84d60", weight: 1, fillColor: color, fillOpacity: 0.42 };
}

function scaleColor(value, maximum, low, high) {
  const t = Math.max(0, Math.min(1, value / maximum));
  const parse = (hex) => hex.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16));
  const a = parse(low);
  const b = parse(high);
  const channels = a.map((channel, index) => Math.round(channel + (b[index] - channel) * t));
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function normalizeGeoid(value) {
  if (value === null || value === undefined) return null;
  const digits = String(value).trim().replace(/\.0$/, "").replace(/\D/g, "");
  if (digits.length === 11) return digits;
  if (digits.length === 10) return `0${digits}`;
  return null;
}

function numericValue(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const parsed = Number(String(value).replace(/,/g, "").replace(/%$/, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function findColumn(headers, candidates) {
  const lookup = new Map(headers.map((header) => [header.toLowerCase().replace(/[\s_-]/g, ""), header]));
  for (const candidate of candidates) {
    const found = lookup.get(candidate.toLowerCase().replace(/[\s_-]/g, ""));
    if (found) return found;
  }
  return null;
}

function preferredUploadField(layerKey, fields) {
  const patterns = layerKey === "diabetes"
    ? [/diabet.*(prev|prevalence|rate|percent|pct)/i, /(prev|prevalence|rate|percent|pct).*diabet/i, /^diabetes$/i]
    : layerKey === "svi"
      ? [/rpl_themes/i, /social.?vulnerab|(^|[_\s])svi([_\s]|$)/i]
      : [/hpsa.*score/i, /shortage/i, /score/i];
  for (const pattern of patterns) {
    const match = fields.find((field) => pattern.test(field));
    if (match) return match;
  }
  return null;
}

function updateDiabetesScale() {
  let stateMaximum = 0;
  let countyMaximum = 0;
  let tractMaximum = 0;
  const imported = custom.diabetes;
  const diabetesField = document.getElementById("field-diabetes");
  const selectedField = diabetesField ? diabetesField.value : "";
  for (const [geoid, sourceRecord] of dataByTract.diabetes) {
    const uploadedRecord = imported && imported.kind === "tract" && selectedField ? imported.tracts.get(geoid) : null;
    const value = uploadedRecord ? numericValue(uploadedRecord[selectedField]) : sourceRecord.value;
    if (value !== null && value >= 0) tractMaximum = Math.max(tractMaximum, value);
  }
  if (imported && imported.kind === "tract" && selectedField) {
    for (const record of imported.tracts.values()) {
      const value = numericValue(record[selectedField]);
      if (value !== null && value >= 0) tractMaximum = Math.max(tractMaximum, value);
    }
  }
  for (const record of diabetesSummaryRows.state.values()) {
    if (record.prevalence !== null) stateMaximum = Math.max(stateMaximum, record.prevalence);
    const maximumTract = numericValue(record.Max_Tract_Prevalence_Pct);
    if (maximumTract !== null) tractMaximum = Math.max(tractMaximum, maximumTract);
  }
  for (const record of diabetesSummaryRows.county.values()) {
    if (record.prevalence !== null) countyMaximum = Math.max(countyMaximum, record.prevalence);
    const maximumTract = numericValue(record.Max_Tract_Prevalence_Pct);
    if (maximumTract !== null) tractMaximum = Math.max(tractMaximum, maximumTract);
  }
  diabetesMaximums.state = stateMaximum || 1;
  diabetesMaximums.county = countyMaximum || 1;
  diabetesMaximums.tract = tractMaximum || 1;
  const level = diabetesOverviewLevel(map.getZoom());
  diabetesMaximum = diabetesMaximums[level];
  const range = document.getElementById("diabetes-range");
  range.textContent = diabetesMaximum > 1 ? `${diabetesMaximum.toFixed(1)}%` : "data max";
  document.getElementById("diabetes-scale-level").textContent = `${level}-level`;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"' && value.length === 0) quoted = true;
    else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else value += char;
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  if (value.length || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
