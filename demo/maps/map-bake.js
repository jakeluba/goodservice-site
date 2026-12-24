/* Baked static map scenery (tools/map-bake.cjs, docs/MAP_BAKE.md).

   The ground, water banks, lots, street details, vegetation, road markings,
   signs, crossings, buildings and trees of each map are drawn as a few WebP
   pictures instead of thousands of pattern-filled, masked SVG shapes. The
   route lines are drawn on top of the picture; stops, labels, vehicles and
   traffic lights stay live. Water is transparent in the picture: the static
   water path and the water animation are drawn live underneath it.

   A detail level (16-tile chunks) is shown when the map is drawn at more
   than OVERVIEW_MAX device pixels per tile, only the chunks in view plus
   a margin, so only those are decoded; the ground's overview picture is
   always underneath. Any setting the bake was not made with (roof pictures
   or trees switched off, the building debug view) draws the live scenery
   instead.

   Two more sets of pictures lie above the vehicles and under the traffic
   lights (DECISIONS.md 2026-12-10), each a group at the top of #mapDynamic:
   the map's shadows, solid and faded once as a group, so two shadows never
   add up and whatever drives under one is shaded; over them, drawn once
   more from one small picture, the tiles of buildings and trees that a
   vehicle can be on (a crown over a carriageway, a house at the top of its
   drive). A map baked before that has neither, and its ground pictures
   hold everything. */
(function() {
  "use strict";
  const data = window.cityMapBakeData, NS = "http://www.w3.org/2000/svg", VERSION = "bake-20261223a";
  const OVERVIEW_MAX = 20;
  // Detail pictures are shown this far beyond the view. A whole chunk of
  // margin kept up to 25 pictures of a set decoded on a phone.
  const MARGIN_TILES = 8;
  let disabled = false;
  try { disabled = localStorage.getItem("lineDispatchMapBake") === "off"; } catch (err) {}
  let shown = null, shownEntry = null, over = null;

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
      if (!e || !PERF.roofTexture || !PERF.trees) return null;
      if (DEBUG_BUILDING_OWNER) return null;
      if (GRID_BOUNDS.maxCol - GRID_BOUNDS.minCol + 1 !== e.tiles[0] || GRID_BOUNDS.maxRow - GRID_BOUNDS.minRow + 1 !== e.tiles[1]) return null;
      return Object.assign({ id: String(pick.mapId) }, e);
    } catch (err) { return null; }
  }
  // The pictures need none of the textures, so a map is drawn from them while
  // the core is still arriving, and also if it never arrives: only the live
  // traffic lights are missing then. Not with the pictures switched off for
  // the session (?textures=legacy).
  function entry() {
    const e = match(), s = window.cityTexturesStatus;
    return e && s && !s.off ? e : null;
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
      // The region's water colour, once, above the live water: the pictures
      // are transparent over water at both resolutions.
      if (e.water.tint) g.appendChild(el("path", { d: e.water.d, fill: e.water.tint[0], "fill-opacity": e.water.tint[1], stroke: "none", "data-city-water-tint": e.water.tint[2] }));
    }
    svg.appendChild(defs);
    svg.appendChild(g);
    const pictures = pictureSet(e, e.chunks, "overview", "d");
    pictures.setAttribute("class", "city-baked-scenery");
    // The browser may draw a piece of the map before a picture on it is
    // decoded, and draw it again after: until then the piece is the dark
    // backdrop. Not the overview: a piece waits for it, so every piece drawn
    // has at least the soft map, and a detail picture only sharpens it.
    pictures.firstChild.setAttribute("decoding", "sync");
    svg.appendChild(pictures);
    shown = pictures; shownEntry = e;
    if (waterPath && water) water.attach(svg, defs, g, waterPath);
    updateDetail();
    return true;
  }

  // One set of pictures: the overview, and the detail chunks without their
  // URLs (updateDetail gives a chunk its URL when it is first shown).
  function pictureSet(e, chunks, overview, prefix) {
    const T = TILE, C = data.chunkTiles, pictures = el("g", { "data-city-baked-map": e.id, "pointer-events": "none" });
    pictures.appendChild(el("image", { href: url(e.id, overview), x: 0, y: 0, width: e.tiles[0] * T, height: e.tiles[1] * T,
      preserveAspectRatio: "none", "data-city-baked": "overview" }));
    const detail = el("g", { "data-city-baked-detail": "" });
    chunks.forEach(function(c) {
      const w = Math.min(C, e.tiles[0] - c[0] * C), h = Math.min(C, e.tiles[1] - c[1] * C);
      const img = el("image", { x: c[0] * C * T, y: c[1] * C * T, width: w * T, height: h * T, preserveAspectRatio: "none",
        "data-city-baked": c[0] + "," + c[1], display: "none" });
      img.__bakeSrc = url(e.id, prefix + "-" + c[0] + "-" + c[1]);
      img.__bakeBox = { x: c[0] * C * T, y: c[1] * C * T, w: w * T, h: h * T };
      detail.appendChild(img);
    });
    pictures.appendChild(detail);
    return pictures;
  }

  // The two groups above the vehicles, inside #mapDynamic, which is drawn
  // again every frame anyway. Layers of their own, each the size of the
  // whole map, flickered on the test phone while it was panned and zoomed
  // (owner, 2026-12-10).
  function overGroups() {
    if (!over) over = { shadow: el("g", { id: "mapShadow", "pointer-events": "none" }),
      top: el("g", { id: "mapOver", "pointer-events": "none" }), map: "" };
    return over;
  }
  // After every full redraw of the map: the pictures of the map now drawn
  // from its bake, or none.
  function syncOver() {
    const e = shown && shown.isConnected ? shownEntry : null, id = e && (e.shadow || e.over) ? e.id : "";
    syncUnderlay(e);
    if (!id && !over) return;
    const groups = overGroups();
    if (groups.map !== id) {
      groups.map = id;
      groups.shadow.textContent = ""; groups.top.textContent = "";
      if (id && e.shadow) {
        groups.shadow.setAttribute("opacity", String(e.shadow.op));
        // First in the group, as large as the map and all but clear. The
        // browser keeps a faded group inside #mapDynamic's layer only while
        // what is in it is one compact piece; a few detail pictures and a
        // car's shadow far from them are not, and then the group, each such
        // shadow and every tile of #mapOver above it became layers of their
        // own: 25 layers for the map where there are 10, on a phone that has
        // memory for about ten screens of them (owner's test, 2026-12-14).
        groups.shadow.appendChild(el("rect", { x: 0, y: 0, width: e.tiles[0] * TILE, height: e.tiles[1] * TILE,
          fill: "#000", "fill-opacity": "0.004", "data-city-baked-cover": "" }));
        groups.shadow.appendChild(pictureSet(e, e.shadow.chunks, "overview-s", "s"));
      }
      cells = null;
      if (id && e.over) groups.top.appendChild(overTiles(e));
      if (!id) { groups.shadow.remove(); groups.top.remove(); }
      updateDetail();
    }
    // The routes may have changed with the redraw.
    pinRoutes();
    attachOver(document.getElementById("mapDynamic"));
  }
  // The tiles of what stands over a vehicle, each cut from the one picture
  // (tools/map-bake.cjs). A tile is drawn half a picture pixel larger all
  // round, into its repeated edge, so that two neighbours leave no seam.
  function overTiles(e) {
    const o = e.over, T = TILE, src = url(e.id, "over"), inner = o.px - 2 * o.pad, k = T / inner, lap = .5;
    const W = o.cols * o.px, H = Math.ceil(o.tiles.length / o.cols) * o.px, side = inner + 2 * lap;
    const g = el("g", { "data-city-baked-map": e.id, "data-city-baked-over": o.tiles.length });
    cells = new Map();
    o.tiles.forEach(function(t, i) {
      const ax = (i % o.cols) * o.px + o.pad - lap, ay = Math.floor(i / o.cols) * o.px + o.pad - lap;
      const cell = el("svg", { x: (t[0] * T - lap * k).toFixed(3), y: (t[1] * T - lap * k).toFixed(3), width: (side * k).toFixed(3), height: (side * k).toFixed(3),
        viewBox: ax + " " + ay + " " + side + " " + side, preserveAspectRatio: "none" });
      cell.appendChild(el("image", { href: src, x: 0, y: 0, width: W, height: H, preserveAspectRatio: "none" }));
      cells.set(t[0] + "," + t[1], { el: cell, g: g, until: 0, pinned: false });
    });
    pinRoutes();
    return g;
  }

  // A tile of #mapOver draws what the ground under it already shows; it
  // matters only where something lies between the two. Every vehicle (and
  // its shadow) does, and so do the route lines of #map. Painted every frame
  // with the vehicles, 1,222 tiles of map 16501 took 15 fps to 22 at a 4x
  // slower processor when left out (2026-12-16), so a tile is shown only
  // near a route, or while a vehicle is near (cover(), from
  // maps/vehicle-shadows.js), and for HOLD_MS after.
  let cells = null, sweeping = false;
  const HOLD_MS = 1500, REACH = 2;
  // Out of the document while hidden: left in with display none, they still
  // cost about half of what they cost drawn (16501, 2026-12-16).
  function show(c, on) { if (on) { if (!c.el.parentNode) c.g.appendChild(c.el); } else if (c.el.parentNode) c.el.remove(); }
  function pinRoutes() {
    if (!cells) return;
    const near = new Set(), add = function(seq) {
      (seq || []).forEach(function(p) { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near.add((+p[0] + dx) + "," + (+p[1] + dy)); });
    };
    // Without the shadow group no vehicle reports where it is (maps/vehicle-shadows.js).
    if (!over || !over.shadow.firstChild) { cells.forEach(function(c) { c.pinned = true; show(c, true); }); return; }
    try {
      (typeof routes !== "undefined" ? routes : []).forEach(function(r) { if (r && r.route) add(r.route.tileSeq); });
      (typeof RETIRING_ROUTES !== "undefined" ? RETIRING_ROUTES : []).forEach(function(r) { if (r && r.route) add(r.route.tileSeq); });
      if (typeof drawing !== "undefined" && drawing) add(drawing.tileSeq);
    } catch (err) { cells.forEach(function(c) { c.pinned = true; show(c, true); }); return; }
    const now = performance.now();
    cells.forEach(function(c, key) { c.pinned = near.has(key); show(c, c.pinned || c.until > now); });
  }
  function sweep() {
    sweeping = false;
    if (!cells) return;
    const now = performance.now();
    let held = false;
    cells.forEach(function(c) { if (c.pinned || !c.until) return; if (c.until > now) held = true; else { c.until = 0; show(c, false); } });
    if (held) { sweeping = true; requestAnimationFrame(sweep); }
  }
  // A vehicle's middle at x, y (map units) this frame.
  function cover(x, y) {
    if (!cells) return;
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE), until = performance.now() + HOLD_MS;
    for (let dx = -REACH; dx <= REACH; dx++) for (let dy = -REACH; dy <= REACH; dy++) {
      const c = cells.get((tx + dx) + "," + (ty + dy));
      if (!c) continue;
      c.until = until;
      if (!c.pinned) show(c, true);
    }
    if (!sweeping) { sweeping = true; requestAnimationFrame(sweep); }
  }
  // Under every layer of the map: its overview once more, as one plain
  // picture that the compositor moves with them. The map's layers are drawn
  // piece by piece as the camera reaches them; a piece that was late showed
  // the backdrop through the map for a moment on a phone (owner,
  // 2026-12-13). This picture is whole from the start, so a late piece shows
  // the map, soft. Only while the layers are a stage moved by a transform
  // (maps/map-view-controls.js); it is clear over water like the pictures.
  let under = null;
  // CSS pixels to a tile at which the underlay is laid out, once.
  const UNDER_PX = 7;
  function syncUnderlay(e) {
    const wrap = document.getElementById("mapWrap");
    if (!e || !wrap) { if (under) under.remove(); return; }
    if (!under) {
      under = document.createElement("img");
      under.id = "mapUnderlay"; under.alt = ""; under.setAttribute("aria-hidden", "true");
      under.decoding = "sync";
      under.style.cssText = "position:absolute;left:0;top:0;max-width:none;pointer-events:none;will-change:transform;display:none";
    }
    const src = url(e.id, "overview");
    if (under.getAttribute("src") !== src) under.setAttribute("src", src);
    under.__tiles = e.tiles;
    // First in the wrap: over the animated water (z-index -1), under #map.
    if (under.parentNode !== wrap || wrap.firstChild !== under) wrap.insertBefore(under, wrap.firstChild);
    placeUnderlay();
  }
  function placeUnderlay() {
    if (!under || !under.isConnected) return;
    const wrap = under.parentNode, svg = document.getElementById("map"), style = under.style;
    const box = (svg && svg.getAttribute("viewBox") || "").split(/\s+/).map(Number), width = svg ? parseFloat(svg.style.width) : NaN;
    if (!wrap.classList.contains("map-stage") || box.length !== 4 || !box.every(Number.isFinite) || !(width > 0)) {
      if (style.display !== "none") { style.display = "none"; under.__placed = null; }
      return;
    }
    // The stage shows `box` over `width` CSS pixels from the wrap's corner,
    // then every layer takes the same transform about that corner. The
    // picture keeps one size for good and is put in its place by its
    // transform alone, so the compositor never draws it again: sized to the
    // stage, each redraw of a zoom drew it again too, and until that was done
    // the backdrop showed where the map's own layers were late as well
    // (owner's phone, 2026-12-14: on a quick zoom out with a car in view).
    const k = width / box[2], left = -box[0] * k, top = -box[1] * k;
    // What was last written: read back, a style comes in another spelling.
    const last = under.__placed || (under.__placed = {});
    const set = function(name, value) { if (last[name] !== value) { last[name] = value; style[name] = value; } };
    set("width", under.__tiles[0] * UNDER_PX + "px"); set("height", under.__tiles[1] * UNDER_PX + "px");
    set("transformOrigin", "0 0");
    set("transform", (svg.style.transform || "") + " translate(" + left.toFixed(2) + "px," + top.toFixed(2) + "px) scale(" + (TILE * k / UNDER_PX).toFixed(5) + ")");
    set("display", "block");
  }

  // The game's dynamic layer is emptied on a redraw and puts its groups back
  // itself (ensureDynamicSimulationLayers, every frame): ours go after the
  // vehicles and passengers.
  function attachOver(parent) {
    if (!over || !over.map || !parent || over.top.parentNode === parent) return;
    parent.appendChild(over.shadow);
    parent.appendChild(over.top);
  }

  // A chunk is shown once it is decoded. Shown at once, the frames drawn
  // before its picture was ready left it out, and on a phone the map blinked
  // where it was to be (owner, 2026-12-13); until then the overview is there.
  function load(img) {
    const ready = function() { img.__bakeReady = true; if (img.isConnected) updateDetail(); };
    // A picture that cannot be decoded is never shown: the overview stays.
    const failed = function() { img.__bakeFailed = true; if (img.isConnected) updateDetail(); };
    // Where an SVG image cannot be asked to decode (older WebViews), it is
    // ready when it has loaded, not when it was asked for (review of #460).
    if (typeof img.decode !== "function") {
      img.addEventListener("load", ready, { once: true });
      img.addEventListener("error", failed, { once: true });
      img.setAttribute("href", img.__bakeSrc);
      return;
    }
    img.setAttribute("href", img.__bakeSrc);
    img.decode().then(ready, failed);
  }

  // Detail chunks in view (plus MARGIN_TILES around it) when zoomed in far
  // enough; none in the overview. A chunk gets its URL the first time it is
  // shown, so the overview is all a session loads until it zooms in.
  function updateDetail() {
    placeUnderlay();
    if (!shown || !shown.isConnected) return;
    const scale = typeof window.mapScreenScale === "function" ? window.mapScreenScale() : NaN;
    const devicePxPerTile = scale * TILE * (window.devicePixelRatio || 1);
    const box = (typeof window.mapViewBox === "function" && window.mapViewBox() || "").split(/\s+/).map(Number);
    const zoomedIn = Number.isFinite(devicePxPerTile) && devicePxPerTile > OVERVIEW_MAX;
    const margin = MARGIN_TILES * TILE, view = box.length === 4 && box.every(Number.isFinite);
    // Hard pixels like the ground's detail pictures when zoomed in; smooth
    // over the smooth overview picture.
    if (over) over.top.style.imageRendering = zoomedIn ? "pixelated" : "auto";
    // The shadows' overview is not under their detail pictures: those are
    // clear where no shadow lies, so the coarse one showed around every edge.
    // So the two are swapped together, and only once every detail picture
    // in view is decoded: hidden at the zoom alone, the shadows were gone
    // from a place until its picture came, and for good where one failed
    // (review of #460).
    const wide = over && over.shadow.querySelector('image[data-city-baked="overview"]');
    const shadowDetail = over && over.shadow.querySelector("[data-city-baked-detail]");
    const sets = [shown.querySelector("[data-city-baked-detail]")];
    if (over) [over.shadow, over.top].forEach(function(group) { const d = group.querySelector("[data-city-baked-detail]"); if (d) sets.push(d); });
    const wanted = function(img) {
      const b = img.__bakeBox;
      return zoomedIn && (!view || (b.x < box[0] + box[2] + margin && b.x + b.w > box[0] - margin &&
        b.y < box[1] + box[3] + margin && b.y + b.h > box[1] - margin));
    };
    sets.forEach(function(detail) {
      const images = Array.prototype.slice.call(detail.children), inView = images.filter(wanted);
      inView.forEach(function(img) { if (!img.hasAttribute("href")) load(img); });
      const together = detail === shadowDetail, all = inView.length > 0 && inView.every(function(img) { return img.__bakeReady; });
      images.forEach(function(img) {
        const display = inView.indexOf(img) >= 0 && img.__bakeReady && (!together || all) ? "inline" : "none";
        if (img.getAttribute("display") !== display) img.setAttribute("display", display);
      });
      if (together && wide) {
        const display = zoomedIn && all ? "none" : "inline";
        if (wide.getAttribute("display") !== display) wide.setAttribute("display", display);
      }
    });
    if (wide && !shadowDetail && wide.getAttribute("display") !== "inline") wide.setAttribute("display", "inline");
  }
  window.addEventListener("mapcamerachange", updateDetail);
  window.addEventListener("resize", updateDetail);

  window.cityMapBake = {
    entry: entry,
    // true: this map is drawn from its pictures; false: live; undefined: no level yet.
    applies: function() { const e = match(); return e === undefined ? undefined : !!e; },
    drawGround: drawGround,
    update: updateDetail,
    syncOver: syncOver,
    attachOver: attachOver,
    // A vehicle at x, y (map units) this frame: the tiles over it are shown.
    cover: cover,
    // After the routes are drawn again: the tiles over them stay drawn.
    pinRoutes: pinRoutes,
    // The group of shadows over the vehicles, while it is shown (maps/vehicle-shadows.js).
    shadowGroup: function() { return over && over.map && over.shadow.parentNode && over.shadow.firstChild ? over.shadow : null; },
    disable: function() { disabled = true; },
    inspect: function() {
      const e = entry(), d = shown && shown.isConnected ? shown.querySelectorAll('[data-city-baked-detail] image[display="inline"]').length : 0;
      const layer = function(svg) { return svg ? svg.querySelectorAll('[data-city-baked-detail] image[display="inline"]').length : 0; };
      return { available: !!data, active: !!(shown && shown.isConnected), map: e && e.id, detailChunksShown: d,
        overMap: over ? over.map : "", shadowChunksShown: layer(over && over.shadow),
        overShown: over ? over.top.querySelectorAll("svg").length : 0, overTiles: cells ? cells.size : 0,
        underlay: !!(under && under.isConnected && under.style.display === "block") };
    },
  };
})();
