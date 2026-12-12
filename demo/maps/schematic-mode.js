/* GUI-style schematic map. Visual-only: no gameplay state changes. */
(function() {
  "use strict";

  const MIN_PASSENGER_R_PX = 3.6;
  const BUS_GRID_COLS = 10, BUS_GRID_ROWS = 3;
  // Keep the established seat-centre lattice even though the onboard dots are
  // now larger. This is deliberately independent of passenger radius.
  const BUS_GRID_PITCH_PX = 4.6;
  const BUS_DOT_OUTLINE_PX = 0.7;
  // Schematic bus (owner, 2026-12-09): a dark interior tinted with the route
  // colour, holding the seat grid, inside a route-colour frame that is thin
  // along the sides and heavy at the ends. The front is rounded and the rear
  // is a straight bar, so the shape alone shows the direction of travel.
  // Riders are drawn at 80% of a waiting dot. The interior is sized for a
  // slightly smaller dot (BUS_SEAT_R_PX), and the frame is drawn over the
  // riders, so on the smallest maps the outer riders tuck under its edge
  // instead of the bus growing.
  const BUS_RIDER_SCALE = 0.8;
  const BUS_SEAT_R_PX = 3.26;      // rider allowance in the interior
  const BUS_SEAT_GAP_PX = 0.9;     // interior margin around the seat grid
  const BUS_SIDE_PX = 1.0;         // frame along the sides
  const BUS_FRONT_PX = 2.8;        // frame at the front, before its rounding
  const BUS_REAR_PX = 2.4;         // straight rear bar, lighter than the front
  const BUS_FRONT_BULGE = 0.35;    // depth of the rounded front / bus half-width
  const BUS_FRONT_INNER_BULGE = 0.3;
  const BUS_INTERIOR_BASE = [28, 33, 28], BUS_INTERIOR_TINT = 0.24;

  // The road surface as the schematic view draws it (the physical map under
  // its filters): a stop reads as an outlined slot in the street. Measured;
  // tools/check-schematic-bus.cjs fails if the drawn road stops matching.
  const SCHEMATIC_STOP_ROAD_FILL = "#232423";
  const SCHEMATIC_ARROW_EDGE = "#111310";
  const SCHEMATIC_STOP_ACTIVE_STROKE_PX = 3.0;
  const SCHEMATIC_STOP_INACTIVE_STROKE_PX = 1.2;
  // Stop marker design size (screen px at size factor 1). Its width is kept
  // within map-unit bounds: never narrower than the drawn stop, never so wide
  // that neighbouring stops run into each other. Its length follows at the
  // same ratio.
  const SCHEMATIC_STOP_LONG_PX = 44, SCHEMATIC_STOP_SHORT_PX = 17, SCHEMATIC_STOP_CORNER_PX = 2;
  const SCHEMATIC_STOP_MAX_SHORT = 30;
  const SCHEMATIC_ROUTE_LINE_PX = 4.5, SCHEMATIC_ROUTE_CASING_PX = 7;
  const SCHEMATIC_LANE_OFFSET_PX = 6.5, SCHEMATIC_LANE_OFFSET_MIN = 9, SCHEMATIC_LANE_OFFSET_MAX = 18;

  // One size factor for every schematic element (stops, route lines, buses,
  // passengers). The sizes above are drawn as-is when the fitted map shows
  // at REF_SCALE screen px per map unit (a small map on a desktop). A larger
  // map, or a smaller screen, shows the map smaller: the elements shrink with
  // it, but only by the square root, so they stay legible on a phone while
  // keeping their proportions to each other and to the streets.
  const SIZE_REF_SCALE = 0.72, SIZE_MIN = 0.5, SIZE_MAX = 1.1, SIZE_MIN_LINE = 0.6;
  function sizeFactor(scale) {
    const s = Number(scale);
    if (!(s > 0) || !Number.isFinite(s)) return 1;
    return Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.sqrt(s / SIZE_REF_SCALE)));
  }
  // Map units per design pixel at this screen scale.
  function unit(scale) { return sizeFactor(scale) / Math.max(.01, scale); }
  // Passenger dots carry the destination colour, the view's main gameplay
  // cue, so they barely shrink. A bus body (its seat grid and ends) shrinks
  // further, but not so far that its dots pile into one blob.
  const SIZE_MIN_PASSENGER = 0.85, SIZE_MIN_BUS = 0.65;
  function passengerFactor(scale) { return Math.max(SIZE_MIN_PASSENGER, sizeFactor(scale)); }
  function passengerUnit(scale) { return passengerFactor(scale) / Math.max(.01, scale); }
  function busFactor(scale) { return Math.max(SIZE_MIN_BUS, sizeFactor(scale)); }
  function busUnit(scale) { return busFactor(scale) / Math.max(.01, scale); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  window.addEventListener("load", function() { setTimeout(initSchematicMode, 0); });

  function initSchematicMode() {
    const wrap = document.getElementById("mapWrap");
    const map = document.getElementById("map");
    const dyn = document.getElementById("mapDynamic");
    if (!wrap || !map || !dyn || document.getElementById("schematicModeBtn")) return;

    let enabled = false;
    const NS = "http://www.w3.org/2000/svg";

    const style = document.createElement("style");
    style.textContent = `
      #schematicModeBtn{position:absolute;top:52px;right:10px;z-index:9;width:34px!important;height:34px!important;padding:0!important;font-family:var(--display,var(--sans))!important;font-size:16px!important;font-weight:500!important;line-height:1!important}
      #schematicModeBtn.active{color:var(--accent)!important;border-color:var(--accent)!important;background:var(--surface-hi,#252a23)!important}
      #mapWrap.schematic-mode{background:var(--bg,#111310)!important}
      #mapWrap.schematic-mode #map{opacity:.76;filter:grayscale(.78) saturate(.16) brightness(.60) contrast(.90)}
      #mapWrap.schematic-mode #map image,#mapWrap.schematic-mode #map [fill^="url("],#mapWrap.schematic-mode #map [stroke^="url("]{display:none!important}
      /* Schematic transit is redrawn in #mapSchematicTransit below. Keep the
         physical map's route geometry out of this view entirely; otherwise
         the thinner physical route lines/arrows remain visible beneath the
         thicker schematic casing+line clones. */
      #mapWrap.schematic-mode #map .route-line,
      #mapWrap.schematic-mode #map .route-arrow{display:none!important}
      #mapSchematicTransit{position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none;z-index:1;shape-rendering:geometricPrecision}
      #mapWrap.schematic-mode #mapSchematicTransit{display:block}
      #mapWrap.schematic-mode #mapDynamic{z-index:2;filter:none!important}
      .schematic-route-casing,.schematic-route-line{fill:none!important;vector-effect:non-scaling-stroke;stroke-linecap:butt!important;stroke-linejoin:miter!important;opacity:1!important}
      .schematic-route-casing{stroke:var(--bg,#111310)!important;stroke-width:var(--schematic-casing-w,7px)!important}
      .schematic-route-line{stroke-width:var(--schematic-line-w,4.5px)!important}
      /* While a route is being dragged, its own schematic clone below fades
         the same way its physical .route-line does (see route-drag-edit.js's
         setOldRouteDimmed) -- a plain opacity:.25!important is not enough on
         its own here, since it would tie for specificity with the opacity:1
         rule two lines up and lose on source order; the extra class raises
         specificity so the dimmed state always wins regardless of order. */
      .schematic-route-casing.route-edit-old-route,.schematic-route-line.route-edit-old-route,.schematic-route-arrow.route-edit-old-route,.schematic-route-arrow-edge.route-edit-old-route{opacity:.25!important}
      .schematic-route-arrow,.schematic-route-arrow-edge{shape-rendering:geometricPrecision}
      .schematic-route-arrow-edge{fill:none!important}
      .schematic-stop{fill:${SCHEMATIC_STOP_ROAD_FILL}!important;fill-opacity:1!important;stroke-dasharray:none!important;vector-effect:non-scaling-stroke;shape-rendering:geometricPrecision}
      .schematic-stop-active{stroke-width:var(--schematic-stop-active-w,${SCHEMATIC_STOP_ACTIVE_STROKE_PX}px)!important}
      .schematic-stop-inactive{stroke-opacity:.62;stroke-width:var(--schematic-stop-inactive-w,${SCHEMATIC_STOP_INACTIVE_STROKE_PX}px)!important}
      #mapWrap.schematic-mode .schematic-bus-body,#mapWrap.schematic-mode .schematic-bus-frame{stroke:none!important;opacity:1!important;shape-rendering:geometricPrecision}
      #mapWrap.schematic-mode #mapDynamic .schematic-passenger-dot{opacity:1!important;shape-rendering:geometricPrecision}
      #mapWrap.schematic-mode #mapDynamic .schematic-bus-passenger-dot{stroke:var(--bg,#111310)!important;stroke-width:var(--schematic-bus-dot-outline-w,${BUS_DOT_OUTLINE_PX}px)!important;vector-effect:non-scaling-stroke}
      #mapWrap.schematic-mode #mapDynamic circle.waiting-passenger-dot{stroke:none!important;stroke-width:0!important}
      /* No traffic lights either (owner, 2026-12-08): renderMap leaves out
         the signs, road markings and crosswalks in this view. */
      #mapWrap.schematic-mode #mapDynamic .schematic-traffic-context{display:none!important}
      /* No private cars in schematic view (owner, 2026-11-24): the view is a
         diagram of the network, and traffic shows in how the buses move. */
      #mapWrap.schematic-mode #mapDynamic .private-cars{display:none!important}
    `;
    document.head.appendChild(style);

    const overlay = document.createElementNS(NS, "svg");
    overlay.id = "mapSchematicTransit";
    overlay.setAttribute("aria-hidden", "true");
    wrap.insertBefore(overlay, dyn);

    const button = document.createElement("button");
    button.id = "schematicModeBtn";
    button.type = "button";
    button.className = "icon-btn";
    button.textContent = "⌗";
    wrap.appendChild(button);

    function updateButton() {
      button.classList.toggle("active", enabled);
      button.setAttribute("aria-pressed", enabled ? "true" : "false");
      button.setAttribute("aria-label", enabled ? "Use physical map view" : "Use schematic map view");
      button.title = enabled ? "Physical view" : "Schematic view";
      wrap.classList.toggle("schematic-mode", enabled);
    }

    function syncOverlayViewBox() {
      const vb = map.getAttribute("viewBox");
      if (vb) overlay.setAttribute("viewBox", vb);
      const pa = map.getAttribute("preserveAspectRatio");
      if (pa) overlay.setAttribute("preserveAspectRatio", pa);
    }

    function stripIds(root) {
      if (root.removeAttribute) root.removeAttribute("id");
      root.querySelectorAll && root.querySelectorAll("[id]").forEach(function(el) { el.removeAttribute("id"); });
    }

    function activeStops() {
      const active = new Set();
      try {
        routes.forEach(function(r) {
          ((r.route && r.route.stopPositions) || []).forEach(function(p) { active.add(p[0]); });
        });
      } catch (_) {}
      return active;
    }

    function appendSchematicStops(fragment) {
      let stopIds;
      try { stopIds = Object.keys(GRID_NODES || {}).filter(function(id) { return isStop(id); }); }
      catch (_) { return; }
      const active = activeStops();
      const markerMargin = 8;
      const u = unit(screenScale());
      const drawnLong = Math.min(VEHICLE_LENGTH + markerMargin, 2 * TILE - 8);
      const drawnShort = VEHICLE_WIDTH + markerMargin;
      // The width is bounded first; the length follows it at the design ratio,
      // so a stop keeps one shape on every map (owner, 2026-12-07).
      const markShort = clamp(SCHEMATIC_STOP_SHORT_PX * u, drawnShort, Math.max(drawnShort, SCHEMATIC_STOP_MAX_SHORT));
      const markLong = Math.max(drawnLong * markShort / drawnShort, markShort * SCHEMATIC_STOP_LONG_PX / SCHEMATIC_STOP_SHORT_PX);
      const corner = Math.min(SCHEMATIC_STOP_CORNER_PX * u, markShort / 2);

      stopIds.forEach(function(nodeId) {
        let fp, orient, place;
        try {
          fp = stopFootprintRect(nodeId);
          orient = stopOrientation(nodeId);
          place = STOP_TO_PLACE[nodeId];
        } catch (_) { return; }
        if (!fp) return;
        const w = orient === "h" ? markLong : markShort;
        const h = orient === "h" ? markShort : markLong;
        const rect = document.createElementNS(NS, "rect");
        rect.setAttribute("class", "schematic-stop " + (active.has(nodeId) ? "schematic-stop-active" : "schematic-stop-inactive"));
        rect.setAttribute("x", (fp.cx - w / 2).toFixed(1));
        rect.setAttribute("y", (fp.cy - h / 2).toFixed(1));
        rect.setAttribute("width", w.toFixed(1));
        rect.setAttribute("height", h.toFixed(1));
        rect.setAttribute("rx", corner.toFixed(1));
        rect.setAttribute("stroke", (PLACE_COLORS && PLACE_COLORS[place]) || "#ddb44f");
        rect.setAttribute("pointer-events", "none");
        fragment.appendChild(rect);
      });
    }

    // Direction arrows (owner, 2026-12-07: "arrows same as in the realistic
    // view"). The realistic arrows are still drawn in #map, hidden in this
    // view, along the same lane geometry (drawRouteArrows), spaced at the
    // realistic ratio of spacing to line width (routeArrowSpacing, owner
    // 2026-12-08). Copy each one here in its own colour
    // with a dark edge, scaled to screen pixels: as big as in the realistic view
    // at 100% (12x8.4 px for size 6) times the line's size factor, so it
    // shrinks with the lines on large maps. They go under the stops, like the
    // lines. The dark edge runs only along the two sides that meet at the tip,
    // not across the back (owner, 2026-12-08): the fill has no stroke, and an
    // open polyline through the same three points draws the edge.
    function appendArrows(fragment, scale) {
      const f = Math.max(sizeFactor(scale), SIZE_MIN_LINE) / Math.max(.01, scale);
      map.querySelectorAll(".route-arrow").forEach(function(arrow) {
        const transform = (arrow.getAttribute("transform") || "") + " scale(" + f.toFixed(4) + ")";
        const copy = arrow.cloneNode(true);
        stripIds(copy);
        copy.setAttribute("class", "schematic-route-arrow");
        copy.setAttribute("transform", transform);
        copy.setAttribute("stroke", "none");
        copy.setAttribute("pointer-events", "none");
        fragment.appendChild(copy);
        const edge = document.createElementNS(NS, "polyline");
        edge.setAttribute("class", "schematic-route-arrow-edge");
        edge.setAttribute("points", arrow.getAttribute("points") || "");
        edge.setAttribute("transform", transform);
        ["stroke-width", "stroke-linejoin", "opacity", "data-route-id"].forEach(function(name) {
          const v = arrow.getAttribute(name);
          if (v !== null) edge.setAttribute(name, v);
        });
        // The realistic edge is the asphalt's colour (2026-12-10); here it
        // stays dark against the darker schematic road.
        edge.setAttribute("stroke", SCHEMATIC_ARROW_EDGE);
        edge.setAttribute("stroke-linecap", "butt");
        edge.setAttribute("pointer-events", "none");
        fragment.appendChild(edge);
      });
    }

    function rebuildOverlay() {
      overlay.innerHTML = "";
      syncOverlayViewBox();
      if (!enabled) return;
      applySizes(screenScale());
      const f = document.createDocumentFragment();
      map.querySelectorAll(".route-line").forEach(function(line) {
        const casing = line.cloneNode(true);
        stripIds(casing); casing.setAttribute("class", "schematic-route-casing"); casing.removeAttribute("opacity"); casing.setAttribute("pointer-events", "none"); f.appendChild(casing);
        const copy = line.cloneNode(true);
        stripIds(copy); copy.setAttribute("class", "schematic-route-line"); copy.removeAttribute("opacity"); copy.setAttribute("pointer-events", "none"); f.appendChild(copy);
      });
      // Stops come AFTER route lines, so their road-coloured fill masks the
      // routes beneath them. Labels live above both, and above the buses, in
      // the shared map text layer (maps/map-labels.js). Direction arrows sit
      // between the lines and the stops.
      appendArrows(f, screenScale());
      appendSchematicStops(f);
      overlay.appendChild(f);
    }

    function screenScale() {
      try {
        const ctm = (typeof cachedScreenCTM === "function" ? cachedScreenCTM(dyn) : dyn.getScreenCTM());
        if (!ctm) return 1;
        const s = (Math.hypot(ctm.a, ctm.b) + Math.hypot(ctm.c, ctm.d)) / 2;
        return s > 0 && Number.isFinite(s) ? s : 1;
      } catch (_) { return 1; }
    }

    function rememberDot(dot, position) {
      dot.classList.add("schematic-passenger-dot");
      if (!dot.dataset.schematicBaseR) {
        const r = Number(dot.getAttribute("r"));
        if (r > 0) dot.dataset.schematicBaseR = String(r);
      }
      if (position && dot.dataset.schematicBaseCx === undefined) {
        const x = Number(dot.getAttribute("cx")), y = Number(dot.getAttribute("cy"));
        if (Number.isFinite(x) && Number.isFinite(y)) {
          dot.dataset.schematicBaseCx = String(x); dot.dataset.schematicBaseCy = String(y);
        }
      }
    }

    function schematicPassengerRadius(scale) {
      const base = Number(PASSENGER_DOT_R) || 2.9;
      return Math.max(base * 1.15, MIN_PASSENGER_R_PX * passengerUnit(scale));
    }

    function dotRadius(dot, scale) {
      rememberDot(dot, false);
      const base = Number(dot.dataset.schematicBaseR || dot.getAttribute("r"));
      return base > 0 ? Math.max(base * 1.15, MIN_PASSENGER_R_PX * passengerUnit(scale)) : 0;
    }

    function busDotRadius(scale) {
      // A rider is the same dot as a waiting passenger, drawn at 80% so a
      // full bus can still be counted.
      return BUS_RIDER_SCALE * schematicPassengerRadius(scale);
    }

    function busDotPitch(scale) {
      // Preserve the established 10x3 square seat-centre lattice exactly.
      // Enlarging the dots therefore increases their overlap without moving
      // any seat centres.
      return BUS_GRID_PITCH_PX * busUnit(scale);
    }

    // Bus geometry in map units at this screen scale, along (al) and across
    // (ac) the bus: the interior's half length and half width, which hold the
    // 10x3 seat grid with a margin, and the frame's widths.
    function busGeometry(scale) {
      const u = busUnit(scale), p = busDotPitch(scale);
      const seat = (BUS_SEAT_R_PX + BUS_SEAT_GAP_PX) * u;
      return { hl:(BUS_GRID_COLS - 1) / 2 * p + seat, hs:(BUS_GRID_ROWS - 1) / 2 * p + seat,
        side:BUS_SIDE_PX * u, front:BUS_FRONT_PX * u, rear:BUS_REAR_PX * u };
    }

    // Width of a schematic bus at this screen scale. Shared with the
    // waiting-passenger layout, which needs it even before any bus exists on
    // the map (window.schematicBusShortSide).
    function busShortSide(scale) {
      const g = busGeometry(scale);
      return 2 * (g.hs + g.side);
    }

    function setDot(dot, scale, x, y) {
      rememberDot(dot, x !== undefined && y !== undefined);
      const r = dotRadius(dot, scale);
      if (r > 0) dot.setAttribute("r", r.toFixed(2));
      if (x !== undefined && y !== undefined) {
        dot.setAttribute("cx", Number(x).toFixed(2)); dot.setAttribute("cy", Number(y).toFixed(2));
      }
    }

    function setBusDot(dot, scale, x, y) {
      rememberDot(dot, true);
      dot.classList.add("schematic-bus-passenger-dot");
      dot.setAttribute("r", busDotRadius(scale).toFixed(2));
      dot.setAttribute("cx", Number(x).toFixed(2));
      dot.setAttribute("cy", Number(y).toFixed(2));
    }

    function restoreDot(dot, position) {
      if (dot.dataset.schematicBaseR) dot.setAttribute("r", Number(dot.dataset.schematicBaseR).toFixed(2));
      if (position && dot.dataset.schematicBaseCx !== undefined && dot.dataset.schematicBaseCy !== undefined) {
        dot.setAttribute("cx", Number(dot.dataset.schematicBaseCx).toFixed(2));
        dot.setAttribute("cy", Number(dot.dataset.schematicBaseCy).toFixed(2));
      }
      dot.classList.remove("schematic-bus-passenger-dot");
      delete dot.dataset.schematicLayoutKey;
    }

    function bodyElement(bus) {
      const children = Array.from(bus.children || []);
      return children.find(function(el) { return el.tagName && el.tagName.toLowerCase() === "image"; }) ||
        children.find(function(el) {
          if (!el.tagName || el.tagName.toLowerCase() !== "rect") return false;
          return !el.classList.contains("schematic-bus-body") &&
            !el.classList.contains("schematic-bus-frame");
        }) || null;
    }

    function busDots(bus) {
      return Array.from(bus.children || []).filter(function(el) { return el.tagName && el.tagName.toLowerCase() === "circle"; });
    }

    function clearBusParts(bus) {
      bus.querySelectorAll(".schematic-bus-body,.schematic-bus-frame").forEach(function(el) { el.remove(); });
      bus.__schematicGeometrySig = null;
    }

    function busParts(bus) {
      let body = bus.querySelector(".schematic-bus-body"), frame = bus.querySelector(".schematic-bus-frame");
      if (body && frame) return { body:body, frame:frame };
      clearBusParts(bus);
      body = document.createElementNS(NS, "path"); body.setAttribute("class", "schematic-bus-body");
      frame = document.createElementNS(NS, "path"); frame.setAttribute("class", "schematic-bus-frame");
      frame.setAttribute("fill-rule", "evenodd");
      bus.insertBefore(body, bus.firstChild);
      bus.appendChild(frame);
      return { body:body, frame:frame };
    }

    // The interior colour: the route colour mixed into the dark base.
    function interiorColour(color) {
      const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || "").trim());
      const base = BUS_INTERIOR_BASE;
      if (!m) return "rgb(" + base.join(",") + ")";
      let hex = m[1];
      if (hex.length === 3) hex = hex.split("").map(function(c) { return c + c; }).join("");
      const n = parseInt(hex, 16), rgb = [n >> 16 & 255, n >> 8 & 255, n & 255];
      return "rgb(" + rgb.map(function(c, i) { return Math.round(base[i] + (c - base[i]) * BUS_INTERIOR_TINT); }).join(",") + ")";
    }

    // A closed outline from the rear corners to a rounded front: the front
    // is half an ellipse starting at x0, `depth` deep, as wide as the bus.
    function busOutline(rearX, x0, half, depth) {
      const pts = [[rearX, -half]];
      const n = 12;
      for (let i = 0; i <= n; i++) {
        const t = -Math.PI / 2 + Math.PI * i / n;
        pts.push([x0 + depth * Math.cos(t), half * Math.sin(t)]);
      }
      pts.push([rearX, half]);
      return pts;
    }

    function layoutBusDots(bus, bs, gridCx, gridCy, horizontal, scale) {
      const dots = busDots(bus);
      if (!dots.length) return;
      const spacing = busDotPitch(scale);
      const seatState = (bs && (bs.seatShown || bs.seatDisplay || bs.seatOccupied)) || [];
      const visibleSeats = [];
      for (let seat = 0; seat < BUS_GRID_COLS * BUS_GRID_ROWS; seat++) {
        if (seatState[seat]) visibleSeats.push(seat);
      }

      dots.forEach(function(dot, i) {
        const seat = visibleSeats[i];
        if (seat === undefined) return;
        const col = Math.floor(seat / BUS_GRID_ROWS), row = seat % BUS_GRID_ROWS;
        const along = (col - (BUS_GRID_COLS - 1) / 2) * spacing;
        const across = (row - (BUS_GRID_ROWS - 1) / 2) * spacing;
        setBusDot(dot, scale,
          horizontal ? gridCx + along : gridCx + across,
          horizontal ? gridCy + across : gridCy + along);
      });
    }

    function ensureBus(route, bs, scale) {
      const bus = bs && bs.svgGroup;
      if (!bus) return;
      let base = bus.__schematicBaseBody;
      if (!base || !base.isConnected || base.parentNode !== bus) {
        base = bodyElement(bus); bus.__schematicBaseBody = base; bus.__schematicGeometrySig = null;
      }
      if (!base) return;

      if (!enabled) {
        busDots(bus).forEach(function(dot) { restoreDot(dot, true); });
        if (base.__schematicOldDisplay !== undefined) { base.style.display = base.__schematicOldDisplay; delete base.__schematicOldDisplay; }
        clearBusParts(bus); return;
      }

      const x = Number(base.getAttribute("x")), y = Number(base.getAttribute("y")), w = Number(base.getAttribute("width")), h = Number(base.getAttribute("height"));
      if (![x,y,w,h].every(Number.isFinite) || !(w > 0) || !(h > 0)) return;
      if (base.__schematicOldDisplay === undefined) base.__schematicOldDisplay = base.style.display || "";
      base.style.display = "none";

      const dots = busDots(bus), sample = dots[0];
      if (sample) rememberDot(sample, true);
      const horizontal = w >= h;
      const cx = x + w / 2, cy = y + h / 2, color = route.color || "#ddb44f";
      const sig = [x,y,w,h,scale.toFixed(4),color].join("|");

      if (bus.__schematicGeometrySig !== sig) {
        bus.__schematicGeometrySig = sig;
        const p = busParts(bus), g = busGeometry(scale);
        // Local +X is the bus front (+Y for a vertical body), as for the
        // physical bus this replaces.
        const toPath = function(pts) {
          return "M" + pts.map(function(pt) {
            const px = horizontal ? cx + pt[0] : cx + pt[1], py = horizontal ? cy + pt[1] : cy + pt[0];
            return px.toFixed(2) + "," + py.toFixed(2);
          }).join("L") + "Z";
        };
        const half = g.hs + g.side;
        const inner = toPath(busOutline(-g.hl, g.hl, g.hs, g.hs * BUS_FRONT_INNER_BULGE));
        const outer = toPath(busOutline(-g.hl - g.rear, g.hl + g.front, half, half * BUS_FRONT_BULGE));
        p.body.setAttribute("d", inner);
        p.body.setAttribute("fill", interiorColour(color));
        p.frame.setAttribute("d", outer + inner);
        p.frame.setAttribute("fill", color);
      }

      layoutBusDots(bus, bs, cx, cy, horizontal, scale);
      // The frame stays on top of the riders, including ones added since.
      const frame = bus.querySelector(".schematic-bus-frame");
      if (frame && bus.lastElementChild !== frame) bus.appendChild(frame);
    }

    function scaleWaiting(scale) {
      const g = window.__travelerGroup;
      if (!g) return;
      g.querySelectorAll("circle.waiting-passenger-dot").forEach(function(dot) {
        rememberDot(dot, false);
        if (enabled) {
          const r = dotRadius(dot, scale);
          if (r > 0) dot.setAttribute("r", r.toFixed(2));
        } else {
          restoreDot(dot, false);
        }
      });
    }

    function scaleWalking(scale) {
      const g = window.__walkingTravelerGroup;
      if (!g) return;
      g.querySelectorAll("circle").forEach(function(dot) {
        rememberDot(dot,false);
        if (enabled) { const r = dotRadius(dot,scale); if (r>0) dot.setAttribute("r",r.toFixed(2)); }
        else restoreDot(dot,false);
      });
    }

    function updateTraffic() {
      const g = window.__trafficLightGroup;
      if (g) g.classList.toggle("schematic-traffic-context", enabled);
    }

    // Stroke widths are screen px (non-scaling strokes), so they follow the
    // size factor through custom properties on the map.
    // laneScale: the screen scale the route geometry (lane offsets, arrow size
    // and spacing) was last laid out at. That geometry is in map units
    // divided by the scale, so it goes stale whenever the scale changes,
    // even where the size factor is clamped and stays the same.
    let appliedSize = null, laneScale = null, laneRedrawQueued = false;
    function applySizes(scale) {
      const k = sizeFactor(scale), key = k.toFixed(3);
      if (key === appliedSize) return;
      appliedSize = key;
      const style = wrap.style;
      if (!style || typeof style.setProperty !== "function") return;
      const set = function(name, px) { style.setProperty(name, px.toFixed(2) + "px"); };
      // Route lines keep a little more weight than the rest on the smallest
      // maps: they are the diagram, and thinner ones read as hairlines.
      const kLine = Math.max(k, SIZE_MIN_LINE);
      set("--schematic-line-w", SCHEMATIC_ROUTE_LINE_PX * kLine);
      set("--schematic-casing-w", SCHEMATIC_ROUTE_CASING_PX * kLine);
      set("--schematic-stop-active-w", Math.max(1.2, SCHEMATIC_STOP_ACTIVE_STROKE_PX * k));
      set("--schematic-stop-inactive-w", Math.max(.8, SCHEMATIC_STOP_INACTIVE_STROKE_PX * k));
      const kp = Math.max(k, SIZE_MIN_PASSENGER);
      set("--schematic-bus-dot-outline-w", BUS_DOT_OUTLINE_PX * kp);
    }

    // Lane separation between routes sharing a street, in map units, for
    // the route geometry (routeLaneOffsetPx in game_with_real_city-8.html).
    function laneOffset() {
      const scale = screenScale();
      laneScale = scale;
      return clamp(SCHEMATIC_LANE_OFFSET_PX * unit(scale), SCHEMATIC_LANE_OFFSET_MIN, SCHEMATIC_LANE_OFFSET_MAX);
    }

    // Map labels in schematic view (owner, 2026-12-07: "feel free to change
    // the label size"). Place names lead and stop codes follow: the codes are
    // smaller and muted. Both shrink a little on maps shown small, never
    // below LABEL_MIN of the GUI size. The base is the GUI-sized map text
    // (--map-text-user-size, syncMapTextScreenSize), in map units.
    const LABEL_PLACE = 1.0, LABEL_CODE = 0.85, LABEL_MIN = 0.85;
    const labelStyle = document.createElement("style");
    labelStyle.id = "schematicLabelSizes";
    document.head.appendChild(labelStyle);
    let labelKey = "";
    function applyLabelSizes(scale) {
      const layer = document.getElementById("mapLabels");
      const base = layer && layer.style && typeof layer.style.getPropertyValue === "function" ?
        parseFloat(layer.style.getPropertyValue("--map-text-user-size")) : NaN;
      if (!(base > 0)) return;
      const f = Math.max(LABEL_MIN, Math.sqrt(sizeFactor(scale)));
      const key = base.toFixed(4) + "|" + f.toFixed(3);
      if (key === labelKey) return;
      labelKey = key;
      const sel = "#mapWrap.schematic-mode svg#mapLabels text";
      labelStyle.textContent =
        sel + ".place-centre-label{font-size:" + (base * f * LABEL_PLACE).toFixed(4) + "px!important}" +
        sel + ".node-label{font-size:" + (base * f * LABEL_CODE).toFixed(4) + "px!important;fill:var(--muted,#a1a69c)!important;font-weight:600!important}";
      // The label layout measures the text: lay it out again at the new size.
      if (typeof window.schematicLabelLayout === "function") window.schematicLabelLayout();
    }

    const LANE_SCALE_TOLERANCE = 0.01;
    function apply() {
      const scale = screenScale();
      applySizes(scale);
      applyLabelSizes(scale);
      // The route geometry was laid out for another size (a level load or a
      // resize changed the fitted scale after it was drawn): redraw it once.
      if (laneScale !== null && Math.abs(scale / laneScale - 1) > LANE_SCALE_TOLERANCE && !laneRedrawQueued && typeof renderMap === "function") {
        laneRedrawQueued = true;
        // Recorded here as well: with no route drawn, nothing else would,
        // and a redraw would be queued on every frame.
        requestAnimationFrame(function() { laneRedrawQueued = false; if (!enabled) return; laneScale = screenScale(); renderMap(); });
      }
      // simulatedRoutes(): grey retiring buses are drawn too and need the same scaling.
      try { simulatedRoutes().forEach(function(route) { (route.busStates || []).forEach(function(bs) { ensureBus(route,bs,scale); }); }); } catch (_) {}
      scaleWaiting(scale); scaleWalking(scale); updateTraffic();
    }

    button.addEventListener("click", function(e) {
      e.preventDefault(); e.stopPropagation();
      enabled = !enabled; updateButton();
      // A full renderMap(), not just rebuildOverlay()+apply(), because
      // route lines are drawn with a schematic-aware lane-separation
      // offset (routeLaneOffsetPx in game_with_real_city-8.html) --
      // rebuildOverlay() alone only re-clones whatever offset was already
      // baked into the physical layer's line coordinates as of the LAST
      // renderMap() call, which right after this toggle is still the
      // OTHER mode's. renderMap() re-runs drawRouteLines/
      // drawRouteArrows against the state `enabled` was just flipped
      // to; the wrapped renderMap below still calls rebuildOverlay()/
      // apply() itself once that's done, whenever schematic mode ends up
      // active, so nothing further is needed here either way.
      if (typeof renderMap === "function") renderMap();
      else { rebuildOverlay(); apply(); }
    });

    new MutationObserver(function(mutations) {
      if (mutations.some(function(m) { return m.attributeName === "viewBox" || m.attributeName === "preserveAspectRatio"; })) { syncOverlayViewBox(); if (enabled) apply(); }
    }).observe(map,{attributes:true,attributeFilter:["viewBox","preserveAspectRatio"]});

    if (typeof animate === "function") {
      const oldAnimate = animate;
      animate = function() { const result = oldAnimate.apply(this,arguments); if (enabled) apply(); return result; };
    }
    if (typeof renderMap === "function") {
      const oldRenderMap = renderMap;
      renderMap = function() { const result = oldRenderMap.apply(this,arguments); if (enabled) { rebuildOverlay(); apply(); } else syncOverlayViewBox(); return result; };
    }

    // Exposed so the route-drag overlay (maps/route-drag-edit.js, a
    // separate script/closure) can match this mode's own visual language
    // for a candidate preview instead of always drawing the physical
    // .route-line style, and so it can dim THIS layer's clone of the route
    // being dragged -- rebuildOverlay() above only reruns on renderMap(),
    // which doesn't happen mid-drag, so nothing else keeps this layer's
    // copy in sync with an in-progress edit the way the physical layer's
    // own .route-line/.route-arrow elements are kept in sync in place.
    // A no-op (and false) while schematic mode isn't the active view, so a
    // realistic-mode drag never touches this layer at all.
    window.schematicModeEnabled = function() { return enabled; };
    window.schematicBusShortSide = busShortSide;
    window.schematicSizeFactor = sizeFactor;
    window.schematicPassengerSizeFactor = passengerFactor;
    window.schematicBusSizeFactor = busFactor;
    window.schematicRouteLaneOffset = laneOffset;
    // The schematic route line's width in map units, for the arrow spacing
    // (routeArrowSpacing). Like the lane offset, it is read when the route
    // geometry is drawn, and a change of size redraws it (apply).
    window.schematicRouteLineWidth = function() {
      const scale = screenScale();
      laneScale = scale;
      return SCHEMATIC_ROUTE_LINE_PX * Math.max(sizeFactor(scale), SIZE_MIN_LINE) / Math.max(.01, scale);
    };
    window.schematicModeSetRouteDimmed = function(routeId, dimmed) {
      if (!enabled) return;
      overlay.querySelectorAll('[data-route-id="' + routeId + '"]').forEach(function(el) {
        el.classList.toggle("route-edit-old-route", dimmed);
      });
    };

    updateButton(); syncOverlayViewBox(); apply();
  }
})();