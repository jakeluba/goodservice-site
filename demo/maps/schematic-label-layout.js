/* Map label placement, in both views. Visual-only: no gameplay or scoring
   state.

   Since 2026-12-25 the realistic view is laid out too (owner: the clock or a
   bubble should not hide under a map label, and the labels' placing looked
   unaesthetic). There the things to keep clear of are the realistic stop
   markers, route lines, waiting crowds and traffic lights; in both views
   also the layover clocks and the patience bubbles, which count like text
   (ICON_WEIGHT). Each label keeps two moves, one per view (data-label-moved,
   data-schematic-moved), and the zoom blend draws the mix of the two at its
   t. Clocks and bubbles come and go in play: a label is placed again when
   one does, once things have rested (SETTLE_MS). A bubble moves over its
   crowd as passengers jump, so while a stop has one its whole crowd, and
   room above it, is kept clear, and the labels do not follow every jump.

   In schematic view the bright objects -- route lines, stop markers, the
   waiting-passenger queue beside each stop, and the labels -- must not cover
   one another (owner, 2026-11-23). Buses may cover stops; they move, so they
   are not obstacles. Each stop code (M1) and place name (Main) is moved, by a
   translate on its own <text> in #mapLabels (maps/map-labels.js), to the
   nearest spot that touches nothing bright, or covers it only slightly
   (SLIGHT_COVER), and stays on screen. Labels never go far and are never
   hidden (owner, 2026-11-24): with no such spot within reach, a label takes
   the one that covers least. Stop codes are placed first, each beside its own
   marker, then place names, near where they were drawn.

   Positions are worked out in screen pixels, because map text is sized in
   screen pixels: they are redone when the map is redrawn, when the view is
   switched, and once a zoom or pan has come to rest (SETTLE_MS). Other text
   (layover badges) is not moved, and counts as an obstacle. */
(function() {
  "use strict";

  const GAP_PX = 2;              // clearance between a label and anything else
  const ROUTE_HALF_PX = 3.5;     // half the schematic casing (7px)
  const ROUTE_SAMPLE_PX = 3;     // spacing of the points sampled along a route
  const QUEUE_RESERVED = 8;      // waiting passengers whose places stay clear
  const PLACE_RINGS = 2;         // how far a place name may move, in label heights
  const STOP_REACH = 1;          // how far a stop code may move from its marker, in label heights
  const TEXT_WEIGHT = 4;         // covering a label counts this many times its area
  const SLIGHT_COVER = 0.15;     // share of a label's area it may cover and still count as clear
  const CELL_PX = 24;            // spatial index cell
  const SETTLE_MS = 150;         // a zoom or pan at rest this long is redone
  const ICON_WEIGHT = TEXT_WEIGHT; // covering a layover clock or a patience bubble
  const BUBBLE_ROOM = 1.6;       // map-text sizes kept clear above a crowd with a bubble
  const CROWD_PAD = 0.5;         // map-text sizes round a realistic crowd (the figures stand taller than their dots)

  const BOARD_LINE_WEIGHT = 0.8;  // a departure board over a route line or a light
  const BOARD_ORDER = 0.015;      // a later side must cover this share of the board less
  const BOARD_EDGE_PX = 6;        // from the map's edge and the panels

  window.addEventListener("load", function() {
    // After map-labels.js, schematic-mode.js and passenger-stop-layout.js.
    setTimeout(function() { setTimeout(function() { setTimeout(init, 0); }, 0); }, 0);
  });

  function init() {
    const wrap = document.getElementById("mapWrap");
    const layer = document.getElementById("mapLabels");
    const overlay = document.getElementById("mapSchematicTransit");
    const dyn = document.getElementById("mapDynamic");
    if (!wrap || !layer || !overlay) return;

    let queued = false, lastKey = "";
    // Each label keeps its realistic move and its schematic move whole; the
    // zoom blend draws the mix of the two at its t (0 in the realistic view).
    function schematic() { return wrap.classList.contains("zoom-blend"); }
    function blendFactor() {
      return schematic() && typeof window.zoomBlendT === "function" ? Number(window.zoomBlendT()) || 0 : 0;
    }
    function drawMove(text) {
      const k = blendFactor(), d = text.dataset;
      const dx = (Number(d.lbDx) || 0) * (1 - k) + (Number(d.zbDx) || 0) * k;
      const dy = (Number(d.lbDy) || 0) * (1 - k) + (Number(d.zbDy) || 0) * k;
      if (Math.abs(dx) < 0.005 && Math.abs(dy) < 0.005) text.removeAttribute("transform");
      else text.setAttribute("transform", "translate(" + dx.toFixed(2) + "," + dy.toFixed(2) + ")");
    }
    const MOVED = "text[data-schematic-moved],text[data-label-moved]";
    window.schematicLabelBlend = function() {
      layer.querySelectorAll(MOVED).forEach(drawMove);
    };

    function movable(text) {
      return text.classList.contains("place-centre-label") ||
        (text.classList.contains("node-label") && !!stopOf(text));
    }
    // The stop a stop code belongs to: its lifted holder remembers the
    // stop-marker group it came from.
    function stopOf(text) {
      const origin = text.parentNode && text.parentNode.__labelOrigin;
      return origin && origin.classList && origin.classList.contains("stop-marker") ? origin : null;
    }

    function forget(t, which) {
      const d = t.dataset;
      if (which !== "label") { delete d.zbDx; delete d.zbDy; t.removeAttribute("data-schematic-moved"); }
      if (which !== "schematic") { delete d.lbDx; delete d.lbDy; t.removeAttribute("data-label-moved"); }
    }
    function reset() {
      layer.querySelectorAll(MOVED).forEach(function(t) { forget(t); t.removeAttribute("transform"); });
    }

    // ---- Obstacles, in screen pixels -------------------------------------
    function Index() { this.cells = new Map(); this.items = []; }
    // weight: how bad covering it is. Text over text is unreadable; text
    // over a line or a marker still reads.
    Index.prototype.add = function(r, weight) {
      r = { x0:r.x0, y0:r.y0, x1:r.x1, y1:r.y1, weight:weight || 1 };
      const id = this.items.push(r) - 1;
      for (let cx = Math.floor(r.x0 / CELL_PX); cx <= Math.floor(r.x1 / CELL_PX); cx++) {
        for (let cy = Math.floor(r.y0 / CELL_PX); cy <= Math.floor(r.y1 / CELL_PX); cy++) {
          const k = cx + "," + cy;
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, list = []);
          list.push(id);
        }
      }
    };
    // Area of r covered by indexed rectangles (overlaps counted per item).
    Index.prototype.cover = function(r) {
      const seen = new Set();
      let area = 0;
      for (let cx = Math.floor(r.x0 / CELL_PX); cx <= Math.floor(r.x1 / CELL_PX); cx++) {
        for (let cy = Math.floor(r.y0 / CELL_PX); cy <= Math.floor(r.y1 / CELL_PX); cy++) {
          const list = this.cells.get(cx + "," + cy);
          if (!list) continue;
          for (const id of list) {
            if (seen.has(id)) continue;
            seen.add(id);
            const o = this.items[id];
            const w = Math.min(r.x1, o.x1) - Math.max(r.x0, o.x0);
            const h = Math.min(r.y1, o.y1) - Math.max(r.y0, o.y0);
            if (w > 0 && h > 0) area += w * h * o.weight;
          }
        }
      }
      return area;
    };

    function screenRect(el) {
      const b = el.getBoundingClientRect();
      return b.width > 0 || b.height > 0 ? { x0:b.left, y0:b.top, x1:b.right, y1:b.bottom } : null;
    }

    // The route lines are paths of straight runs (L) and rounded turns (A).
    // Read as a polyline through their ends, each turn also through the corner
    // it rounds, so the band covers the arc whichever side it bulges to.
    // (getPointAtLength along every route cost most of a second on a
    // throttled phone.)
    function routePolyline(d) {
      const tokens = String(d || "").match(/[MLA]|-?[\d.]+(?:e-?\d+)?/gi) || [];
      const pts = [];
      let i = 0;
      while (i < tokens.length) {
        const cmd = tokens[i++].toUpperCase();
        const n = cmd === "A" ? 7 : 2;
        const args = tokens.slice(i, i + n).map(Number);
        i += n;
        if (args.length < n || args.some(function(v) { return !Number.isFinite(v); })) break;
        const end = [args[n - 2], args[n - 1]];
        if (cmd === "A" && pts.length >= 2) {
          const a = pts[pts.length - 2], b = pts[pts.length - 1];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          pts.push([b[0] + (b[0] - a[0]) / len * args[0], b[1] + (b[1] - a[1]) / len * args[0]]);
          pts.push(end, b, end);  // and back along the chord
        } else {
          pts.push(end);
        }
      }
      return pts;
    }

    function addRoutes(index) {
      overlay.querySelectorAll(".schematic-route-casing").forEach(function(path) {
        const ctm = path.getScreenCTM();
        if (!ctm) return;
        const pts = routePolyline(path.getAttribute("d")).map(function(p) {
          return [ctm.a * p[0] + ctm.c * p[1] + ctm.e, ctm.b * p[0] + ctm.d * p[1] + ctm.f];
        });
        // Squares half a casing wide every few pixels: together a band as
        // wide as the casing, which is all the index has to know.
        // The casing follows the schematic size factor (maps/schematic-mode.js).
        const casing = parseFloat(getComputedStyle(path).strokeWidth);
        const half = (casing > 0 ? casing / 2 : ROUTE_HALF_PX) + ROUTE_SAMPLE_PX / 2;
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1], b = pts[k];
          const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / ROUTE_SAMPLE_PX));
          for (let t = 0; t <= steps; t++) {
            const x = a[0] + (b[0] - a[0]) * t / steps, y = a[1] + (b[1] - a[1]) * t / steps;
            index.add({ x0:x - half, y0:y - half, x1:x + half, y1:y + half });
          }
        }
      });
    }


    // The realistic route lines: <line> segments, or the rounded paths that
    // replace them (maps/index.js). Only what is near the screen.
    function addRealRoutes(index, view) {
      const near = view && grow(view, 40);
      document.querySelectorAll("#map .route-line").forEach(function(el) {
        if (el.classList.contains("route-draft-line") || getComputedStyle(el).display === "none") return;
        const ctm = el.getScreenCTM();
        if (!ctm) return;
        let pts;
        if (el.tagName.toLowerCase() === "line") {
          pts = [[+el.getAttribute("x1"), +el.getAttribute("y1")], [+el.getAttribute("x2"), +el.getAttribute("y2")]];
        } else pts = routePolyline(el.getAttribute("d"));
        pts = pts.map(function(p) { return [ctm.a * p[0] + ctm.c * p[1] + ctm.e, ctm.b * p[0] + ctm.d * p[1] + ctm.f]; });
        const half = (parseFloat(getComputedStyle(el).strokeWidth) || 2.5) * Math.hypot(ctm.a, ctm.b) / 2 + ROUTE_SAMPLE_PX / 2;
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1], b = pts[k];
          if (near && (Math.max(a[0], b[0]) < near.x0 || Math.min(a[0], b[0]) > near.x1 ||
                       Math.max(a[1], b[1]) < near.y0 || Math.min(a[1], b[1]) > near.y1)) continue;
          const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / ROUTE_SAMPLE_PX));
          for (let t = 0; t <= steps; t++) {
            const x = a[0] + (b[0] - a[0]) * t / steps, y = a[1] + (b[1] - a[1]) * t / steps;
            index.add({ x0:x - half, y0:y - half, x1:x + half, y1:y + half });
          }
        }
      });
    }
    // Map-text size on screen (the clocks and bubbles are sized from it).
    function textPx() {
      const v = dyn && parseFloat(dyn.style.getPropertyValue("--map-text-user-size"));
      const ctm = dyn && dyn.getScreenCTM();
      return v > 0 && ctm ? v * Math.hypot(ctm.a, ctm.b) : 12;
    }
    // A stop's waiting crowd on screen: the schematic queue, or in the
    // realistic view its first QUEUE_RESERVED waiting dots (hidden under the
    // figures, but where they stand) with room for the figures.
    function crowdRect(id, ctm, px) {
      if (schematic()) {
        let b = null;
        try { if (isStop(id)) b = window.waitingQueueBounds(id, QUEUE_RESERVED); } catch (_) {}
        if (!b) return null;
        const a = { x:ctm.a * b.x0 + ctm.c * b.y0 + ctm.e, y:ctm.b * b.x0 + ctm.d * b.y0 + ctm.f };
        const c = { x:ctm.a * b.x1 + ctm.c * b.y1 + ctm.e, y:ctm.b * b.x1 + ctm.d * b.y1 + ctm.f };
        return { x0:Math.min(a.x, c.x), y0:Math.min(a.y, c.y), x1:Math.max(a.x, c.x), y1:Math.max(a.y, c.y) };
      }
      const g = window.__travelerGroup;
      if (!g) return null;
      let r = null;
      g.querySelectorAll('circle.waiting-passenger-dot[data-stop-id="' + id + '"]').forEach(function(d) {
        if (Number(d.dataset.waitingIndex || 0) >= QUEUE_RESERVED) return;
        const x = +d.getAttribute("cx"), y = +d.getAttribute("cy"), rad = +d.getAttribute("r") || 0;
        const sx = ctm.a * x + ctm.c * y + ctm.e, sy = ctm.b * x + ctm.d * y + ctm.f, sr = rad * Math.hypot(ctm.a, ctm.b);
        const q = { x0:sx - sr, y0:sy - sr, x1:sx + sr, y1:sy + sr };
        r = r ? { x0:Math.min(r.x0, q.x0), y0:Math.min(r.y0, q.y0), x1:Math.max(r.x1, q.x1), y1:Math.max(r.y1, q.y1) } : q;
      });
      return r && grow(r, CROWD_PAD * px);
    }
    function bubbleStops() {
      return Array.from(document.querySelectorAll("#passengerPatience .patience-cue")).map(function(c) { return c.getAttribute("data-stop"); });
    }
    function addCrowdsAndIcons(index) {
      const ctm = dyn && dyn.getScreenCTM();
      if (!ctm) return;
      const px = textPx(), bubbles = new Set(bubbleStops());
      Object.keys(GRID_NODES || {}).forEach(function(id) {
        const r = crowdRect(id, ctm, px);
        if (r) index.add(r);
        // A stop with a bubble: its crowd and the room above it, wherever
        // the bubble goes as passengers jump.
        if (r && bubbles.has(id)) index.add({ x0:r.x0, y0:r.y0 - BUBBLE_ROOM * px, x1:r.x1, y1:r.y1 }, ICON_WEIGHT);
      });
      document.querySelectorAll("#passengerPatience .patience-cue, .layover-clock").forEach(function(el) {
        const r = screenRect(el);
        if (r) index.add(r, ICON_WEIGHT);
      });
    }
    function addLights(index) {
      if (!schematic() && window.__trafficLightGroup) {
        Array.from(window.__trafficLightGroup.children).forEach(function(el) {
          const r = screenRect(el);
          if (r) index.add(r);
        });
      }
    }

    // ---- Placement -------------------------------------------------------
    function grow(r, g) { return { x0:r.x0 - g, y0:r.y0 - g, x1:r.x1 + g, y1:r.y1 + g }; }
    function shifted(r, dx, dy) { return { x0:r.x0 + dx, y0:r.y0 + dy, x1:r.x1 + dx, y1:r.y1 + dy }; }

    // Candidate offsets (dx, dy) for a stop code beside its marker m, nearest
    // first: rings at a growing gap from the marker, each walked round from
    // the middle of the top, bottom, right and left sides to the corners.
    function stopCandidates(label, m) {
      const w = label.x1 - label.x0, h = label.y1 - label.y0;
      const lcx = (label.x0 + label.x1) / 2, lcy = (label.y0 + label.y1) / 2;
      const cx = (m.x0 + m.x1) / 2, cy = (m.y0 + m.y1) / 2;
      const out = [];
      for (let g = GAP_PX; g <= GAP_PX + STOP_REACH * h; g += h / 3) {
        const ax = (m.x1 - m.x0) / 2 + g + w / 2, ay = (m.y1 - m.y0) / 2 + g + h / 2;
        const spots = [[0, -ay], [0, ay], [ax, 0], [-ax, 0]];
        [0.5, 1].forEach(function(f) {
          spots.push([ax * f, -ay], [-ax * f, -ay], [ax * f, ay], [-ax * f, ay],
                     [ax, ay * f], [ax, -ay * f], [-ax, ay * f], [-ax, -ay * f]);
        });
        spots.forEach(function(sp) { out.push([cx + sp[0] - lcx, cy + sp[1] - lcy]); });
      }
      return out;
    }
    function gapBetween(a, b) {
      return Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
    }
    function placeCandidates(label) {
      const w = label.x1 - label.x0, h = label.y1 - label.y0;
      const out = [[0, 0]];
      for (let ring = 0.5; ring <= PLACE_RINGS; ring += 0.5) {
        const dy = ring * h, dx = ring * Math.max(h, w / 2);
        out.push([0, dy], [0, -dy], [dx, 0], [-dx, 0], [dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy]);
      }
      return out;
    }

    // The nearest candidate that covers at most a slight part of the label;
    // else the one that covers least (the nearest of equals). Candidates that
    // `reject` refuses count only when every one is refused.
    function choose(label, candidates, index, reject) {
      const slight = SLIGHT_COVER * (label.x1 - label.x0) * (label.y1 - label.y0);
      let best = null, bestCover = Infinity, fallback = null, fallbackCover = Infinity;
      for (const c of candidates) {
        const r = shifted(label, c[0], c[1]);
        const cover = index.cover(grow(r, GAP_PX));
        if (reject && reject(r)) {
          if (cover < fallbackCover) { fallback = c; fallbackCover = cover; }
          continue;
        }
        if (cover <= slight) return c;
        if (cover < bestCover) { best = c; bestCover = cover; }
      }
      return best || fallback || [0, 0];
    }

    // Keeps the move for the view it was worked out in; drawn afterwards.
    function moveText(text, c, ctm, inSchematic) {
      const dx = c[0], dy = c[1], which = inSchematic ? "schematic" : "label";
      forget(text, which);
      if ((!dx && !dy) || !ctm) return;
      // Screen delta to the holder's own units (no rotation in the map).
      if (inSchematic) { text.dataset.zbDx = String(dx / ctm.a); text.dataset.zbDy = String(dy / ctm.d); }
      else { text.dataset.lbDx = String(dx / ctm.a); text.dataset.lbDy = String(dy / ctm.d); }
      text.setAttribute(inSchematic ? "data-schematic-moved" : "data-label-moved", "");
    }

    function layout() {
      const startedAt = performance.now();
      try { place(); } finally { window.__schematicLabelLayoutMs = performance.now() - startedAt; }
    }
    // Only on screen: inside the map, and not under the HUD, the dock or an
    // open panel (the map's other children that are not map layers).
    function offScreen(view) {
      // A zero-size container (the dock on a wide screen) stands for its
      // positioned children.
      const chrome = [];
      (function collect(els, depth) {
        els.forEach(function(el) {
          // The ground's pictures and the schematic view's veil are divs, but of
          // the map: with them counted, everything lay under a panel.
          if (el.namespaceURI === "http://www.w3.org/2000/svg" || el.id === "mapUnderlay" || el.id === "mapZoomBlendVeil" || getComputedStyle(el).display === "none") return;
          const r = screenRect(el);
          if (r && r.x1 > r.x0 && r.y1 > r.y0) chrome.push(r);
          else if (depth < 3) collect(Array.from(el.children), depth + 1);
        });
      })(Array.from(wrap.children), 0);
      return function(r) {
        if (!view || r.x0 < view.x0 || r.y0 < view.y0 || r.x1 > view.x1 || r.y1 > view.y1) return true;
        return chrome.some(function(c) { return r.x0 < c.x1 && c.x0 < r.x1 && r.y0 < c.y1 && c.y0 < r.y1; });
      };
    }
    function markerRects(inSchematic) {
      return Array.from(inSchematic ? overlay.querySelectorAll(".schematic-stop") : document.querySelectorAll("#map .stop-marker rect:not(.node-hit)"))
        .map(screenRect).filter(Boolean);
    }

    // Where a departure board w by h goes (maps/timetable-overlay.js; owner,
    // 2026-12-27): beside its place's name, touching it, on the side where it
    // covers least of what the labels keep clear of. It is far larger than a
    // label and nearly always covers something, so stops, passengers, bubbles,
    // clocks, names and other open boards count most, and route lines and
    // lights little. `name` and the answer, the board's corner, are in screen
    // pixels; `inView` is false if no side was on screen.
    // `away`: the name is out of sight, and the board stays beside it there.
    window.mapBoardSpot = function(name, w, h, others, away) {
      const index = new Index(), inSchematic = schematic(), view = screenRect(wrap), outside = offScreen(view);
      if (inSchematic) addRoutes(index); else addRealRoutes(index, view);
      addLights(index);
      index.items.forEach(function(r) { r.weight = BOARD_LINE_WEIGHT; });
      const lines = index.items.length;
      addCrowdsAndIcons(index);
      markerRects(inSchematic).concat(others).forEach(function(r) { index.add(r); });
      if (!wrap.classList.contains("map-labels-off")) layer.querySelectorAll("text").forEach(function(t) { const r = screenRect(t); if (r) index.add(r); });
      index.items.forEach(function(r, i) { if (i >= lines) r.weight = TEXT_WEIGHT; });
      // Below, above, right, left; then slid along the name, end to end.
      const cx = (name.x0 + name.x1 - w) / 2, cy = (name.y0 + name.y1 - h) / 2;
      const ends = [name.x0, name.x1 - w], far = [name.x1 - w * 0.25, name.x0 - w * 0.75];
      const under = name.y1 + GAP_PX, over = name.y0 - GAP_PX - h, right = name.x1 + GAP_PX * 2, left = name.x0 - GAP_PX * 2 - w;
      const spots = [[cx, under], [cx, over], [right, cy], [left, cy]];
      ends.concat(far).forEach(function(x) { spots.push([x, under], [x, over]); });
      [name.y0, name.y1 - h].forEach(function(y) { spots.push([right, y], [left, y]); });
      let best = null;
      // A spot over the map's edge is moved in before it is judged, so that
      // one pushed over its own name loses to one beside it.
      const within = function(v, a, b) { return Math.max(a + BOARD_EDGE_PX, Math.min(v, b - BOARD_EDGE_PX)); };
      spots.forEach(function(c, i) {
        if (view && !away) c = [within(c[0], view.x0, view.x1 - w), within(c[1], view.y0, view.y1 - h)];
        const r = { x0:c[0], y0:c[1], x1:c[0] + w, y1:c[1] + h };
        const off = !away && outside(grow(r, BOARD_EDGE_PX - 1));
        const cost = (off ? 1e9 : 0) + index.cover(r) + i * BOARD_ORDER * w * h;
        if (!best || cost < best.cost) best = { x:r.x0, y:r.y0, inView:!off, cost:cost };
      });
      return best;
    };

    function place() {
      queued = false;
      if (wrap.classList.contains("map-labels-off")) { reset(); return; }
      const inSchematic = schematic();
      const texts = Array.from(layer.querySelectorAll("text"));
      // Measured where they were drawn.
      texts.forEach(function(t) { t.removeAttribute("transform"); });
      const index = new Index();
      const view = screenRect(wrap), outside = offScreen(view);
      if (inSchematic) addRoutes(index); else addRealRoutes(index, view);
      addCrowdsAndIcons(index);
      addLights(index);
      const markers = markerRects(inSchematic);
      markers.forEach(function(r) { index.add(r); });
      const stops = [], places = [], moves = [];
      texts.forEach(function(t) {
        const r = screenRect(t);
        if (!r) return;
        if (!movable(t)) { index.add(r, TEXT_WEIGHT); return; }
        (t.classList.contains("place-centre-label") ? places : stops).push({ text:t, rect:r });
      });
      // Every rectangle is read before any label moves: a read after a write
      // forces the browser to lay the map out again.
      stops.forEach(function(s) {
        const marker = stopOf(s.text).querySelector("rect:not(.node-hit)");
        s.marker = marker && screenRect(marker);
      });
      stops.forEach(function(s) {
        const m = s.marker;
        // A code nearer another stop's marker than its own would name the
        // wrong stop.
        const misleading = m && function(r) {
          if (outside(r)) return true;
          const own = gapBetween(r, m);
          return markers.some(function(o) {
            return Math.abs(o.x0 - m.x0) + Math.abs(o.y0 - m.y0) > 1 && gapBetween(r, o) < own;
          });
        };
        const c = m ? choose(s.rect, stopCandidates(s.rect, m), index, misleading) : [0, 0];
        moves.push([s.text, c]);
        index.add(shifted(s.rect, c[0], c[1]), TEXT_WEIGHT);
      });
      places.forEach(function(p) {
        const c = choose(p.rect, placeCandidates(p.rect), index, outside);
        moves.push([p.text, c]);
        index.add(shifted(p.rect, c[0], c[1]), TEXT_WEIGHT);
      });
      // Read every holder's scale, then write: one layout, not one per label.
      moves.forEach(function(mv) { mv.push(mv[0].parentNode.getScreenCTM()); });
      moves.forEach(function(mv) { moveText(mv[0], mv[1], mv[2], inSchematic); });
      // The realistic view drops the schematic moves (worked out again when
      // it is next shown); both are drawn mixed at the blend's t.
      if (!inSchematic) texts.forEach(function(t) { forget(t, "schematic"); });
      texts.forEach(drawMove);
    }

    function schedule() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(layout);
    }
    window.schematicLabelLayout = schedule;

    // Redraws replace the labels; a view switch restyles everything. A zoom
    // changes the room between things, and a pan what is on screen: both are
    // redone once the camera rests, not on every frame of the gesture.
    new MutationObserver(schedule).observe(layer, { childList: true });
    new MutationObserver(schedule).observe(wrap, { attributes: true, attributeFilter: ["class"] });
    let settleTimer = 0;
    // Where the clocks stand and which stops have a bubble: placed again
    // when either changes (a clock's place, not its countdown; a bubble's
    // stop, not its jumps).
    function iconKey() {
      let k = "";
      const clocks = window.__layoverClockGroup;
      if (clocks) Array.from(clocks.children).forEach(function(g) {
        const c = g.firstElementChild;
        if (c) k += Math.round(+c.getAttribute("cx")) + "," + Math.round(+c.getAttribute("cy")) + ";";
      });
      return k + "|" + bubbleStops().join(",");
    }
    (function watch() {
      let key = "";
      try {
        const ctm = layer.getScreenCTM();
        const size = layer.style.getPropertyValue("--map-text-user-size");
        key = ctm ? [ctm.a, ctm.d, ctm.e, ctm.f].map(function(v) { return v.toFixed(2); }).join("|") + "|" + size + "|" + schematic() + "|" + iconKey() : "";
      } catch (_) {}
      if (key !== lastKey) {
        lastKey = key;
        clearTimeout(settleTimer);
        if (key) settleTimer = setTimeout(schedule, SETTLE_MS);
      }
      requestAnimationFrame(watch);
    })();
  }
})();
