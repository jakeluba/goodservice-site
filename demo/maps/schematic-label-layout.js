/* Schematic label placement. Visual-only: no gameplay or scoring state.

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
   switched, and once a zoom or pan has come to rest (SETTLE_MS). Leaving schematic view puts every
   label back where it was drawn. Other text (layover badges) is not moved,
   and counts as an obstacle. */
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
    // The zoom-blend prototype (?zoomblend=1) moves the labels part way:
    // each move is kept whole and drawn times the blend's t.
    function schematic() { return wrap.classList.contains("schematic-mode") || wrap.classList.contains("zoom-blend"); }
    function blendFactor() {
      return wrap.classList.contains("zoom-blend") && typeof window.zoomBlendT === "function" ? Number(window.zoomBlendT()) || 0 : 1;
    }
    function drawMove(text) {
      const k = blendFactor(), dx = Number(text.dataset.zbDx) * k, dy = Number(text.dataset.zbDy) * k;
      text.setAttribute("transform", "translate(" + dx.toFixed(2) + "," + dy.toFixed(2) + ")");
    }
    window.schematicLabelBlend = function() {
      layer.querySelectorAll("text[data-schematic-moved]").forEach(drawMove);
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

    function reset() {
      layer.querySelectorAll("text[data-schematic-moved]").forEach(function(t) {
        t.removeAttribute("transform");
        t.removeAttribute("data-schematic-moved");
      });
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

    function addQueues(index) {
      if (!dyn || typeof window.waitingQueueBounds !== "function") return;
      const ctm = dyn.getScreenCTM();
      if (!ctm) return;
      Object.keys(GRID_NODES || {}).forEach(function(id) {
        let b = null;
        try { if (isStop(id)) b = window.waitingQueueBounds(id, QUEUE_RESERVED); } catch (_) {}
        if (!b) return;
        const a = { x:ctm.a * b.x0 + ctm.c * b.y0 + ctm.e, y:ctm.b * b.x0 + ctm.d * b.y0 + ctm.f };
        const c = { x:ctm.a * b.x1 + ctm.c * b.y1 + ctm.e, y:ctm.b * b.x1 + ctm.d * b.y1 + ctm.f };
        index.add({ x0:Math.min(a.x, c.x), y0:Math.min(a.y, c.y), x1:Math.max(a.x, c.x), y1:Math.max(a.y, c.y) });
      });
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

    function moveText(text, c, ctm) {
      const dx = c[0], dy = c[1];
      if (!dx && !dy) { text.removeAttribute("transform"); return; }
      if (!ctm) return;
      // Screen delta to the holder's own units (no rotation in the map).
      text.dataset.zbDx = String(dx / ctm.a); text.dataset.zbDy = String(dy / ctm.d);
      drawMove(text);
      text.setAttribute("data-schematic-moved", "");
    }

    function layout() {
      const startedAt = performance.now();
      try { place(); } finally { window.__schematicLabelLayoutMs = performance.now() - startedAt; }
    }
    function place() {
      queued = false;
      if (!schematic() || wrap.classList.contains("map-labels-off")) { reset(); return; }
      reset();
      const texts = Array.from(layer.querySelectorAll("text"));
      const index = new Index();
      addRoutes(index);
      addQueues(index);
      // Only on screen: inside the map, and not under the HUD, the dock or an
      // open panel (the map's other children that are not map layers).
      const view = screenRect(wrap);
      // A zero-size container (the dock on a wide screen) stands for its
      // positioned children.
      const chrome = [];
      (function collect(els, depth) {
        els.forEach(function(el) {
          if (el.namespaceURI === "http://www.w3.org/2000/svg" || getComputedStyle(el).display === "none") return;
          const r = screenRect(el);
          if (r && r.x1 > r.x0 && r.y1 > r.y0) chrome.push(r);
          else if (depth < 3) collect(Array.from(el.children), depth + 1);
        });
      })(Array.from(wrap.children), 0);
      const outside = function(r) {
        if (!view || r.x0 < view.x0 || r.y0 < view.y0 || r.x1 > view.x1 || r.y1 > view.y1) return true;
        return chrome.some(function(c) { return r.x0 < c.x1 && c.x0 < r.x1 && r.y0 < c.y1 && c.y0 < r.y1; });
      };
      const markers = [];
      overlay.querySelectorAll(".schematic-stop").forEach(function(rect) {
        const r = screenRect(rect);
        if (r) { index.add(r); markers.push(r); }
      });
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
      moves.forEach(function(mv) { moveText(mv[0], mv[1], mv[2]); });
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
    (function watch() {
      let key = "";
      if (schematic()) {
        try {
          const ctm = layer.getScreenCTM();
          const size = layer.style.getPropertyValue("--map-text-user-size");
          key = ctm ? [ctm.a, ctm.d, ctm.e, ctm.f].map(function(v) { return v.toFixed(2); }).join("|") + "|" + size : "";
        } catch (_) {}
      }
      if (key !== lastKey) {
        lastKey = key;
        clearTimeout(settleTimer);
        if (key) settleTimer = setTimeout(schedule, SETTLE_MS);
      }
      requestAnimationFrame(watch);
    })();
  }
})();
