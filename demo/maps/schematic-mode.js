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
  const BUS_REAR_PX = 3.8;         // straight rear bar, heavier than the front (T1)
  const BUS_FRONT_BULGE = 0.35;    // depth of the rounded front / bus half-width
  const BUS_FRONT_INNER_BULGE = 0.3;
  const BUS_INTERIOR_BASE = [28, 33, 28], BUS_INTERIOR_TINT = 0.24;

  // A stop reads as an outlined slot in the street: the road's colour as
  // the schematic button's view drew it (removed 2026-12-23). Under the veil
  // the road beside it is a little darker, about #1e201d (DECISIONS.md
  // 2026-12-22).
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
  // How far outside a drawn stop marker a tap still means that stop, in
  // screen px (owner, 2026-12-23). Half of it while a route is being drawn,
  // when the street beside a stop is a target of its own.
  const STOP_TAP_REACH_TOUCH_PX = 12, STOP_TAP_REACH_MOUSE_PX = 4;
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
  function lerp(a, b, t) { return a + (b - a) * t; }

  // The realistic view's route lines and arrows on the way out (owner,
  // 2026-12-23: "the lines should be more exposed in a zoomed out view ...
  // gradually go towards the schematic view"; "the schematic isn't always
  // at 50%"; "do the arrows too, both size and spacing"). From 100% zoom to
  // where the map's blend into the schematic view begins (blendStart: 50% on
  // most maps and screens, the whole-map fit where that is closer, 75% for
  // 2002 on a desktop) the lines unmute (the 35% mix toward the road,
  // ROUTE_MUTE_MIX, goes to none) and widen from the realistic line (2.5 map
  // units) to the schematic line's screen width, and the arrows grow and
  // spread out to the schematic ones' size and spacing. The blend starts
  // from there, so it has no step. Where the blend begins at 100% or closer,
  // the approach runs over the quarter of zoom before it
  // (LINE_APPROACH_SPAN). Display only.
  const LINE_APPROACH_FROM = 1, LINE_APPROACH_SPAN = 1.25, LINE_APPROACH_FALLBACK_TO = .5;
  const REALISTIC_LINE_UNITS = 2.5;
  function lineApproachRange() {
    const zb = window.mapZoomBlend;
    const start = zb && typeof zb.blendStart === "function" ? Number(zb.blendStart()) : NaN;
    const to = start > 0 && Number.isFinite(start) ? start : LINE_APPROACH_FALLBACK_TO;
    return { from: Math.max(LINE_APPROACH_FROM, to * LINE_APPROACH_SPAN), to: to };
  }
  // 0 at the range's start and above, 1 at the blend's start and below,
  // smooth in the zoom's log.
  function lineApproach() {
    const z = typeof window.mapZoom === "function" ? Number(window.mapZoom()) : NaN;
    if (!(z > 0) || !Number.isFinite(z)) return 0;
    const r = lineApproachRange();
    const u = clamp(Math.log(r.from / z) / Math.log(r.from / r.to), 0, 1);
    return u * u * (3 - 2 * u);
  }
  // The line's width toward the schematic one, as drawn (lineWidthProgress):
  // read by routeArrowSpacing, so the arrows spread with the line.
  window.routeLineApproach = function() {
    const scale = typeof window.mapScreenScale === "function" ? Number(window.mapScreenScale()) : NaN;
    return scale > 0 && Number.isFinite(scale) ? lineWidthProgress(scale) : 0;
  };
  // The schematic arrow's size against the realistic one (ROUTE_ARROW_SIZE map
  // units), as appendArrows draws it at the schematic end.
  function schematicArrowScale(scale) { return Math.max(sizeFactor(scale), SIZE_MIN_LINE) / Math.max(.01, scale); }
  // The realistic line's width in screen px at this scale.
  // Never wider on screen than at 100% (owner, 2026-12-24: "a cap so the
  // line in realistic view won't get absolutely thicker than at 100%"): it
  // widens toward the schematic line only as far as that width; the arrows
  // follow how far it got (lineWidthProgress), the colour the zoom
  // (lineApproach), and the blend widens it the rest of the way.
  function realisticLinePx(scale) {
    const kLine = Math.max(sizeFactor(scale), SIZE_MIN_LINE), own = REALISTIC_LINE_UNITS * scale;
    const target = lerp(own, SCHEMATIC_ROUTE_LINE_PX * kLine, lineApproach());
    const zoom = typeof window.mapZoom === "function" ? Number(window.mapZoom()) : NaN;
    const cap = zoom > 0 && Number.isFinite(zoom) ? REALISTIC_LINE_UNITS * scale / zoom : Infinity;
    return Math.max(own, Math.min(target, cap));
  }
  // How far the line got from its own width toward the schematic one's, 0..1.
  function lineWidthProgress(scale) {
    const kLine = Math.max(sizeFactor(scale), SIZE_MIN_LINE), own = REALISTIC_LINE_UNITS * scale;
    const span = SCHEMATIC_ROUTE_LINE_PX * kLine - own;
    return span > 1e-6 ? clamp((realisticLinePx(scale) - own) / span, 0, 1) : lineApproach();
  }
  // The arrows' size in the realistic view, against ROUTE_ARROW_SIZE (read by
  // drawRouteArrows in game_with_real_city-8.html; each arrow keeps the
  // scale it was drawn at in data-arrow-scale). Their spacing follows the
  // line's width (routeArrowSpacing).
  window.routeArrowApproachScale = function() {
    const scale = typeof window.mapScreenScale === "function" ? Number(window.mapScreenScale()) : NaN;
    if (!(scale > 0) || !Number.isFinite(scale)) return 1;
    return lerp(1, schematicArrowScale(scale), lineWidthProgress(scale));
  };
  // How much of the realistic mute a line keeps (read by
  // realisticRouteDisplayColour in game_with_real_city-8.html).
  window.routeLineMuteShare = function() { return 1 - lineApproach(); };
  // The scenery picture's opacity: ease-out, because the dark schematic
  // picture reads as little more than a darker realistic map until well past
  // half opacity (measured: linear in pixel value).
  function sceneryFade(t) { const u = 1 - clamp(t, 0, 1); return 1 - u * u; }
  function smooth(e0, e1, x) { const u = clamp((x - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u); }

  // Zoom blend (docs/measurements/zoom-blend/NOTES.md): the only way into
  // the schematic view since 2026-12-23, when the schematic button's view on
  // a flat ground was removed. maps/map-view-controls.js turns zooming out past
  // the whole-map fit into t, 0 (realistic) to 1 (schematic), and calls
  // window.schematicBlend.set(t). At t = 1 this is the schematic view itself;
  // in between, the realistic map stays drawn underneath and:
  //  - a dark veil fades in over the map's own (baked) scenery
  //    (#mapZoomBlendBase); the cars and traffic lights fade out;
  //  - the route lines, arrows, stops, buses, passengers and labels are
  //    drawn once, with their widths, colours, sizes and positions part way.
  // One switch for what cannot blend in-between: the bus art, the label
  // typeface and the waiting-passenger queues change together here.
  const BLEND_SWITCH_T = 0.5;

  window.addEventListener("load", function() { setTimeout(initSchematicMode, 0); });

  function initSchematicMode() {
    const wrap = document.getElementById("mapWrap");
    const map = document.getElementById("map");
    const dyn = document.getElementById("mapDynamic");
    // Raised over the schematic layers (z-index 1) while blending: the
    // vehicles (#mapDynamic, 2) and, above them, the traffic lights, layover
    // clocks and patience bubbles (#mapDynamicTop, 4, as in the realistic
    // view), which otherwise sat under the schematic lines and buses there
    // (2026-12-24). They are above the labels (3) too, so a label never
    // hides them (2026-12-25); route editing (4, later in the page) stays
    // on top.
    function raiseDynamicLayers(on) {
      const top = document.getElementById("mapDynamicTop");
      [[dyn, "2"], [top, "4"]].forEach(function(l) {
        if (!l[0]) return;
        if (on) l[0].style.zIndex = l[1]; else l[0].style.removeProperty("z-index");
      });
    }
    if (!wrap || !map || !dyn || document.getElementById("schematicModeBtn")) return;

    const NS = "http://www.w3.org/2000/svg";
    let blendT = 0, blendLaneT = null, inBlendSet = false;
    // The screen scale the route geometry (lane offsets, arrow size and
    // spacing) was last laid out at. That geometry is in map units divided by
    // the scale, so a resize at the same t makes it stale, even where the
    // size factor is clamped and stays the same (PR #411 review; carried
    // over from the schematic button's view, 2026-12-23).
    let blendLaneScale = null;
    const LANE_SCALE_TOLERANCE = 0.01;
    // A gesture is moving the blend: work that only needs doing once it
    // rests (the label layout) is deferred.
    let blendMoving = false, labelLayoutPending = false;
    // t = 1 stays on the blend path (the realistic map underneath, under the
    // veil), so zooming in again needs no redraw.
    // The overlay and the restyled vehicles/passengers are drawn.
    function blending() { return blendT > 0; }
    // drawOverride: the t a layer is being drawn for (the gesture layer).
    let drawOverride = null;
    function viewT() { return drawOverride !== null ? drawOverride : blendT; }
    // A blend gesture under way: {t0}, the t drawn at rest when it began.
    let gesture = null;

    const style = document.createElement("style");
    style.textContent = `
      #mapSchematicTransit{position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none;z-index:1;shape-rendering:geometricPrecision}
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
      .schematic-stop-direction{fill:none;stroke-linecap:square;stroke-linejoin:miter;shape-rendering:geometricPrecision}
      .schematic-stop-direction-inactive{stroke-opacity:.62}
      .schematic-stop-inactive{stroke-opacity:.62;stroke-width:var(--schematic-stop-inactive-w,${SCHEMATIC_STOP_INACTIVE_STROKE_PX}px)!important}
      /* The blend: the in-between state and the schematic end. */
      #mapZoomBlendBase{position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none;z-index:1}
      #mapWrap.zoom-blend #mapZoomBlendBase{display:block;will-change:opacity,transform}
      #mapWrap.zoom-blend #mapSchematicTransit{display:block}
      #mapZoomBlendGesture{position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none;z-index:1;shape-rendering:geometricPrecision}
      #mapSchematicTransit.zb-scale *,#mapZoomBlendGesture.zb-scale *{vector-effect:none!important}
      #mapSchematicTransit.zb-bitmap-on > :not(.zb-bitmap){display:none!important}
      #mapZoomBlendVeil{position:absolute;inset:0;background:var(--bg,#111310);opacity:0;pointer-events:none;will-change:opacity;display:none}
      #mapWrap.zoom-blend #mapZoomBlendVeil{display:block}
      #mapWrap.zoom-blend #mapDynamic{z-index:2}
      #mapWrap.zoom-blend #mapDynamicTop{z-index:4}
      #mapWrap.zoom-blend .schematic-bus-body,#mapWrap.zoom-blend .schematic-bus-frame{stroke:none!important;shape-rendering:geometricPrecision}
      #mapWrap.zoom-blend #mapDynamic .schematic-bus-passenger-dot{stroke:var(--bg,#111310)!important;stroke-width:var(--schematic-bus-dot-outline-w,${BUS_DOT_OUTLINE_PX}px)!important;vector-effect:non-scaling-stroke}
      .zb-real-stop{pointer-events:none}
      /* Past half way the labels take the schematic type (map-labels.js). */
      #mapWrap.zb-late svg#mapLabels :is(.node-label,.node-sublabel){font-family:var(--sans)!important;paint-order:stroke;stroke:var(--bg,#111310)!important;stroke-width:2.2px!important;stroke-linejoin:miter;opacity:1!important}
      #mapWrap.zb-late svg#mapLabels .node-label{fill:var(--muted,#a1a69c)!important;font-weight:600!important}
      #mapWrap.zb-late svg#mapLabels .node-sublabel{font-weight:520!important}
      #mapWrap.zb-late svg#mapLabels .node-sublabel:not(.place-centre-label){fill:var(--muted,#a1a69c)!important}
    `;
    document.head.appendChild(style);

    const overlay = document.createElementNS(NS, "svg");
    overlay.id = "mapSchematicTransit";
    overlay.setAttribute("aria-hidden", "true");
    wrap.insertBefore(overlay, dyn);
    // The blend's schematic scenery, between the realistic map and the overlay.
    const baseLayer = document.createElementNS(NS, "svg");
    baseLayer.id = "mapZoomBlendBase";
    baseLayer.setAttribute("aria-hidden", "true");
    wrap.insertBefore(baseLayer, overlay);
    // During a blend gesture: the transit drawn as at t = 1, faded in over
    // the overlay as drawn at rest (only opacities change per frame).
    const gestureLayer = document.createElementNS(NS, "svg");
    gestureLayer.id = "mapZoomBlendGesture";
    gestureLayer.setAttribute("aria-hidden", "true");
    wrap.insertBefore(gestureLayer, dyn);
    // The doodle backdrop around the map fades under a veil of the
    // background colour (the schematic view has none): opacity only.
    const veil = document.createElement("div");
    veil.id = "mapZoomBlendVeil";
    veil.setAttribute("aria-hidden", "true");
    wrap.insertBefore(veil, wrap.firstChild);

    const button = document.createElement("button");
    button.id = "schematicModeBtn";
    button.type = "button";
    button.className = "icon-btn";
    button.textContent = "⌗";
    wrap.appendChild(button);

    // Zooming out always reaches the schematic, so the button is not shown
    // (owner, 2026-12-14): a click on it goes to the schematic end and back,
    // for the network picture and the checks.
    // (important: the rail's layout-shell.css shows its buttons with !important)
    if (typeof button.style.setProperty === "function") button.style.setProperty("display", "none", "important");
    function updateButton() { button.setAttribute("aria-pressed", blendT >= 1 ? "true" : "false"); }

    function syncOverlayViewBox() {
      const vb = map.getAttribute("viewBox");
      const pa = map.getAttribute("preserveAspectRatio");
      [overlay, baseLayer, gestureLayer].forEach(function(layer) {
        if (vb && layer.getAttribute("viewBox") !== vb) layer.setAttribute("viewBox", vb);
        if (pa) layer.setAttribute("preserveAspectRatio", pa);
      });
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

    let stopGeometry = { key: null, map: new Map() };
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
      const t = viewT();
      // Blend: from the realistic marker's size (drawStopNode) to the schematic one.
      const markShort = lerp(drawnShort, clamp(SCHEMATIC_STOP_SHORT_PX * u, drawnShort, Math.max(drawnShort, SCHEMATIC_STOP_MAX_SHORT)), t);
      const markLong = lerp(drawnLong, Math.max(drawnLong * markShort / drawnShort, markShort * SCHEMATIC_STOP_LONG_PX / SCHEMATIC_STOP_SHORT_PX), t);
      const corner = lerp(4, Math.min(SCHEMATIC_STOP_CORNER_PX * u, markShort / 2), t);
      if (t < 1) {
        // The realistic markers stay on top of the lines while they fade.
        const real = document.createElementNS(NS, "g");
        real.setAttribute("opacity", (1 - smooth(0, .7, t)).toFixed(3));
        map.querySelectorAll(".stop-marker").forEach(function(g) {
          const copy = g.cloneNode(true);
          stripIds(copy);
          copy.querySelectorAll("text,.node-hit").forEach(function(el) { el.remove(); });
          copy.setAttribute("class", "zb-real-stop");
          real.appendChild(copy);
        });
        fragment.appendChild(real);
        const g = document.createElementNS(NS, "g");
        g.setAttribute("opacity", smooth(.15, 1, t).toFixed(3));
        fragment.appendChild(g);
        fragment = g;
      }

      const lk = levelKey();
      if (stopGeometry.key !== lk) stopGeometry = { key: lk, map: new Map() };
      stopIds.forEach(function(nodeId) {
        let fp, orient, place, angle;
        try {
          // Fixed for a level: cached, since the blend redraws every frame.
          let g = stopGeometry.map.get(nodeId);
          if (!g) {
            const travel = typeof stopTravelDirection === "function" ? stopTravelDirection(nodeId) : null;
            g = { fp: stopFootprintRect(nodeId), orient: stopOrientation(nodeId),
              angle: travel && (travel[0] || travel[1]) ? Math.atan2(travel[1], travel[0]) * 180 / Math.PI : null };
            stopGeometry.map.set(nodeId, g);
          }
          fp = g.fp; orient = g.orient; angle = g.angle;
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
        const colour = (PLACE_COLORS && PLACE_COLORS[place]) || "#ddb44f";
        rect.setAttribute("stroke", colour);
        rect.setAttribute("pointer-events", "none");
        rect.setAttribute("data-stop-id", nodeId);
        fragment.appendChild(rect);
        // The lane's direction (owner, bucket list 14: "stop chevrons on
        // schematic view too"): the realistic marker's chevron (drawStopNode),
        // scaled with the marker, ahead of its centre in the direction of
        // travel; in the place colour, inactive stops as muted as their edge.
        if (angle !== null) {
          const k = markShort / drawnShort, along = (orient === "h" ? w : h) / 5;
          const chev = document.createElementNS(NS, "polyline");
          chev.setAttribute("class", "schematic-stop-direction" + (active.has(nodeId) ? "" : " schematic-stop-direction-inactive"));
          chev.setAttribute("points", "-3,-5 3,0 -3,5");
          chev.setAttribute("stroke", colour);
          chev.setAttribute("stroke-width", "2");
          chev.setAttribute("pointer-events", "none");
          chev.setAttribute("data-stop-id", nodeId);
          chev.setAttribute("transform", "translate(" + fp.cx.toFixed(1) + "," + fp.cy.toFixed(1) + ") rotate(" + angle.toFixed(0) + ") translate(" + along.toFixed(1) + ",0) scale(" + k.toFixed(3) + ")");
          fragment.appendChild(chev);
        }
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
      // Blend: the arrows' spacing is laid out with the route geometry, which
      // is redrawn only once a zoom rests (schematicBlend.set): until then
      // they grow no further than that spacing allows, or they bunch up.
      const ta = Math.min(viewT(), blending() && blendLaneT !== null ? blendLaneT : 0);
      // From the size each arrow was drawn at (the approach's, on the way out).
      const full = schematicArrowScale(scale);
      const realEdge = viewT() < .5;
      // The realistic arrows are one group per route (drawRouteArrows); each
      // arrow's points and transform are on the group as arrowShapes, drawn
      // at the group's data-arrow-scale.
      map.querySelectorAll(".route-arrow").forEach(function(group) {
        const rim = group.querySelector(".route-arrow-edge");
        const drawn = Number(group.getAttribute("data-arrow-scale")) > 0 ? Number(group.getAttribute("data-arrow-scale")) : 1;
        const f = lerp(drawn, full, ta) / drawn;
        (group.arrowShapes || []).forEach(function(shape) {
        const transform = shape.transform + " scale(" + f.toFixed(4) + ")";
        const copy = document.createElementNS(NS, "polygon");
        copy.setAttribute("points", shape.points);
        ["fill", "opacity", "data-route-id"].forEach(function(name) {
          const v = group.getAttribute(name);
          if (v !== null) copy.setAttribute(name, v);
        });
        copy.setAttribute("class", "schematic-route-arrow");
        copy.setAttribute("transform", transform);
        copy.setAttribute("stroke", "none");
        copy.setAttribute("pointer-events", "none");
        fragment.appendChild(copy);
        const edge = document.createElementNS(NS, "polyline");
        edge.setAttribute("class", "schematic-route-arrow-edge");
        edge.setAttribute("points", shape.points);
        edge.setAttribute("transform", transform);
        ["opacity", "data-route-id"].forEach(function(name) {
          const v = group.getAttribute(name);
          if (v !== null) edge.setAttribute(name, v);
        });
        ["stroke-width", "stroke-linejoin"].forEach(function(name) {
          const v = rim && rim.getAttribute(name);
          if (v !== null && v !== undefined) edge.setAttribute(name, v);
        });
        // The realistic edge is the asphalt's colour (2026-12-10); here it
        // stays dark against the darker schematic road.
        if (!realEdge) edge.setAttribute("stroke", SCHEMATIC_ARROW_EDGE);
        edge.setAttribute("stroke-linecap", "butt");
        edge.setAttribute("pointer-events", "none");
        fragment.appendChild(edge);
        });
      });
    }

    // Blend: a route line's colour part way from the realistic muted colour.
    function blendLineColour(line, t) {
      try {
        const id = line.getAttribute("data-route-id");
        const r = id !== null && routes.find(function(route) { return String(route.id) === id; });
        if (!r || !/^#[0-9a-f]{6}$/i.test(String(r.color))) return null;
        if (!ROUTE_DISPLAY.mutedColour || r.id === emphasisedRouteId) return r.color;
        return mixHexColours(r.color, ROAD_BASE_COLOR, ROUTE_MUTE_MIX * (1 - lineApproach()) * (1 - t));
      } catch (_) { return null; }
    }

    let overlayVersion = 0;
    function rebuildOverlay() {
      overlayVersion++;
      overlay.innerHTML = "";
      syncOverlayViewBox();
      if (!blending()) return;
      applySizes(screenScale());
      overlay.appendChild(overlayFragment());
    }
    function overlayFragment() {
      const t = viewT();
      const f = document.createDocumentFragment();
      map.querySelectorAll(".route-line").forEach(function(line) {
        const casing = line.cloneNode(true);
        stripIds(casing); casing.setAttribute("class", "schematic-route-casing"); casing.removeAttribute("opacity"); casing.setAttribute("pointer-events", "none");
        if (t < 1) casing.setAttribute("stroke-opacity", smooth(0, .6, t).toFixed(3));
        f.appendChild(casing);
        const copy = line.cloneNode(true);
        stripIds(copy); copy.setAttribute("class", "schematic-route-line"); copy.removeAttribute("opacity"); copy.setAttribute("pointer-events", "none");
        { const c = blendLineColour(line, t); if (c) copy.setAttribute("stroke", c); }
        f.appendChild(copy);
      });
      // Stops come AFTER route lines, so their road-coloured fill masks the
      // routes beneath them. Labels live above both, and above the buses, in
      // the shared map text layer (maps/map-labels.js). Direction arrows sit
      // between the lines and the stops.
      appendArrows(f, screenScale());
      appendSchematicStops(f);
      return f;
    }

    function screenScale() {
      // The camera's own scale needs no layout read (map-view-controls.js);
      // reading the CTM after the blend's writes forced a layout per frame.
      const known = typeof window.mapScreenScale === "function" ? Number(window.mapScreenScale()) : NaN;
      if (blending() && known > 0 && Number.isFinite(known)) return known;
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
      return base > 0 ? lerp(base, Math.max(base * 1.15, MIN_PASSENGER_R_PX * passengerUnit(scale)), viewT()) : 0;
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

    function layoutBusDots(bus, bs, gridCx, gridCy, horizontal, scale, sAl, sAc) {
      const dots = busDots(bus);
      if (!dots.length) return;
      const spacing = busDotPitch(scale);
      sAl = sAl || 1; sAc = sAc || 1;
      const seatState = (bs && (bs.seatShown || bs.seatDisplay || bs.seatOccupied)) || [];
      const visibleSeats = [];
      for (let seat = 0; seat < BUS_GRID_COLS * BUS_GRID_ROWS; seat++) {
        if (seatState[seat]) visibleSeats.push(seat);
      }

      dots.forEach(function(dot, i) {
        const seat = visibleSeats[i];
        if (seat === undefined) return;
        const col = Math.floor(seat / BUS_GRID_ROWS), row = seat % BUS_GRID_ROWS;
        const along = (col - (BUS_GRID_COLS - 1) / 2) * spacing * sAl;
        const across = (row - (BUS_GRID_ROWS - 1) / 2) * spacing * sAc;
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

      if (!blending() || viewT() < BLEND_SWITCH_T) {
        busDots(bus).forEach(function(dot) { restoreDot(dot, true); });
        if (base.__schematicOldDisplay !== undefined) { base.style.display = base.__schematicOldDisplay; delete base.__schematicOldDisplay; }
        if (base.__zbOpacity !== undefined) { base.removeAttribute("opacity"); delete base.__zbOpacity; }
        clearBusParts(bus); return;
      }

      const x = Number(base.getAttribute("x")), y = Number(base.getAttribute("y")), w = Number(base.getAttribute("width")), h = Number(base.getAttribute("height"));
      if (![x,y,w,h].every(Number.isFinite) || !(w > 0) || !(h > 0)) return;
      // Past the switch the bus is the schematic one outright.
      const t = 1;
      if (base.__schematicOldDisplay === undefined) base.__schematicOldDisplay = base.style.display || "";
      // Blend: the realistic body fades out under the schematic one.
      base.style.display = t >= 1 ? "none" : base.__schematicOldDisplay;
      const baseOpacity = t >= 1 ? "" : (1 - smooth(.1, .8, t)).toFixed(3);
      if (base.__zbOpacity !== baseOpacity) {
        base.__zbOpacity = baseOpacity;
        if (baseOpacity) base.setAttribute("opacity", baseOpacity); else base.removeAttribute("opacity");
      }

      const dots = busDots(bus), sample = dots[0];
      if (sample) rememberDot(sample, true);
      const horizontal = w >= h;
      const cx = x + w / 2, cy = y + h / 2, color = route.color || "#ddb44f";
      const sig = [x,y,w,h,scale.toFixed(4),color,t.toFixed(3)].join("|");
      const g0 = busGeometry(scale), half0 = g0.hs + g0.side;
      // Blend: the schematic body starts at the realistic body's size.
      const sAl = lerp((horizontal ? w : h) / (2 * g0.hl + g0.rear + g0.front + half0 * BUS_FRONT_BULGE), 1, t);
      const sAc = lerp((horizontal ? h : w) / (2 * half0), 1, t);

      if (bus.__schematicGeometrySig !== sig) {
        bus.__schematicGeometrySig = sig;
        const p = busParts(bus), g = g0;
        // Local +X is the bus front (+Y for a vertical body), as for the
        // physical bus this replaces.
        const toPath = function(pts) {
          return "M" + pts.map(function(pt) {
            const al = pt[0] * sAl, ac = pt[1] * sAc;
            const px = horizontal ? cx + al : cx + ac, py = horizontal ? cy + ac : cy + al;
            return px.toFixed(2) + "," + py.toFixed(2);
          }).join("L") + "Z";
        };
        const partOpacity = t >= 1 ? null : smooth(0, .6, t).toFixed(3);
        [p.body, p.frame].forEach(function(el) { if (partOpacity) el.setAttribute("opacity", partOpacity); else el.removeAttribute("opacity"); });
        const half = g.hs + g.side;
        const inner = toPath(busOutline(-g.hl, g.hl, g.hs, g.hs * BUS_FRONT_INNER_BULGE));
        const outer = toPath(busOutline(-g.hl - g.rear, g.hl + g.front, half, half * BUS_FRONT_BULGE));
        p.body.setAttribute("d", inner);
        p.body.setAttribute("fill", interiorColour(color));
        p.frame.setAttribute("d", outer + inner);
        p.frame.setAttribute("fill", color);
      }

      layoutBusDots(bus, bs, cx, cy, horizontal, scale, sAl, sAc);
      // The frame stays on top of the riders, including ones added since.
      const frame = bus.querySelector(".schematic-bus-frame");
      if (frame && bus.lastElementChild !== frame) bus.appendChild(frame);
    }

    function scaleWaiting(scale) {
      const g = window.__travelerGroup;
      if (!g) return;
      g.querySelectorAll("circle.waiting-passenger-dot").forEach(function(dot) {
        rememberDot(dot, false);
        if (blending()) {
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
        if (blending()) { const r = dotRadius(dot,scale); if (r>0) dot.setAttribute("r",r.toFixed(2)); }
        else restoreDot(dot,false);
      });
    }

    // Blend: what the realistic map draws above the veil, inside #mapDynamic,
    // and how much of each is left at t. The traffic lights and the cars fade
    // out early. The baked map's upper pictures (maps/map-bake.js: #mapShadow,
    // the shadows, the cars' and buses' included; #mapOver, the tree crowns
    // and roof parts that stand over a vehicle) fade as the veil comes in:
    // the ground picture under the veil holds the same trees and buildings,
    // and left on top they stayed bright at the schematic end, with the
    // hidden cars' shadows still driving about (owner, 2026-12-22).
    function blendSceneryLayers(t) {
      const cars = 1 - smooth(0, .55, t), upper = 1 - sceneryFade(t);
      const shadow = document.getElementById("mapShadow");
      const shadowBase = shadow ? Number(shadow.getAttribute("opacity")) : NaN;
      return [
        { el: window.__trafficLightGroup, o: cars },
        { el: dyn.querySelector(".private-cars"), o: cars },
        { el: shadow, o: upper * (shadowBase >= 0 && shadowBase <= 1 ? shadowBase : 1) },
        { el: document.getElementById("mapOver"), o: upper }
      ].filter(function(l) { return !!l.el; });
    }
    function updateTraffic() {
      if (gesture) return;
      // Faded right out they are not drawn at all: at no opacity each car
      // sheet and light picture was still a layer of its own, 19 layers on a
      // phone at the schematic end (tools/check-map-layers.cjs allows 14).
      const on = blending();
      blendSceneryLayers(blendT).forEach(function(l) {
        const o = on ? l.o.toFixed(3) : "";
        const d = o !== "" && Number(o) < .005 ? "none" : "";
        if (l.el.style.opacity !== o) l.el.style.opacity = o;
        if (l.el.style.display !== d) l.el.style.display = d;
      });
    }

    // Stroke widths are screen px (non-scaling strokes), so they follow the
    // size factor through custom properties on the map.
    let appliedSize = null;
    function applySizes(scale) {
      const k = sizeFactor(scale), t = viewT(), key = k.toFixed(3) + "|" + t.toFixed(3) + "|" + (t < 1 ? scale.toFixed(4) : "");
      if (key === appliedSize) return;
      appliedSize = key;
      const style = wrap.style;
      if (!style || typeof style.setProperty !== "function") return;
      // Blend: on the two layers that use them, not #mapWrap: an inherited
      // property changed there each frame restyled every map element.
      const names = ["--schematic-line-w", "--schematic-casing-w", "--schematic-stop-active-w", "--schematic-stop-inactive-w", "--schematic-bus-dot-outline-w"];
      if (!blending()) [overlay, dyn].forEach(function(el) { names.forEach(function(n) { el.style.removeProperty(n); }); });
      const set = function(name, px) {
        const target = !blending() ? style : name === "--schematic-bus-dot-outline-w" ? dyn.style : overlay.style;
        target.setProperty(name, px.toFixed(2) + "px");
      };
      // Route lines keep a little more weight than the rest on the smallest
      // maps: they are the diagram, and thinner ones read as hairlines.
      const kLine = Math.max(k, SIZE_MIN_LINE);
      // Blend: from the realistic line (2.5 map units, .route-line) and the
      // realistic stop's 2.1-unit border, in screen px.
      const realLine = realisticLinePx(scale), realStop = 2.1 * scale;
      set("--schematic-line-w", lerp(realLine, SCHEMATIC_ROUTE_LINE_PX * kLine, t));
      set("--schematic-casing-w", lerp(realLine, SCHEMATIC_ROUTE_CASING_PX * kLine, t));
      set("--schematic-stop-active-w", lerp(realStop, Math.max(1.2, SCHEMATIC_STOP_ACTIVE_STROKE_PX * k), t));
      set("--schematic-stop-inactive-w", lerp(realStop, Math.max(.8, SCHEMATIC_STOP_INACTIVE_STROKE_PX * k), t));
      const kp = Math.max(k, SIZE_MIN_PASSENGER);
      set("--schematic-bus-dot-outline-w", BUS_DOT_OUTLINE_PX * kp);
    }

    // Lane separation between routes sharing a street, in map units, for
    // the route geometry (routeLaneOffsetPx in game_with_real_city-8.html).
    function laneOffset() {
      const scale = screenScale();
      return clamp(SCHEMATIC_LANE_OFFSET_PX * unit(scale), SCHEMATIC_LANE_OFFSET_MIN, SCHEMATIC_LANE_OFFSET_MAX);
    }

    // Map labels in schematic view (owner, 2026-12-07: "feel free to change
    // the label size"). Place names lead and stop codes follow: the codes are
    // smaller and muted. The base is the map text (--map-text-user-size,
    // syncMapTextScreenSize), in map units, which already shrinks a little
    // on maps shown small, to 85% of the GUI size at most
    // (mapIconZoomFactor, owner 2026-12-23); its own shrink here would count
    // that twice.
    const LABEL_PLACE = 1.0, LABEL_CODE = 0.85;
    const labelStyle = document.createElement("style");
    labelStyle.id = "schematicLabelSizes";
    document.head.appendChild(labelStyle);
    let labelKey = "";
    function applyLabelSizes(scale) {
      const layer = document.getElementById("mapLabels");
      const base = layer && layer.style && typeof layer.style.getPropertyValue === "function" ?
        parseFloat(layer.style.getPropertyValue("--map-text-user-size")) : NaN;
      if (!(base > 0)) return;
      const f = 1;
      const t = viewT();
      const key = base.toFixed(4) + "|" + f.toFixed(3) + "|" + t.toFixed(3);
      if (key === labelKey) return;
      labelKey = key;
      if (blending()) {
        // Blend: one stylesheet reading custom properties on the label layer,
        // set per frame there (a stylesheet rewrite per frame restyled the
        // whole document).
        const css = "#mapWrap.zoom-blend svg#mapLabels text.place-centre-label{font-size:var(--zb-place-size)!important}" +
          "#mapWrap.zoom-blend svg#mapLabels text.node-label{font-size:var(--zb-code-size)!important}" +
          "#mapWrap.zb-late svg#mapLabels text.node-label{fill:var(--muted,#a1a69c)!important;font-weight:600!important}";
        if (labelStyle.textContent !== css) labelStyle.textContent = css;
        layer.style.setProperty("--zb-place-size", (base * lerp(1, f * LABEL_PLACE, t)).toFixed(3) + "px");
        layer.style.setProperty("--zb-code-size", (base * lerp(1, f * LABEL_CODE, t)).toFixed(3) + "px");
      }
      // The label layout measures the text: lay it out again at the new size,
      // once a blend gesture rests (it costs most of a gesture frame).
      labelLayoutPending = true;
      flushLabelLayout();
    }
    function flushLabelLayout() {
      if (!labelLayoutPending || (blending() && blendMoving)) return;
      labelLayoutPending = false;
      if (typeof window.schematicLabelLayout === "function") window.schematicLabelLayout();
    }

    function apply() {
      // During a blend gesture everything stays as drawn at its start (the
      // zoom preview scales it): the live scale would rewrite the widths,
      // label sizes and every bus each frame.
      const scale = gesture ? gesture.scale : screenScale();
      if (!gesture) { applySizes(scale); applyLabelSizes(scale); }
      // simulatedRoutes(): grey retiring buses are drawn too and need the same scaling.
      try { simulatedRoutes().forEach(function(route) { (route.busStates || []).forEach(function(bs) { ensureBus(route,bs,scale); }); }); } catch (_) {}
      scaleWaiting(scale); scaleWalking(scale); updateTraffic();
    }

    let zoomBeforeSchematic = null;
    button.addEventListener("click", function(e) {
      e.preventDefault(); e.stopPropagation();
      // Zooms all the way out, or back to where the player was.
      const zb = window.mapZoomBlend;
      if (!zb) return;
      if (zb.t() < 1) { zoomBeforeSchematic = zb.zoom(); zb.setT(1); }
      else zb.setZoom(zoomBeforeSchematic || zb.fitZoom());
    });

    new MutationObserver(function(mutations) {
      if (mutations.some(function(m) { return m.attributeName === "viewBox" || m.attributeName === "preserveAspectRatio"; })) { syncOverlayViewBox(); if (blending()) apply(); }
    }).observe(map,{attributes:true,attributeFilter:["viewBox","preserveAspectRatio"]});

    if (typeof animate === "function") {
      const oldAnimate = animate;
      animate = function() { const result = oldAnimate.apply(this,arguments); if (blending()) apply(); return result; };
    }
    if (typeof renderMap === "function") {
      const oldRenderMap = renderMap;
      renderMap = function() {
        const result = oldRenderMap.apply(this,arguments);
        applyRealisticLines(true);
        if (blending()) { rebuildOverlay(); apply(); } else syncOverlayViewBox();
        return result;
      };
    }
    // The realistic lines' width and colour for the zoom (lineApproach),
    // set on the few drawn line elements themselves: a property inherited
    // from #map restyled every map element. Their colour is the one
    // realisticRouteDisplayColour gives at this zoom.
    let realisticLineKey = "", realisticLineTimer = null, realisticArrowStep = null;
    function cameraScale() { return typeof window.mapScreenScale === "function" ? Number(window.mapScreenScale()) : NaN; }
    function applyRealisticLines(force) {
      const scale = cameraScale();
      if (!(scale > 0) || !Number.isFinite(scale)) return;
      const units = realisticLinePx(scale) / scale, mute = (1 - lineApproach()).toFixed(2);
      const key = units.toFixed(3) + "|" + mute;
      if (!force && key === realisticLineKey) return;
      const muteChanged = force || realisticLineKey.split("|")[1] !== mute;
      // The arrows' size and spacing: drawn again, in place, when the
      // approach has moved on by 2% (at rest, outside the blend, whose own
      // redraws lay them out).
      const arrowStep = Math.round(lineWidthProgress(scale) * 50);
      if (!force && !blending() && arrowStep !== realisticArrowStep && typeof window.redrawRouteArrows === "function") {
        try { window.redrawRouteArrows(map); } catch (_) {}
      }
      realisticArrowStep = arrowStep;
      realisticLineKey = key;
      const width = units.toFixed(3);
      map.querySelectorAll(".route-line").forEach(function(line) {
        if (line.style.strokeWidth !== width) line.style.strokeWidth = width;
      });
      if (!muteChanged || typeof realisticRouteDisplayColour !== "function") return;
      try {
        routes.forEach(function(r) {
          const colour = realisticRouteDisplayColour(r.color, r.id);
          map.querySelectorAll('[data-route-id="' + r.id + '"]').forEach(function(el) {
            if (el.classList.contains("route-line")) { if (el.getAttribute("stroke") !== colour) el.setAttribute("stroke", colour); }
            else if (el.classList.contains("route-arrow")) { if (el.getAttribute("fill") !== colour) el.setAttribute("fill", colour); }
          });
        });
      } catch (_) {}
    }
    // Once the camera rests: during a pinch or wheel preview the map is moved
    // and scaled as a picture, and a change inside it would draw it again on
    // every frame.
    window.addEventListener("mapcamerachange", function() {
      if (realisticLineTimer !== null) clearTimeout(realisticLineTimer);
      realisticLineTimer = setTimeout(function() { realisticLineTimer = null; applyRealisticLines(false); }, 120);
    });
    // For the drag preview (maps/route-drag-edit.js): the realistic line's
    // width in map units at this zoom.
    window.realisticRouteLineUnits = function() {
      const scale = cameraScale();
      return scale > 0 && Number.isFinite(scale) ? realisticLinePx(scale) / scale : REALISTIC_LINE_UNITS;
    };

    // The schematic view is on screen: the blend's schematic end.
    window.schematicViewShown = function() { return blendT >= 1; };
    // The stop a tap at this screen point means in the schematic view, as its
    // tile, or null: the drawn marker whose edge is nearest within reach (on
    // overlapping markers, the nearest centre). The markers are drawn larger than the stop's own tile and shrink to
    // a few px on a phone, so the tile under the finger is too strict. Just
    // outside a marker, a bus nearer than the stop keeps its tap (follow).
    // Asked by the click below, the press cue, the hover circle, bus follow
    // and a tap on a route's line, so all of them agree.
    let tapPointer = "mouse";
    window.addEventListener("pointerdown", function(e) { tapPointer = e.pointerType || "mouse"; }, true);
    window.schematicTapStop = function(clientX, clientY, pointerType) {
      if (!window.schematicDragLook()) return null;
      const p = clientToSvgPoint(map, clientX, clientY), s = screenScale();
      if (!p) return null;
      let drawingNow = false;
      try { drawingNow = !!drawing; } catch (_) {}
      const reach = ((pointerType || tapPointer) === "mouse" ? STOP_TAP_REACH_MOUSE_PX : STOP_TAP_REACH_TOUCH_PX) * (drawingNow ? .5 : 1);
      let best = null;
      overlay.querySelectorAll(".schematic-stop[data-stop-id]").forEach(function(el) {
        const n = function(name) { return Number(el.getAttribute(name)); };
        const w = n("width") / 2, h = n("height") / 2;
        const dx = Math.abs(p.x - n("x") - w), dy = Math.abs(p.y - n("y") - h);
        const edge = Math.hypot(Math.max(0, dx - w), Math.max(0, dy - h)) * s, centre = Math.hypot(dx, dy) * s;
        if (edge > reach || (best && (edge > best.edge || (edge === best.edge && centre >= best.centre)))) return;
        best = { id: el.getAttribute("data-stop-id"), edge: edge, centre: centre };
      });
      const tile = best && GRID_NODES[best.id];
      if (!tile) return null;
      if (best.edge > 0 && !drawingNow && window.GoodServiceBusFollow) {
        const bus = window.GoodServiceBusFollow.busAt(clientX, clientY);
        if (bus && Math.hypot(bus.drawnAt.x - p.x, bus.drawnAt.y - p.y) * s < best.centre) return null;
      }
      return [tile[0], tile[1]];
    };
    // Capture: before the map's own handlers, which read the tile under the
    // point. A pan's click never gets here (maps/map-view-controls.js).
    map.addEventListener("click", function(e) {
      if (e.button !== 0 || (e.target && e.target.closest && e.target.closest(".stop-marker"))) return;
      const tile = window.schematicTapStop(e.clientX, e.clientY, e.pointerType);
      if (!tile) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      handleMapTileClick(tile[0], tile[1], map);
    }, true);
    window.zoomBlendT = function() { return blending() ? blendT : 0; };
    // The screen scale a blend gesture froze its drawing at, or null.
    window.zoomBlendFrozenScale = function() { return gesture ? gesture.scale : null; };

    // ---- Zoom blend -------------------------------------------------------
    // The schematic ground is the map's own baked scenery, darkened (owner,
    // 2026-12-14: the city the player zoomed out of, not a different one): a
    // translucent dark veil over the realistic map, which stays drawn
    // underneath. No picture and no filter, so it is there at once; where no
    // bake applies it darkens the live map the same way. The owner picked it
    // over a greyed bitmap of the bake (DECISIONS.md 2026-12-14). It fades in
    // with the blend (sceneryFade).
    const BASE_VEIL_OPACITY = 0.72;   // the veil at t = 1
    let baseKey = null;
    function levelKey() {
      try { return currentLevelIndex + "|" + [VIEW_BOX.x, VIEW_BOX.y, VIEW_BOX.w, VIEW_BOX.h].join(","); } catch (_) { return null; }
    }
    function stageRect(vb, fill, opacity) {
      // The view's background, past the map's edges too (stage padding).
      const r = document.createElementNS(NS, "rect");
      r.setAttribute("x", String(vb.x - vb.w)); r.setAttribute("y", String(vb.y - vb.h));
      r.setAttribute("width", String(vb.w * 3)); r.setAttribute("height", String(vb.h * 3));
      r.setAttribute("fill", fill);
      if (opacity !== undefined) r.setAttribute("fill-opacity", String(opacity));
      return r;
    }
    function buildBase() {
      const key = levelKey();
      if (!baseLayer || !key || key === baseKey) return;
      const startedAt = performance.now();
      baseKey = key;
      baseLayer.innerHTML = "";
      baseLayer.appendChild(stageRect(VIEW_BOX, "#111310", BASE_VEIL_OPACITY));
      window.__zoomBlendBaseKind = "veil";
      window.__zoomBlendBaseMs = window.__zoomBlendBaseShownMs = performance.now() - startedAt;
    }
    function updateBlendClasses() {
      wrap.classList.toggle("zoom-blend", blending());
      wrap.classList.toggle("zb-late", blending() && blendT >= BLEND_SWITCH_T);
    }
    // The cheap per-frame part: opacities, widths, sizes, label offsets.
    function setOpacity(el, v) {
      if (!el) return;
      const o = v === null || v === undefined ? "" : clamp(v, 0, 1).toFixed(3);
      if (el.style.opacity !== o) el.style.opacity = o;
    }
    function applyBlend() {
      const fade = blending() ? sceneryFade(blendT) : 0;
      const o = blending() ? fade.toFixed(3) : "";
      if (baseLayer.style.opacity !== o) baseLayer.style.opacity = o;
      setOpacity(veil, blending() ? fade : null);
      updateBlendClasses();
      rebuildOverlay();
      apply();
      if (typeof window.schematicLabelBlend === "function") window.schematicLabelBlend();
    }
    window.schematicBlend = {
      // moving: a gesture is still under way (preview frames): skip the
      // route-geometry redraw until it rests.
      set: function(t, moving) {
        t = clamp(Number(t) || 0, 0, 1);
        if (t < .002) t = 0; else if (t > .998) t = 1;
        if (inBlendSet) { blendT = t; return; }
        // A gesture: only opacities change until it rests.
        if (moving) { gestureFrame(t); return; }
        inBlendSet = true;
        blendMoving = false;
        try {
          endGesture();
          const wasBlend = blending();
          blendT = t;
          const nowBlend = blending();
          updateButton();
          if (!nowBlend && baseKey !== levelKey() && !baseQueued) {
            // The schematic ground, made while idle so a gesture never waits for it.
            baseQueued = true;
            setTimeout(function() {
              baseQueued = false;
              if (gesture || blending() || baseKey === levelKey()) return;
              buildBase();
            }, 400);
          }
          if (nowBlend !== wasBlend) {
            if (nowBlend) buildBase();
            updateBlendClasses();
            blendLaneT = t; blendLaneScale = screenScale();
            if (typeof renderMap === "function") renderMap();
            applyBlend();
            return;
          }
          if (!nowBlend) return;
          const scale = screenScale();
          if (!moving && typeof renderMap === "function" && (Math.abs(t - blendLaneT) > .02 ||
              (blendLaneScale !== null && Math.abs(scale / blendLaneScale - 1) > LANE_SCALE_TOLERANCE))) {
            // The lane offsets and arrow spacing are part way too: redraw the
            // route layers (the static map is kept) once the zoom rests.
            blendLaneT = t; blendLaneScale = scale;
            renderMap();
          }
          applyBlend();
          flushLabelLayout();
        } finally { inBlendSet = false; scheduleBitmaps(); }
      },
      t: function() { return viewT(); },
    };
    let baseQueued = false;

    // The transit as bitmaps for the next gesture: the overlay as drawn at
    // rest and as at t = 1, rendered while idle. A gesture shows these
    // instead of the vector layers, which were rasterized again at every
    // scale of the zoom preview (most of a gesture frame on map 5002).
    let bitmaps = null, bitmapTimer = 0, bitmapJob = 0;
    function scheduleBitmaps() {
      if (!window.mapZoomBlend) return;
      clearTimeout(bitmapTimer);
      bitmapTimer = setTimeout(makeBitmaps, 300);
    }
    function widthsCss(w) {
      const n = function(v) { return v.toFixed(3); };
      return ".schematic-route-casing,.schematic-route-line{fill:none;stroke-linecap:butt;stroke-linejoin:miter}" +
        ".schematic-route-casing{stroke:#111310;stroke-width:" + n(w.casing) + "}" +
        ".schematic-route-line{stroke-width:" + n(w.line) + "}" +
        ".schematic-route-arrow-edge{fill:none}" +
        ".schematic-stop{fill:" + SCHEMATIC_STOP_ROAD_FILL + ";fill-opacity:1;stroke-dasharray:none}" +
        ".schematic-stop-active{stroke-width:" + n(w.active) + "}" +
        ".schematic-stop-inactive{stroke-opacity:.62;stroke-width:" + n(w.inactive) + "}";
    }
    // Screen-px widths in map units at this scale; t = 1's, or the overlay's own.
    function widthsAt(scale, fromOverlay) {
      const k = sizeFactor(scale), kLine = Math.max(k, SIZE_MIN_LINE);
      const px = fromOverlay ? function(name, def) { const v = parseFloat(overlay.style.getPropertyValue(name)); return v > 0 ? v : def; } : function(_, def) { return def; };
      return { line: px("--schematic-line-w", SCHEMATIC_ROUTE_LINE_PX * kLine) / scale,
        casing: px("--schematic-casing-w", SCHEMATIC_ROUTE_CASING_PX * kLine) / scale,
        active: px("--schematic-stop-active-w", Math.max(1.2, SCHEMATIC_STOP_ACTIVE_STROKE_PX * k)) / scale,
        inactive: px("--schematic-stop-inactive-w", Math.max(.8, SCHEMATIC_STOP_INACTIVE_STROKE_PX * k)) / scale };
    }
    function rasterize(markup, css, box, scale, done) {
      const dpr = window.devicePixelRatio || 1;
      const k = Math.min(scale * dpr, 4096 / Math.max(box[2], box[3]));
      const text = '<svg xmlns="' + NS + '" viewBox="' + box.join(" ") + '" width="' + Math.round(box[2] * k) + '" height="' + Math.round(box[3] * k) + '"><style>' + css + "</style>" + markup + "</svg>";
      const img = new Image();
      img.onload = function() {
        const c = document.createElement("canvas");
        c.width = Math.round(box[2] * k); c.height = Math.round(box[3] * k);
        const ctx = c.getContext("2d");
        if (!ctx) return done(null);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        c.toBlob(function(blob) { done(blob ? URL.createObjectURL(blob) : null); }, "image/png");
      };
      img.onerror = function() { URL.revokeObjectURL(img.src); done(null); };
      img.src = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    }
    function makeBitmaps() {
      if (gesture) return;
      const box = (overlay.getAttribute("viewBox") || "").split(/\s+/).map(Number);
      if (box.length !== 4 || !box.every(Number.isFinite)) return;
      const job = ++bitmapJob, version = overlayVersion, scale = screenScale(), startedAt = performance.now();
      const rest = blending() ? overlay.innerHTML : "";
      drawOverride = 1;
      let holder;
      try { holder = document.createElementNS(NS, "g"); holder.appendChild(overlayFragment()); } finally { drawOverride = null; }
      const next = { version: version, box: overlay.getAttribute("viewBox"), r: null, s: null };
      let pending = rest ? 2 : 1;
      const finish = function() {
        if (--pending) return;
        // A newer render has started: this one's bitmaps are not used.
        if (job !== bitmapJob) { [next.r, next.s].forEach(function(u) { if (u) URL.revokeObjectURL(u); }); return; }
        if (bitmaps) [bitmaps.r, bitmaps.s].forEach(function(u) { if (u) URL.revokeObjectURL(u); });
        bitmaps = next;
        window.__zoomBlendBitmapMs = performance.now() - startedAt;
      };
      rasterize(holder.innerHTML, widthsCss(widthsAt(scale, false)), box, scale, function(url) { next.s = url; finish(); });
      if (rest) rasterize(rest, widthsCss(widthsAt(scale, true)), box, scale, function(url) { next.r = url; finish(); });
    }
    function bitmapImage(url, box) {
      const b = box.split(" ").map(Number), img = document.createElementNS(NS, "image");
      img.setAttribute("class", "zb-bitmap");
      img.setAttribute("href", url);
      img.setAttribute("x", b[0]); img.setAttribute("y", b[1]); img.setAttribute("width", b[2]); img.setAttribute("height", b[3]);
      img.setAttribute("preserveAspectRatio", "none");
      return img;
    }

    function startGesture() {
      gesture = { t0: viewT(), scale: screenScale() };
      window.__zoomBlendGestures = (window.__zoomBlendGestures || 0) + 1;
      if (baseKey !== levelKey()) buildBase();
      const bm = bitmaps && bitmaps.version === overlayVersion && bitmaps.box === overlay.getAttribute("viewBox") &&
        bitmaps.s && (bitmaps.r || !blending()) ? bitmaps : null;
      if (bm) {
        // The prepared bitmaps stand in for both vector layers.
        gestureLayer.innerHTML = "";
        gestureLayer.appendChild(bitmapImage(bm.s, bm.box));
        if (bm.r) { overlay.classList.add("zb-bitmap-on"); overlay.appendChild(bitmapImage(bm.r, bm.box)); }
        gesture.bitmaps = true;
        window.__zoomBlendGestureBitmaps = (window.__zoomBlendGestureBitmaps || 0) + 1;
        syncOverlayViewBox();
        [baseLayer, overlay, gestureLayer].forEach(function(el) { el.style.display = "block"; el.style.willChange = "opacity, transform"; });
        raiseDynamicLayers(true);
        return;
      }
      // The transit as at t = 1, with its line widths, once per gesture.
      const scale = screenScale(), k = sizeFactor(scale), kLine = Math.max(k, SIZE_MIN_LINE);
      drawOverride = 1;
      let f;
      try { f = overlayFragment(); } finally { drawOverride = null; }
      gestureLayer.innerHTML = "";
      gestureLayer.appendChild(f);
      // Strokes that scale with the camera during the gesture (vector-effect
      // none, widths in map units at this scale): a non-scaling stroke under
      // the zoom preview's transform is drawn again every frame.
      const st = gestureLayer.style, u = function(px) { return (px / scale).toFixed(3) + "px"; };
      st.setProperty("--schematic-line-w", u(SCHEMATIC_ROUTE_LINE_PX * kLine));
      st.setProperty("--schematic-casing-w", u(SCHEMATIC_ROUTE_CASING_PX * kLine));
      st.setProperty("--schematic-stop-active-w", u(Math.max(1.2, SCHEMATIC_STOP_ACTIVE_STROKE_PX * k)));
      st.setProperty("--schematic-stop-inactive-w", u(Math.max(.8, SCHEMATIC_STOP_INACTIVE_STROKE_PX * k)));
      ["--schematic-line-w", "--schematic-casing-w", "--schematic-stop-active-w", "--schematic-stop-inactive-w"].forEach(function(name) {
        const px = parseFloat(overlay.style.getPropertyValue(name));
        if (px > 0) overlay.style.setProperty(name, u(px));
      });
      overlay.classList.add("zb-scale"); gestureLayer.classList.add("zb-scale");
      syncOverlayViewBox();
      // Shown directly, not by a class on #mapWrap (which restyles the map).
      [baseLayer, overlay, gestureLayer].forEach(function(el) { el.style.display = "block"; el.style.willChange = "opacity, transform"; });
      raiseDynamicLayers(true);
    }
    function gestureFrame(t) {
      if (!gesture) startGesture();
      const t0 = gesture.t0;
      // Zooming out past the rest state: the rest overlay gives way to the
      // t = 1 one. Zooming in: the rest overlay fades to show the realistic
      // map's own lines under the fading scenery picture.
      const w = t > t0 && t0 < 1 ? (t - t0) / (1 - t0) : 0;
      const r = t >= t0 ? 1 - w : (t0 > 0 ? t / t0 : 0);
      const fade = sceneryFade(t);
      // A layer at no opacity is taken off screen: every full-size layer left
      // on screen is composited each frame of the camera's zoom preview.
      showLayer(baseLayer, fade); showLayer(veil, fade);
      showLayer(overlay, r); showLayer(gestureLayer, w);
      blendSceneryLayers(t).forEach(function(l) { showLayer(l.el, l.o, ""); });
    }
    function showLayer(el, v, shown) {
      if (!el) return;
      const d = v < .005 ? "none" : shown === undefined ? "block" : shown;
      if (el.style.display !== d) el.style.display = d;
      setOpacity(el, v);
    }
    function endGesture() {
      if (!gesture) return;
      gesture = null;
      [baseLayer, overlay, gestureLayer, veil].forEach(function(el) { el.style.removeProperty("display"); el.style.removeProperty("will-change"); });
      overlay.classList.remove("zb-scale"); gestureLayer.classList.remove("zb-scale");
      overlay.classList.remove("zb-bitmap-on");
      overlay.querySelectorAll(".zb-bitmap").forEach(function(el) { el.remove(); });
      appliedSize = null;  // the overlay's widths go back to screen px
      blendSceneryLayers(0).forEach(function(l) { l.el.style.removeProperty("display"); });
      setOpacity(overlay, null); setOpacity(gestureLayer, null);
      // The rest state sets its own (applyBlend) if it is blending.
      setOpacity(baseLayer, null); setOpacity(veil, null);
      blendSceneryLayers(0).forEach(function(l) { setOpacity(l.el, null); });
      gestureLayer.innerHTML = "";
      raiseDynamicLayers(false);
    }
    window.schematicBusShortSide = busShortSide;
    window.schematicSizeFactor = sizeFactor;
    window.schematicPassengerSizeFactor = passengerFactor;
    window.schematicBusSizeFactor = busFactor;
    window.schematicRouteLaneOffset = laneOffset;
    // The schematic route line's width in map units, for the arrow spacing
    // (routeArrowSpacing). Like the lane offset, it is read when the route
    // geometry is drawn (schematicBlend.set, once a zoom rests).
    window.schematicRouteLineWidth = function() {
      const scale = screenScale();
      return SCHEMATIC_ROUTE_LINE_PX * Math.max(sizeFactor(scale), SIZE_MIN_LINE) / Math.max(.01, scale);
    };
    window.schematicModeSetRouteDimmed = function(routeId, dimmed) {
      if (!blending()) return;
      overlay.querySelectorAll('[data-route-id="' + routeId + '"]').forEach(function(el) {
        el.classList.toggle("route-edit-old-route", dimmed);
      });
    };

    // A route drag (maps/route-drag-edit.js) previews its candidate in the
    // look the map shows (owner, bucket list 9): the schematic one in the
    // schematic view and at the blend's schematic end (from the switch, as
    // the buses and labels), the realistic one otherwise.
    window.schematicDragLook = function() { return blendT >= BLEND_SWITCH_T; };
    // What the preview needs to look like a committed schematic route: the
    // line and casing widths in screen px as drawn now (in the blend they
    // live on this layer, not #mapWrap), and copies of the stop marks it
    // passes, drawn over it as committed routes run under their stops.
    window.schematicDragStyle = function() {
      const cs = getComputedStyle(overlay);
      const v = function(name) { return (cs.getPropertyValue(name) || "").trim(); };
      return { line: v("--schematic-line-w"), casing: v("--schematic-casing-w"),
        stopActive: v("--schematic-stop-active-w"), stopInactive: v("--schematic-stop-inactive-w") };
    };
    window.schematicStopMarks = function(stopIds) {
      const want = new Set(stopIds || []), out = [];
      overlay.querySelectorAll(".schematic-stop[data-stop-id],.schematic-stop-direction[data-stop-id]").forEach(function(el) {
        if (want.has(el.getAttribute("data-stop-id"))) out.push(el.cloneNode(true));
      });
      return out;
    };

    updateButton(); syncOverlayViewBox(); apply();
  }
})();