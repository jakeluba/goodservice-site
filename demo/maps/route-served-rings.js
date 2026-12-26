/* Which stops the working route serves and would drop (backlog A3 + the
   dropped-stop half of B1; DECISIONS.md 2026-11-30). Display only: nothing here changes which stops a route
   serves, its legality, bus choice, scoring or the simulation.

   The working route is, in this order: the draft (`drawing`), a moved drag's
   preview (`window.routeDragPreview`, maps/route-drag-edit.js), or the route
   lit from the routes panel (`emphasisedRouteId`). For it:
   - each stop it serves gets a thin solid ring in its colour, outside the
     stop's dashed pad, so the place colour stays readable;
   - a stop it passes without serving gets nothing, as on a transit map: a
     station without a tick is not a stop (owner, 2026-11-30);
   - during a drag preview, each stop the old route serves and the candidate
     does not gets a bold coral (--bad) cross over its pad, with a thick
     background halo, and the stop a title ("Route 2 would no longer stop
     at E1"). Coral is the refusals' colour: you lose this.
   Ring and cross differ in shape, so colour-blind mode needs nothing more.
   Nothing shows when no route is the working route.

   One <g> at the bottom of #mapDynamic (under buses and passengers; above
   the schematic stops, which live in a lower layer). renderMap can wipe
   #mapDynamic, so its wrapper re-attaches the group; it is rebuilt only when
   the rings change. Synced from setEmphasisedRoute (wrapped), renderMap
   (wrapped) and the drag overlay's rebuild (window.syncRouteServedRings). */
(function() {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const GAP = 4;           // ring outside the pad, in map units
  const CROSS = 8;         // half-size of the dropped stop's cross, in map units
  let group = null, shownKey = "", titled = [];

  function css() {
    if (document.getElementById("routeServedRingsCss")) return;
    const style = document.createElement("style");
    style.id = "routeServedRingsCss";
    style.textContent = [
      "#routeServedRings{pointer-events:none}",
      "#routeServedRings rect,#routeServedRings path{fill:none;stroke-width:2px;vector-effect:non-scaling-stroke}",
      "#routeServedRings path.stop-dropped-halo{stroke:var(--bg,#111310);stroke-width:10px;stroke-linecap:square}",
      "#routeServedRings path.stop-dropped{stroke:var(--bad,#f06e69);stroke-width:4px;stroke-linecap:square}",
    ].join("\n");
    document.head.appendChild(style);
  }

  function read(fn, fallback) { try { return fn(); } catch (err) { return fallback; } }
  function stopAt(t) { return read(function() { return STOP_TILE_TO_NAME[t[0] + "," + t[1]] || null; }, null); }
  function servedOn(tileSeq) {
    const out = new Set();
    (tileSeq || []).forEach(function(t) { const s = stopAt(t); if (s) out.add(s); });
    return out;
  }
  // The working route: {colour, number, served, dropped}, or null.
  function workingRoute() {
    const d = read(function() { return drawing; }, null);
    if (d && d.tileSeq) {
      const colour = typeof draftRouteColor === "function" ? draftRouteColor() : "#EAF2F5";
      const served = new Set(d.stopsVisited || servedOn(d.tileSeq));
      return { colour: colour, number: read(function() { return ROUTE_COLORS.indexOf(colour) + 1; }, 0),
        served: served, dropped: new Set() };
    }
    const preview = typeof window.routeDragPreview === "function" ? window.routeDragPreview() : null;
    if (preview && preview.route && preview.route.route) {
      const old = new Set(stopsOf(preview.route));
      const tiles = preview.candidate ? preview.candidate.tileSeq : preview.route.route.tileSeq;
      const served = preview.candidate ? servedOn(tiles) : old;
      const dropped = new Set();
      old.forEach(function(s) { if (!served.has(s)) dropped.add(s); });
      return { colour: preview.route.color, number: number(preview.route), served: served, dropped: dropped };
    }
    const id = read(function() { return emphasisedRouteId; }, null);
    if (id === null || id === undefined) return null;
    const r = read(function() { return routes.find(function(x) { return x.id === id; }); }, null);
    if (!r || !r.route || r.visible === false) return null;
    const served = new Set(stopsOf(r));
    return { colour: r.color, number: number(r), served: served, dropped: new Set() };
  }
  function stopsOf(r) {
    return read(function() { return stopsOn(r.route); }, null) || Array.from(servedOn(r.route.tileSeq));
  }
  function number(r) { return typeof routeNumberOf === "function" ? routeNumberOf(r) : 0; }
  // A stop is named by its place, with its direction when the route stops
  // at (or drops) another stop of that place too (stopPlaceLabel).
  function stopLabel(id, among) { return typeof stopPlaceLabel === "function" ? read(function() { return stopPlaceLabel(id, among); }, id) : id; }

  // The pad drawStopNode draws (same sizes), grown by GAP on every side.
  function ringRect(nodeId) {
    const fp = read(function() { return stopFootprintRect(nodeId); }, null);
    if (!fp) return null;
    const orient = read(function() { return stopOrientation(nodeId); }, "h");
    const long = Math.min(VEHICLE_LENGTH + 8, 2 * TILE - 8), short = VEHICLE_WIDTH + 8;
    const w = (orient === "h" ? long : short) + 2 * GAP, h = (orient === "h" ? short : long) + 2 * GAP;
    return { x: fp.cx - w / 2, y: fp.cy - h / 2, w: w, h: h };
  }
  function el(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach(function(k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function ring(g, nodeId, colour, text) {
    const b = ringRect(nodeId);
    if (!b) return;
    const rect = el("rect", { "class": "ring-served", x: b.x.toFixed(1), y: b.y.toFixed(1), width: b.w.toFixed(1),
      height: b.h.toFixed(1), rx: "6", "data-stop": nodeId, stroke: colour });
    const title = el("title", {});
    title.textContent = text;
    rect.appendChild(title);
    g.appendChild(rect);
  }
  // A bold cross over the stop's pad, on a thick halo so it reads over
  // place colours, roads and route lines alike.
  function cross(g, nodeId) {
    const fp = read(function() { return stopFootprintRect(nodeId); }, null);
    if (!fp) return;
    const f = function(n) { return n.toFixed(1); };
    const d = "M" + f(fp.cx - CROSS) + " " + f(fp.cy - CROSS) + "L" + f(fp.cx + CROSS) + " " + f(fp.cy + CROSS) +
      "M" + f(fp.cx + CROSS) + " " + f(fp.cy - CROSS) + "L" + f(fp.cx - CROSS) + " " + f(fp.cy + CROSS);
    g.appendChild(el("path", { "class": "stop-dropped-halo", d: d, "data-stop": nodeId }));
    g.appendChild(el("path", { "class": "stop-dropped", d: d, "data-stop": nodeId }));
  }

  function layer() {
    const dyn = document.getElementById("mapDynamic");
    if (!dyn) return null;
    if (!group) { group = document.createElementNS(NS, "g"); group.id = "routeServedRings"; }
    // First child: under buses, passengers and the other feedback layers.
    if (group.parentNode !== dyn || dyn.firstChild !== group) dyn.insertBefore(group, dyn.firstChild);
    return group;
  }

  // A title on the stop itself (drawStopNode's group in #map), where the
  // pointer can reach it; the ring layer takes no pointer events.
  function clearTitles() {
    titled.forEach(function(t) { if (t.parentNode) t.parentNode.removeChild(t); });
    titled = [];
  }
  function addTitles(texts) {
    clearTitles();
    const map = document.getElementById("map");
    if (!map || !map.querySelector) return;
    Object.keys(texts).forEach(function(nodeId) {
      const stop = map.querySelector('.stop-marker[data-stop="' + nodeId + '"]');
      if (!stop) return;
      const t = el("title", { "class": "route-served-title" });
      t.textContent = texts[nodeId];
      stop.insertBefore(t, stop.firstChild);
      titled.push(t);
    });
  }

  function sync() {
    const g = layer();
    if (!g) return;
    const w = workingRoute();
    const key = !w ? "" : [read(function() { return currentLevelIndex; }, ""), w.colour, w.number,
      Array.from(w.served).sort().join(","), Array.from(w.dropped).sort().join(",")].join("|");
    const titlesLost = titled.some(function(t) { return !t.isConnected; });
    if (key === shownKey && !titlesLost) return;
    const texts = {};
    if (w) {
      const name = w.number ? "Route " + w.number : "This route";
      const among = Array.from(w.served).concat(Array.from(w.dropped));
      w.dropped.forEach(function(s) { texts[s] = name + " would no longer stop at " + stopLabel(s, among); });
    }
    addTitles(texts);
    if (key === shownKey) return;
    shownKey = key;
    while (g.firstChild) g.removeChild(g.firstChild);
    if (!w) return;
    const name = w.number ? "Route " + w.number : "This route";
    const among = Array.from(w.served).concat(Array.from(w.dropped));
    w.served.forEach(function(s) { ring(g, s, w.colour, name + " stops at " + stopLabel(s, among)); });
    w.dropped.forEach(function(s) { cross(g, s); });
  }
  window.syncRouteServedRings = sync;

  window.addEventListener("load", function() {
    // After the other map modules have wrapped renderMap (they wrap it in a
    // load-time task too), so the rings are re-attached last.
    setTimeout(function() {
      if (typeof renderMap !== "function") return;
      css();
      const render = renderMap;
      renderMap = function() {
        const out = render.apply(this, arguments);
        sync();
        return out;
      };
      if (typeof setEmphasisedRoute === "function") {
        const emphasise = setEmphasisedRoute;
        window.setEmphasisedRoute = function() {
          const out = emphasise.apply(this, arguments);
          sync();
          return out;
        };
      }
      sync();
    }, 0);
  });
})();
