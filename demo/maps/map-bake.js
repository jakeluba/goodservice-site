/* Baked static map scenery (tools/map-bake.cjs, docs/MAP_BAKE.md).

   The ground, water banks, lots, street details, vegetation, road markings,
   signs, crossings, buildings and trees of each map are drawn as a few WebP
   pictures instead of thousands of pattern-filled, masked SVG shapes. The
   route lines are drawn on top of the picture; stops, labels, vehicles and
   traffic lights stay live. Water is transparent in the picture: the static
   water path and the water animation are drawn live underneath it.

   A detail level (16-tile chunks) is shown when the map is drawn at more
   than OVERVIEW_MAX device pixels per tile, only the chunks in view plus
   one of margin, so only those are decoded; the overview picture is always
   underneath. Any setting the bake was not made with (a texture switch off,
   the schematic view, the building debug view) draws the live scenery
   instead. */
(function() {
  "use strict";
  const data = window.cityMapBakeData, NS = "http://www.w3.org/2000/svg", VERSION = "bake-20261201a";
  const OVERVIEW_MAX = 20;
  let disabled = false;
  try { disabled = localStorage.getItem("lineDispatchMapBake") === "off"; } catch (err) {}
  let shown = null;

  function el(name, attrs) {
    const n = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function(k) { n.setAttribute(k, String(attrs[k])); });
    return n;
  }
  // The current map's bake if its pictures would match what is asked for,
  // whether or not the textures are loaded; undefined before a level is loaded.
  function match() {
    let pick;
    try { pick = sessionLevelPicks[currentLevelIndex]; } catch (err) {}
    if (!pick) return undefined;
    if (!data || disabled) return null;
    try {
      const e = data.maps[String(pick.mapId)];
      if (!e || !PERF.groundTexture || !PERF.roofTexture || !PERF.trees) return null;
      if (DEBUG_BUILDING_OWNER) return null;
      if (window.schematicModeEnabled && window.schematicModeEnabled()) return null;
      if (GRID_BOUNDS.maxCol - GRID_BOUNDS.minCol + 1 !== e.tiles[0] || GRID_BOUNDS.maxRow - GRID_BOUNDS.minRow + 1 !== e.tiles[1]) return null;
      return Object.assign({ id: String(pick.mapId) }, e);
    } catch (err) { return null; }
  }
  // The pictures need none of the textures, so a map is drawn from them while
  // the core is still arriving: the first map never shows the plain drawing.
  function entry() {
    const e = match(), s = window.cityTexturesStatus;
    return e && s && !s.unavailable ? e : null;
  }
  function url(id, file) { return data.base + id + "/" + file + data.ext + "?v=" + VERSION; }

  // Draws the backdrop-to-picture part of the map: the live static water (and
  // its animation underneath the map) and the baked pictures.
  function drawGround(svg, e) {
    const water = window.cityWaterAnimation;
    if (water) water.detach(svg);
    const defs = el("defs"), g = el("g", { "class": "city-baked-ground", "pointer-events": "none" });
    let waterPath = null;
    if (e.water) {
      const doc = new DOMParser().parseFromString('<svg xmlns="' + NS + '">' + e.water.pattern + "</svg>", "image/svg+xml");
      defs.appendChild(document.importNode(doc.documentElement.firstElementChild, true));
      waterPath = el("path", { d: e.water.d, fill: "url(#city-water-field)", stroke: "none" });
      g.appendChild(waterPath);
    }
    svg.appendChild(defs);
    svg.appendChild(g);
    const T = TILE, C = data.chunkTiles, pictures = el("g", { "class": "city-baked-scenery", "data-city-baked-map": e.id, "pointer-events": "none" });
    pictures.appendChild(el("image", { href: url(e.id, "overview"), x: 0, y: 0, width: e.tiles[0] * T, height: e.tiles[1] * T,
      preserveAspectRatio: "none", "data-city-baked": "overview" }));
    const detail = el("g", { "data-city-baked-detail": "" });
    e.chunks.forEach(function(c) {
      const w = Math.min(C, e.tiles[0] - c[0] * C), h = Math.min(C, e.tiles[1] - c[1] * C);
      const img = el("image", { x: c[0] * C * T, y: c[1] * C * T, width: w * T, height: h * T, preserveAspectRatio: "none",
        "data-city-baked": c[0] + "," + c[1], display: "none" });
      img.__bakeSrc = url(e.id, "d-" + c[0] + "-" + c[1]);
      img.__bakeBox = { x: c[0] * C * T, y: c[1] * C * T, w: w * T, h: h * T };
      detail.appendChild(img);
    });
    pictures.appendChild(detail);
    svg.appendChild(pictures);
    shown = pictures;
    if (waterPath && water) water.attach(svg, defs, g, waterPath);
    updateDetail();
    return true;
  }

  // Detail chunks in view (plus one chunk of margin) when zoomed in far
  // enough; none in the overview. A chunk gets its URL the first time it is
  // shown, so the overview is all a session loads until it zooms in.
  function updateDetail() {
    if (!shown || !shown.isConnected) return;
    const scale = typeof window.mapScreenScale === "function" ? window.mapScreenScale() : NaN;
    const devicePxPerTile = scale * TILE * (window.devicePixelRatio || 1);
    const box = (typeof window.mapViewBox === "function" && window.mapViewBox() || "").split(/\s+/).map(Number);
    const zoomedIn = Number.isFinite(devicePxPerTile) && devicePxPerTile > OVERVIEW_MAX;
    const margin = data.chunkTiles * TILE, view = box.length === 4 && box.every(Number.isFinite);
    const detail = shown.querySelector("[data-city-baked-detail]");
    Array.prototype.forEach.call(detail.children, function(img) {
      const b = img.__bakeBox;
      const inView = zoomedIn && (!view || (b.x < box[0] + box[2] + margin && b.x + b.w > box[0] - margin &&
        b.y < box[1] + box[3] + margin && b.y + b.h > box[1] - margin));
      if (inView && !img.hasAttribute("href")) img.setAttribute("href", img.__bakeSrc);
      const display = inView ? "inline" : "none";
      if (img.getAttribute("display") !== display) img.setAttribute("display", display);
    });
  }
  window.addEventListener("mapcamerachange", updateDetail);
  window.addEventListener("resize", updateDetail);

  window.cityMapBake = {
    entry: entry,
    // true: this map is drawn from its pictures; false: live; undefined: no level yet.
    applies: function() { const e = match(); return e === undefined ? undefined : !!e; },
    drawGround: drawGround,
    update: updateDetail,
    disable: function() { disabled = true; },
    inspect: function() {
      const e = entry(), d = shown && shown.isConnected ? shown.querySelectorAll('[data-city-baked-detail] image[display="inline"]').length : 0;
      return { available: !!data, active: !!(shown && shown.isConnected), map: e && e.id, detailChunksShown: d };
    },
  };
})();
