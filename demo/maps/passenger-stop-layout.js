/* Waiting-passenger display layouts. Visual-only: queue logic, boarding order,
   simulation timing, scoring and capacity are untouched.

   The layout is part of the view, not a player setting:
     - schematic view: compact 2:1 ordered grid beside the bus;
     - physical view: stable deterministic scatter on the stop footpath.
*/
(function() {
  "use strict";

  const SCHEMATIC_MIN_R_PX = 3.6;
  const GRID_GAP = 0.7;
  // Waiting crowds are intentionally uncapped: every logical passenger remains
  // visible. Long-run performance is handled by reusing DOM nodes and avoiding
  // per-frame full-crowd relayout, not by hiding overflow behind a counter.
  const PLATFORM_SEARCH_TILES = 6;
  const SCATTER_TRIES_PER_RING = 20;
  const SCATTER_RINGS = 7;
  // Half the 1.1px bus outline plus half the 1.35px waiting-dot outline is
  // 1.225px. Round slightly upward, then add a small breathing space: the
  // queue hugs its stop so it is clear which stop it belongs to (owner,
  // 2026-12-07; it was 6px, which left a gap a label could sit in).
  const SCHEMATIC_BUS_STROKE_CLEARANCE_PX = 1.3;
  const SCHEMATIC_BUS_MARGIN_PX = 1.5;

  // Scatter belongs only to the physical view. Positions stay attached to
  // passenger identity so the crowd does not reshuffle every redraw.
  const scatterAssignments = new Map();
  const waitingDotByKey = new Map();
  let waitingDotGroup = null;
  const anonymousTravelerKeys = new WeakMap();
  let nextAnonymousTravelerKey = 1;
  let gridNodesIdentity = null;

  window.addEventListener("load", function() {
    // Install after schematic mode so this remains the final authority over
    // waiting-passenger positions.
    setTimeout(function() { setTimeout(initPassengerStopLayout, 0); }, 0);
  });

  function initPassengerStopLayout() {
    const dyn = document.getElementById("mapDynamic");
    const wrap = document.getElementById("mapWrap");
    if (!dyn || !wrap || typeof drawWaitingTravelers !== "function") return;

    function screenScale() {
      // During a zoom-blend gesture the queues stay as drawn at its start
      // (maps/schematic-mode.js), as the rest of the map does.
      const frozen = typeof window.zoomBlendFrozenScale === "function" ? window.zoomBlendFrozenScale() : null;
      if (frozen) return frozen;
      try {
        const ctm = (typeof cachedScreenCTM === "function" ? cachedScreenCTM(dyn) : dyn.getScreenCTM());
        if (!ctm) return 1;
        const scale = (Math.hypot(ctm.a, ctm.b) + Math.hypot(ctm.c, ctm.d)) / 2;
        return scale > 0 && Number.isFinite(scale) ? scale : 1;
      } catch (_) {
        return 1;
      }
    }

    function schematicMode() {
      // zb-late: the zoom-blend prototype past its switch (maps/schematic-mode.js).
      return wrap.classList.contains("schematic-mode") || wrap.classList.contains("zb-late");
    }

    function baseRadius() {
      return Number(PASSENGER_DOT_R) || 2.9;
    }

    // Map units per schematic design pixel: the schematic size factor
    // (maps/schematic-mode.js) over the screen scale, so the queue shrinks
    // with the buses it sits beside and matches their passenger dots.
    function schematicUnit(scale) {
      const k = typeof window.schematicPassengerSizeFactor === "function" ? Number(window.schematicPassengerSizeFactor(scale)) : 1;
      return (k > 0 && Number.isFinite(k) ? k : 1) / Math.max(.01, scale);
    }

    function desiredRadius(scale) {
      const base = baseRadius();
      return schematicMode()
        ? Math.max(base * 1.15, SCHEMATIC_MIN_R_PX * schematicUnit(scale))
        : base;
    }

    function strokePad(scale) {
      return schematicMode() ? 0.8 * schematicUnit(scale) : 0.55;
    }

    function resetAssignmentsForNewMap() {
      let current = null;
      try { current = GRID_NODES; } catch (_) {}
      if (current === gridNodesIdentity) return;
      gridNodesIdentity = current;
      scatterAssignments.clear();
    }

    function travelerKey(traveler, index) {
      if (traveler && traveler.id !== undefined && traveler.id !== null) {
        return "id:" + String(traveler.id);
      }
      if (traveler && (typeof traveler === "object" || typeof traveler === "function")) {
        let key = anonymousTravelerKeys.get(traveler);
        if (!key) {
          key = "anon:" + nextAnonymousTravelerKey++;
          anonymousTravelerKeys.set(traveler, key);
        }
        return key;
      }
      return "index:" + index;
    }

    function uniqueCells(cells) {
      const out = [];
      const seen = new Set();
      (cells || []).forEach(function(cell) {
        if (!cell || cell.length < 2) return;
        const col = Number(cell[0]), row = Number(cell[1]);
        if (!Number.isFinite(col) || !Number.isFinite(row)) return;
        const key = col + "," + row;
        if (!seen.has(key)) {
          seen.add(key);
          out.push([col, row]);
        }
      });
      return out;
    }

    function isFootpath(col, row) {
      try {
        return typeof surfaceTypeAt === "function" &&
          surfaceTypeAt(col, row) === SURFACE_FOOTPATH;
      } catch (_) {
        return false;
      }
    }

    function platformSide(stopId, roadCells) {
      try {
        if (typeof stopCurbsideOffset === "function") {
          const off = stopCurbsideOffset(stopId);
          const dx = Math.sign(Number(off && off.px) || 0);
          const dy = Math.sign(Number(off && off.py) || 0);
          if ((dx === 0) !== (dy === 0)) return [dx, dy];
        }
      } catch (_) {}

      if (roadCells.length >= 2) {
        const dx = Math.sign(roadCells[0][0] - roadCells[1][0]);
        const dy = Math.sign(roadCells[0][1] - roadCells[1][1]);
        if (dx || dy) return [-dy, dx];
      }
      return null;
    }

    function firstFootpathFrom(cell, side) {
      for (let step = 1; step <= PLATFORM_SEARCH_TILES; step++) {
        const col = cell[0] + side[0] * step;
        const row = cell[1] + side[1] * step;
        if (isFootpath(col, row)) return [col, row];
      }
      return null;
    }

    function platformCells(stopId) {
      let roadCells;
      try { roadCells = uniqueCells(stopFootprintCells(stopId)); } catch (_) { roadCells = []; }
      if (!roadCells.length) return [];

      const preferred = platformSide(stopId, roadCells);
      let sides;
      if (roadCells.length >= 2) {
        const alongX = roadCells[0][0] !== roadCells[1][0];
        sides = alongX ? [[0,1],[0,-1]] : [[1,0],[-1,0]];
      } else {
        sides = [[1,0],[-1,0],[0,1],[0,-1]];
      }
      if (preferred) {
        sides.sort(function(a, b) {
          const ap = a[0] === preferred[0] && a[1] === preferred[1] ? 0 : 1;
          const bp = b[0] === preferred[0] && b[1] === preferred[1] ? 0 : 1;
          return ap - bp;
        });
      }

      for (let s = 0; s < sides.length; s++) {
        const found = roadCells.map(function(cell) { return firstFootpathFrom(cell, sides[s]); });
        if (found.every(Boolean)) return uniqueCells(found);
      }
      return [];
    }

    function platformBounds(stopId) {
      const cells = platformCells(stopId);
      if (!cells.length) return null;
      const minCol = Math.min.apply(null, cells.map(function(c) { return c[0]; }));
      const maxCol = Math.max.apply(null, cells.map(function(c) { return c[0]; }));
      const minRow = Math.min.apply(null, cells.map(function(c) { return c[1]; }));
      const maxRow = Math.max.apply(null, cells.map(function(c) { return c[1]; }));
      const tile = Number(TILE);
      if (!(tile > 0)) return null;
      return {
        x0:minCol * tile,
        y0:minRow * tile,
        x1:(maxCol + 1) * tile,
        y1:(maxRow + 1) * tile
      };
    }

    function schematicBusShortSide(scale) {
      // Ask schematic mode for the width it draws a bus at this scale (its
      // own geometry, so the two never drift apart). It is known before any
      // bus exists: on a new level passengers wait from the start.
      const computed = typeof window.schematicBusShortSide === "function"
        ? Number(window.schematicBusShortSide(scale)) : NaN;
      return computed > 0 && Number.isFinite(computed) ? computed : null;
    }

    function schematicGridCoordinates(count) {
      const out = [];
      if (count <= 0) return out;

      // Traverse nested 2:1 rectangles as one continuous path. Completed
      // rectangles are 2x1, 4x2, 6x3, 8x4, ... with the long side parallel to
      // the road. Each new slot is one grid step from the previous one.
      // Therefore if a boarding passenger disappears from anywhere in the
      // queue, every passenger behind moves by only ONE neighbouring slot
      // instead of jumping between distant points on a shell.
      out.push({ along:0, outward:0 });
      if (out.length < count) out.push({ along:-1, outward:0 });

      for (let depth = 2; out.length < count; depth++) {
        const startLeft = depth % 2 === 0;
        const startAlong = startLeft ? -depth : depth - 1;
        const endAlong = startLeft ? depth - 1 : -depth;
        const step = startLeft ? 1 : -1;

        // New outer side, from the bus edge away from the road.
        for (let outward = 0; outward < depth && out.length < count; outward++) {
          out.push({ along:startAlong, outward:outward });
        }

        // New far side, crossing along the road to the opposite outer edge.
        for (let along = startAlong + step; out.length < count; along += step) {
          out.push({ along:along, outward:depth - 1 });
          if (along === endAlong) break;
        }

        // Opposite outer side, returning to the bus edge. Alternating which
        // side is traversed first makes the completed rectangle stay centred.
        for (let outward = depth - 2; outward >= 0 && out.length < count; outward--) {
          out.push({ along:endAlong, outward:outward });
        }
      }
      return out;
    }

    function schematicGridPoints(stopId, count, scale) {
      let fp = null, roadCells = [];
      try {
        fp = stopFootprintRect(stopId);
        roadCells = uniqueCells(stopFootprintCells(stopId));
      } catch (_) {}
      const side = platformSide(stopId, roadCells);
      const busShort = schematicBusShortSide(scale);
      if (!fp || !side || !(busShort > 0)) return null;

      const radius = desiredRadius(scale);
      const spacing = 2 * radius + GRID_GAP;
      const clearance = (SCHEMATIC_BUS_STROKE_CLEARANCE_PX + SCHEMATIC_BUS_MARGIN_PX) *
        schematicUnit(scale);
      const tangent = [-side[1], side[0]];

      // Assume the stopped bus continues straight through the stop. Its side
      // facing the platform is an infinite line parallel to the road, half a
      // schematic bus-width from the stop-lane centre. Passenger circles keep
      // a small visible margin outside that edge and can then grow only along
      // the road or farther from it -- never across the bus-facing boundary.
      const edgeX = fp.cx + side[0] * busShort / 2;
      const edgeY = fp.cy + side[1] * busShort / 2;
      const firstRowOffset = radius + clearance;

      return schematicGridCoordinates(count).map(function(slot) {
        const outward = firstRowOffset + slot.outward * spacing;
        // Completed rectangles use an even number of columns, so half a grid
        // step centres them exactly on the stop while preserving adjacent slots.
        const along = (slot.along + 0.5) * spacing;
        return {
          x:edgeX + side[0] * outward + tangent[0] * along,
          y:edgeY + side[1] * outward + tangent[1] * along
        };
      });
    }

    function clamp(value, lo, hi) {
      return Math.max(lo, Math.min(hi, value));
    }

    function usableBounds(bounds, scale) {
      const pad = desiredRadius(scale) + strokePad(scale);
      return {
        left:bounds.x0 + pad,
        right:bounds.x1 - pad,
        top:bounds.y0 + pad,
        bottom:bounds.y1 - pad
      };
    }

    function hash01(text) {
      let h = 2166136261;
      for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      // FNV-1a alone barely mixes its last characters: consecutive passenger
      // ids gave nearly evenly stepped angles, so a growing crowd traced a
      // spiral. The MurmurHash3 finaliser decorrelates them.
      h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
      h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    }

    function scatterState(stopId, bounds, scale) {
      const radiusKey = desiredRadius(scale).toFixed(2);
      const sig = [bounds.x0,bounds.y0,bounds.x1,bounds.y1,radiusKey].join("|");
      let state = scatterAssignments.get(stopId);
      if (!state || state.sig !== sig) {
        state = { sig:sig, byKey:new Map(), grid:new Map(), cellByKey:new Map(), saturated:false };
        scatterAssignments.set(stopId, state);
      }
      return state;
    }

    function scatterCellKey(point, spacing) {
      return Math.floor(point.x / spacing) + "," + Math.floor(point.y / spacing);
    }

    function addScatterPoint(state, key, point, spacing) {
      state.byKey.set(key, point);
      const cellKey = scatterCellKey(point, spacing);
      let bucket = state.grid.get(cellKey);
      if (!bucket) {
        bucket = new Map();
        state.grid.set(cellKey, bucket);
      }
      bucket.set(key, point);
      state.cellByKey.set(key, cellKey);
    }

    function removeScatterPoint(state, key) {
      const cellKey = state.cellByKey.get(key);
      if (cellKey !== undefined) {
        const bucket = state.grid.get(cellKey);
        if (bucket) {
          bucket.delete(key);
          if (!bucket.size) state.grid.delete(cellKey);
        }
      }
      state.cellByKey.delete(key);
      state.byKey.delete(key);
      // Removing any passenger can reopen a previously-full platform.
      state.saturated = false;
    }

    function pruneScatter(activeByStop) {
      Array.from(scatterAssignments.keys()).forEach(function(stopId) {
        const active = activeByStop[stopId];
        if (!active) {
          scatterAssignments.delete(stopId);
          return;
        }
        const state = scatterAssignments.get(stopId);
        Array.from(state.byKey.keys()).forEach(function(key) {
          if (!active.has(key)) removeScatterPoint(state, key);
        });
      });
    }

    // The figures trial (maps/passenger-figures.js) asks for more room between
    // passengers on the footpath than dots need; 1 without it.
    function figureRoom() { return Number(window.passengerFigureRoom) > 0 ? Number(window.passengerFigureRoom) : 1; }

    function scatterCandidate(stopId, key, ring, attempt, bounds, scale) {
      const usable = usableBounds(bounds, scale);
      const cx = (usable.left + usable.right) / 2;
      const cy = (usable.top + usable.bottom) / 2;
      const spacing = (2 * desiredRadius(scale) + GRID_GAP) * figureRoom();
      const extent = spacing * (0.34 + ring * 0.58);
      const maxX = Math.max(0, (usable.right - usable.left) / 2);
      const maxY = Math.max(0, (usable.bottom - usable.top) / 2);
      const seed = stopId + "|" + key + "|" + ring + "|" + attempt;
      const angle = hash01(seed + "|a") * Math.PI * 2;
      const radial = Math.sqrt(hash01(seed + "|r"));
      return {
        x:cx + Math.cos(angle) * Math.min(maxX, extent) * radial,
        y:cy + Math.sin(angle) * Math.min(maxY, extent) * radial
      };
    }

    function scatterPoint(stopId, key, bounds, scale) {
      const state = scatterState(stopId, bounds, scale);
      const existing = state.byKey.get(key);
      if (existing) return existing;

      const spacing = (2 * desiredRadius(scale) + GRID_GAP) * figureRoom();
      const usable = usableBounds(bounds, scale);
      const cx = (usable.left + usable.right) / 2;
      const cy = (usable.top + usable.bottom) / 2;

      function hasNearbyCollision(point) {
        const gx = Math.floor(point.x / spacing);
        const gy = Math.floor(point.y / spacing);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const bucket = state.grid.get((gx + dx) + "," + (gy + dy));
            if (!bucket) continue;
            for (const other of bucket.values()) {
              if (Math.hypot(point.x - other.x, point.y - other.y) < spacing) return true;
            }
          }
        }
        return false;
      }

      if (!state.byKey.size) {
        const first = scatterCandidate(stopId, key, 0, 0, bounds, scale);
        addScatterPoint(state, key, first, spacing);
        return first;
      }

      // Once every deterministic candidate position has failed the spacing
      // rule, adding more passengers cannot make a legal hole appear. Skip the
      // collision search entirely until somebody leaves (removeScatterPoint
      // clears saturated), and go straight to the intended overlap fallback.
      if (state.saturated) {
        const fallback = scatterCandidate(stopId, key, SCATTER_RINGS - 1,
          SCATTER_TRIES_PER_RING + state.byKey.size, bounds, scale);
        addScatterPoint(state, key, fallback, spacing);
        return fallback;
      }

      for (let ring = 0; ring < SCATTER_RINGS; ring++) {
        let best = null;
        for (let attempt = 0; attempt < SCATTER_TRIES_PER_RING; attempt++) {
          const p = scatterCandidate(stopId, key, ring, attempt, bounds, scale);
          const centerDistance = Math.hypot(p.x - cx, p.y - cy);
          if (!hasNearbyCollision(p) && (!best || centerDistance < best.centerDistance)) {
            best = { x:p.x, y:p.y, centerDistance:centerDistance };
          }
        }
        if (best) {
          const point = { x:best.x, y:best.y };
          addScatterPoint(state, key, point, spacing);
          return point;
        }
      }

      // A genuinely full platform keeps dot size fixed and allows overlap.
      // Remember that this deterministic candidate set is saturated so future
      // arrivals are O(1) until a departure invalidates that conclusion.
      state.saturated = true;
      const fallback = scatterCandidate(stopId, key, SCATTER_RINGS - 1,
        SCATTER_TRIES_PER_RING + state.byKey.size, bounds, scale);
      addScatterPoint(state, key, fallback, spacing);
      return fallback;
    }

    function styleWaitingDot(dot, scale) {
      dot.removeAttribute("display");
      dot.classList.add("waiting-passenger-dot", "schematic-passenger-dot");
      dot.dataset.schematicBaseR = String(baseRadius());
      dot.setAttribute("r", desiredRadius(scale).toFixed(2));
    }

    function renderSchematicPoint(dot, point, scale) {
      styleWaitingDot(dot, scale);
      dot.setAttribute("cx", point.x.toFixed(2));
      dot.setAttribute("cy", point.y.toFixed(2));
    }

    function renderPhysicalPoint(dot, point, bounds, scale) {
      const radius = desiredRadius(scale);
      const pad = strokePad(scale);
      const minX = bounds.x0 + radius + pad;
      const maxX = bounds.x1 - radius - pad;
      const minY = bounds.y0 + radius + pad;
      const maxY = bounds.y1 - radius - pad;
      const x = minX <= maxX ? clamp(point.x, minX, maxX) : (bounds.x0 + bounds.x1) / 2;
      const y = minY <= maxY ? clamp(point.y, minY, maxY) : (bounds.y0 + bounds.y1) / 2;
      styleWaitingDot(dot, scale);
      dot.setAttribute("cx", x.toFixed(2));
      dot.setAttribute("cy", y.toFixed(2));
    }

    function layoutDotsAtStop(stopId, dots, scale) {
      if (schematicMode()) {
        const points = schematicGridPoints(stopId, dots.length, scale);
        if (!points) {
          dots.forEach(function(dot) { dot.setAttribute("display", "none"); });
          return;
        }
        // Queue order follows one continuous neighbouring-slot path. Arrivals
        // append at its end; if any passenger boards, everyone behind advances
        // just one grid step. This keeps compaction readable without changing
        // who is actually allowed to board or in what simulation order.
        dots.forEach(function(dot, index) {
          renderSchematicPoint(dot, points[index], scale);
        });
        return;
      }

      const bounds = platformBounds(stopId);
      if (!bounds) {
        dots.forEach(function(dot) { dot.setAttribute("display", "none"); });
        return;
      }
      dots.forEach(function(dot, index) {
        const key = dot.dataset.travelerKey || dot.dataset.travelerId || ("dot:" + index);
        renderPhysicalPoint(dot, scatterPoint(stopId, key, bounds, scale), bounds, scale);
      });
    }

    function layoutExistingWaitingDots() {
      resetAssignmentsForNewMap();
      const g = window.__travelerGroup;
      if (!g) return;
      const groups = {};
      g.querySelectorAll("circle.waiting-passenger-dot").forEach(function(dot) {
        const stopId = dot.dataset.stopId;
        if (!stopId) return;
        if (!groups[stopId]) groups[stopId] = [];
        groups[stopId].push(dot);
      });
      const scale = screenScale();
      Object.keys(groups).forEach(function(stopId) {
        groups[stopId].sort(function(a,b) {
          return Number(a.dataset.waitingIndex || 0) - Number(b.dataset.waitingIndex || 0);
        });
        layoutDotsAtStop(stopId, groups[stopId], scale);
      });
    }

    // Draw every visible waiting traveler. Grid positions follow queue order in
    // schematic view; physical scatter positions stay attached to each traveler.
    drawWaitingTravelers = function(now) {
      if (!travelersDirty) return;
      travelersDirty = false;
      resetAssignmentsForNewMap();
      const g = window.__travelerGroup;
      if (!g) return;

      // renderMap() can replace the whole dynamic SVG/group. Cached dots belong
      // to one concrete group only; when that identity changes, forget the DOM
      // cache and rebuild into the new live group. Also drop whatever the
      // group already holds: passengers spawn from level start, so the core
      // renderer may have drawn dots before this module installed, and those
      // untracked copies would otherwise sit under ours as duplicates.
      if (g !== waitingDotGroup) {
        waitingDotGroup = g;
        waitingDotByKey.clear();
        g.innerHTML = "";
      }

      if (!PERF.waitingDots) {
        g.innerHTML = "";
        waitingDotByKey.clear();
        return;
      }

      const scale = screenScale();
      const visibleByStop = {};
      const activeByStop = {};
      const activeDotKeys = new Set();

      // Walkers whose dot has not set off yet still stand at the head of
      // their old queue (pendingWalkDepartures).
      const departing = typeof pendingWalkDepartures === "function" ? pendingWalkDepartures(now) : {};
      const stopIds = new Set(Object.keys(WAITING_TRAVELERS).concat(Object.keys(departing)));
      stopIds.forEach(function(stopId) {
        const waiting = WAITING_TRAVELERS[stopId] || [];
        if (!GRID_NODES[stopId]) return;
        const visible = (departing[stopId] || []).concat(waiting.filter(function(t) {
          if (!t._visualState) return true;
          if (!t._visualState.released) return false;
          return t._visualState.arrivesAt === undefined || now >= t._visualState.arrivesAt;
        }));
        if (!visible.length) return;
        visibleByStop[stopId] = visible;
        activeByStop[stopId] = new Set(visible.map(travelerKey));
      });

      pruneScatter(activeByStop);

      Object.keys(visibleByStop).forEach(function(stopId) {
        const dots = visibleByStop[stopId].map(function(traveler, index) {
          const travelerId = travelerKey(traveler, index);
          const dotKey = stopId + "|" + travelerId;
          activeDotKeys.add(dotKey);

          let dot = waitingDotByKey.get(dotKey);
          if (!dot) {
            dot = svgNS("circle");
            dot.setAttribute("class", "waiting-passenger-dot schematic-passenger-dot");
            dot.setAttribute("stroke", PASSENGER_DOT_STROKE);
            dot.setAttribute("stroke-width", PASSENGER_DOT_STROKE_W);
            waitingDotByKey.set(dotKey, dot);
            g.appendChild(dot);
          }

          dot.setAttribute("fill", PLACE_COLORS[traveler.destPlace] || "#9FB4C4");
          dot.dataset.stopId = stopId;
          // Read by colour-blind mode's destination letters (maps/colour-blind.js).
          dot.dataset.destPlace = traveler.destPlace || "";
          dot.dataset.travelerId = travelerId;
          dot.dataset.travelerKey = travelerId;
          dot.dataset.waitingIndex = String(index);
          dot.dataset.schematicBaseR = String(baseRadius());
          return dot;
        });
        layoutDotsAtStop(stopId, dots, scale);
      });

      // Remove only passengers that actually left the visible waiting
      // population. The old renderer destroyed and recreated the entire crowd
      // on every single spawn/board event, making work grow with session age.
      Array.from(waitingDotByKey.keys()).forEach(function(dotKey) {
        if (activeDotKeys.has(dotKey)) return;
        const dot = waitingDotByKey.get(dotKey);
        if (dot && typeof dot.remove === "function") dot.remove();
        waitingDotByKey.delete(dotKey);
      });
    };

    // Where a stop's schematic queue starts (its first grid slot), so walking
    // passengers (drawWalkingTravelers) start and end where the waiting dots
    // actually sit. Null in the physical view, whose footpath scatter is
    // already centred on travelerQueuePoint.
    window.waitingDotAnchorPoint = function(stopId) {
      if (!schematicMode()) return null;
      const points = schematicGridPoints(stopId, 1, screenScale());
      return points && points[0] ? points[0] : null;
    };

    // The area the first `count` waiting passengers of a stop take in the
    // schematic queue, in map units, so labels keep clear of it
    // (maps/schematic-label-layout.js). Null outside schematic view.
    window.waitingQueueBounds = function(stopId, count) {
      if (!schematicMode()) return null;
      const scale = screenScale();
      const points = schematicGridPoints(stopId, count, scale);
      if (!points || !points.length) return null;
      const r = desiredRadius(scale) + strokePad(scale);
      return {
        x0:Math.min.apply(null, points.map(function(p) { return p.x; })) - r,
        y0:Math.min.apply(null, points.map(function(p) { return p.y; })) - r,
        x1:Math.max.apply(null, points.map(function(p) { return p.x; })) + r,
        y1:Math.max.apply(null, points.map(function(p) { return p.y; })) + r
      };
    };

    function redrawWaiting() {
      try {
        travelersDirty = true;
        const now = typeof gameClockMs === "function" ? gameClockMs() : performance.now();
        drawWaitingTravelers(now);
      } catch (_) {}
    }

    // Schematic geometry depends on screen scale and the rendered bus width, so
    // keep it aligned while the map is zoomed/panned. The class observer also
    // applies the physical scatter immediately when switching back.
    if (typeof animate === "function") {
      const originalAnimateForStopLayout = animate;
      let lastSchematicScale = null;
      animate = function() {
        const result = originalAnimateForStopLayout.apply(this, arguments);
        if (schematicMode()) {
          const scale = screenScale();
          // Queue changes are already laid out by drawWaitingTravelers().
          // Re-running querySelectorAll + grouping + sorting + layout for the
          // entire uncapped crowd on EVERY animation frame made the frame cost
          // grow continuously with play time. Only viewport-scale changes need
          // this extra pass.
          if (lastSchematicScale === null || Math.abs(scale - lastSchematicScale) > 1e-4) {
            lastSchematicScale = scale;
            layoutExistingWaitingDots();
          }
        } else {
          lastSchematicScale = null;
        }
        return result;
      };
    }
    new MutationObserver(function() { layoutExistingWaitingDots(); })
      .observe(wrap, { attributes:true, attributeFilter:["class"] });

    redrawWaiting();
  }
})();