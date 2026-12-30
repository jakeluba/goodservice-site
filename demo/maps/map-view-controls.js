document.write('<script src="maps/schematic-mode.js?v=labels-20261225a"><\/script>');
document.write('<script src="maps/route-drag-pathfinder-gate.js?v=pan-20261020a"><\/script>');
document.write('<script src="maps/route-drag-edit.js?v=fpmerge-20261225a"><\/script>');
/* Two-level map camera: whole-map fit plus fixed-tile detail view.
   View-only: no route, timetable, simulation, passenger, or solver state changes. */
(function() {
  "use strict";

  const DETAIL_TILE_PX = 28;
  const ZOOM_SETTLE_MS = 200;
  // The smallest scale a zoom preview may show the drawn stage at.
  const PREVIEW_MIN_SCALE = 0.7;
  const PAN_THRESHOLD_PX = 4;

  window.addEventListener("load", function() {
    // Run after maps/index.js and the other visual extensions have installed
    // their wrappers, then wrap the final render/load/reset functions once.
    setTimeout(initMapViewControls, 0);
  });

  function initMapViewControls() {
    const mapWrap = document.getElementById("mapWrap");
    const svg = document.getElementById("map");
    const dynamicSvg = document.getElementById("mapDynamic");
    if (!mapWrap || !svg || !dynamicSvg || document.getElementById("mapViewBtn")) return;

    let mode = "fit";
    // Bound scenery coverage at the overview and raster enlargement at close-up.
    const RASTER_ZOOM_BUDGET = 2; // Reuse existing textures above 200%; avoid quadratic memory growth.
    // Up to 200% (owner, 2026-12-11: "After that pixels become too large").
    const REALISTIC_ZOOMS = [0.5, 0.6666666667, 0.8, 1, 1.25, 1.5, 2];
    let realisticZoom = 1;
    // Zoom blend: zooming out past the whole-map fit becomes the schematic
    // view (the only way into it since 2026-12-23; docs/measurements/
    // zoom-blend/NOTES.md). The zoom here is absolute: 28 * zoom / TILE CSS px
    // per map unit on every window, so a bus (VEHICLE_LENGTH) is
    // BUS_PX_PER_ZOOM * zoom CSS px long. The blend follows how big things
    // look (owner, 2026-12-14): fully realistic while a bus is at least
    // REALISTIC_BUS_PX (its size at 50%), fully schematic after zooming out
    // a further BLEND_LOG_SPAN (log), down to SCHEMATIC_BUS_PX (its size at a
    // 390 px phone's whole-map fit of the largest map, 5002).
    //  - The camera follows the zoom down to holdZoom(), the whole-map fit
    //    (or the level's opening zoom if that is further out).
    //  - Where that is still above the schematic size (a small map, a large
    //    window), the camera stops there and zooming further out, a
    //    "virtual" zoom below it, finishes the blend in place, the map full
    //    window; zooming in undoes t before the camera moves. The blend then
    //    starts at the hold zoom if that is above 50%, so it always spans
    //    BLEND_LOG_SPAN of zooming.
    //  - Released part way, t eases to the nearer end (snap).
    // realisticZoom is the zoom the input drives; cameraZoom() is where the
    // camera is. maps/schematic-mode.js draws the blend.
    const BUS_PX_PER_ZOOM = 2 * DETAIL_TILE_PX;          // VEHICLE_LENGTH (2 tiles) at zoom 1
    const REALISTIC_BUS_PX = BUS_PX_PER_ZOOM * 0.5;      // 28.0 px: 50%
    const SCHEMATIC_BUS_PX = BUS_PX_PER_ZOOM * 34 / (28 * (72 * 34 + 24) / 390);  // 10.7 px: 5002's fit at 390 px
    const BLEND_LOG_SPAN = Math.log(REALISTIC_BUS_PX / SCHEMATIC_BUS_PX);        // ln 2.61
    const SNAP_MS = 200;
    function fitZoom() {
      const fit = fitBox(), w = wrapWidth(), h = wrapHeight();
      let tileUnits; try { tileUnits = Number(TILE); } catch (err) { tileUnits = NaN; }
      if (!fit || !(w > 0) || !(h > 0) || !(tileUnits > 0)) return REALISTIC_ZOOMS[0];
      return tileUnits / (DETAIL_TILE_PX * Math.max(fit.w / w, fit.h / h));
    }
    // The level's computed opening zoom (a large window can open further out
    // than the fit; it must still open realistic).
    let openedAt = null;
    function holdZoom() { const fz = fitZoom(); return openedAt !== null ? Math.min(fz, openedAt) : fz; }
    function blendStart() { return Math.max(REALISTIC_BUS_PX / BUS_PX_PER_ZOOM, holdZoom()); }
    function blendEnd() { return blendStart() / Math.exp(BLEND_LOG_SPAN); }
    // True where the camera stops before things reach the schematic size.
    function inPlace() { return holdZoom() > blendEnd() * 1.001; }
    // The input's floor: the blend's end (or the hold zoom, were it further out).
    function floorZoom() { return Math.min(blendEnd(), holdZoom()); }
    function minZoom() { return floorZoom(); }
    function cameraZoom(z) {
      if (z === undefined) z = realisticZoom;
      return Math.max(z, holdZoom());
    }
    function blendT(z) {
      if (mode !== "detail") return 0;
      if (z === undefined) z = realisticZoom;
      return clamp(Math.log(blendStart() / Math.max(z, floorZoom())) / BLEND_LOG_SPAN, 0, 1);
    }
    function zoomAtT(t) { return blendStart() * Math.exp(-clamp(t, 0, 1) * BLEND_LOG_SPAN); }
    // From the blend's switch on (the bus art, typeface and queues turn
    // schematic: BLEND_SWITCH_T in maps/schematic-mode.js) the view is
    // schematic: centred and fixed.
    const SCHEMATIC_LOCK_T = 0.5;
    function schematicLocked() { return mode === "detail" && blendT() >= SCHEMATIC_LOCK_T; }
    function zoomSteps() {
      // One step across the blend (a part-way step would only snap back),
      // then the usual steps above it.
      return [zoomAtT(1), zoomAtT(0)].concat(REALISTIC_ZOOMS.filter(function(z) { return z > blendStart() * 1.04; }));
    }
    // Each level opens at the largest zoom step (up to 100%) that shows the
    // whole map in the area the panels leave free (cold tutorial review,
    // 2026-11-20: Level 2 did not fit 1280x720). Set on the first detail view
    // after a load, once the panels exist to measure.
    let openingZoomPending = true;
    // Once the player has zoomed, the next map keeps that zoom (owner,
    // 2026-12-13); until then each map opens at its opening view.
    let playerZoom = false;
    let zoomFrame = 0;
    let zoomSettle = 0;
    let zoomPreviewing = false;
    const touches = new Map();
    const heldPointers = new Set();
    let gestureZoom = null;
    let pinch = null;
    let pinching = false;
    let camera = null;
    let detailCenter = null;
    // The view rests on the aligned centre (alignedMid) until the player pans
    // or zooms about a point, and follows it as panels change size.
    let followCentre = false;
    // Where a resting view was when the player took it over (by panning or
    // zooming about a point): the panning limits still reach it, so a view
    // panned while a side panel was open stays put when the panel closes
    // (review of #461).
    let manualReach = null;
    function leaveRest() {
      if (followCentre && camera) manualReach = boxCenter(camera);
      followCentre = false;
    }
    // Following a moving point, a bus (maps/bus-follow.js; owner's bucket
    // list 2026-12, item 18): each frame the camera puts it where the
    // resting centre would be, in the area the panels leave free. A pan, a
    // level load, a reset or the whole-map view stops it; a zoom keeps it,
    // about the point. Far from the point (on starting, after a pinch) the
    // camera glides there instead of jumping.
    let follow = null, followFrame = 0;
    function stopFollow() {
      if (!follow) return;
      const done = follow.onStop;
      follow = null;
      if (followFrame) cancelAnimationFrame(followFrame);
      followFrame = 0;
      if (done) try { done(); } catch (err) {}
    }
    function followStep() {
      followFrame = 0;
      if (!follow) return;
      if (mode !== "detail" || schematicLocked()) { stopFollow(); return; }
      let point = null;
      try { point = follow.get(); } catch (err) { point = null; }
      if (!point) { stopFollow(); return; }
      const fit = fitBox();
      if (camera && fit && !pan && !pinching && wrapWidth() > 0) {
        const mid = alignedMid(fit, camera.w), fc = boxCenter(fit);
        const target = clampCenter({ x:point.x + mid.x - fc.x, y:point.y + mid.y - fc.y }, camera.w, camera.h);
        // The pan limits leave an open side panel out (a panned view keeps
        // its place when one opens), so near the map's edge they can stop
        // the camera with the bus behind the panel. Reach past them just
        // enough to keep the bus 40 px inside the area the panels leave
        // free (review of #467).
        const ins = currentPanelInsets(), u = camera.w / wrapWidth(), m = 40 * u;
        const cover = function(side) { return Math.max(ins[side] || 0, ins.cover ? ins.cover[side] : 0) * u; };
        const box = { lo:target.x - camera.w / 2 + cover("left") + m, hi:target.x + camera.w / 2 - cover("right") - m,
          top:target.y - camera.h / 2 + cover("top") + m, bot:target.y + camera.h / 2 - cover("bottom") - m };
        const clampedX = target.x, clampedY = target.y;
        if (box.lo <= box.hi) { if (point.x < box.lo) target.x -= box.lo - point.x; else if (point.x > box.hi) target.x += point.x - box.hi; }
        if (box.top <= box.bot) { if (point.y < box.top) target.y -= box.top - point.y; else if (point.y > box.bot) target.y += point.y - box.bot; }
        const now = boxCenter(camera), px = wrapWidth() / camera.w;
        const far = Math.hypot(target.x - now.x, target.y - now.y) * px > 40;
        const next = far ? { x:now.x + (target.x - now.x) * 0.2, y:now.y + (target.y - now.y) * 0.2 } : target;
        if (Math.abs(next.x - now.x) * px > 0.05 || Math.abs(next.y - now.y) * px > 0.05) {
          camera = { x:next.x - camera.w / 2, y:next.y - camera.h / 2, w:camera.w, h:camera.h };
          detailCenter = next;
          // Past the pan limits, the view stays reachable once following
          // stops, as a view the player panned there would.
          if (target.x !== clampedX || target.y !== clampedY) manualReach = { x:next.x, y:next.y };
          applyBox(camera, zoomPreviewing);
        }
      }
      followFrame = requestAnimationFrame(followStep);
    }
    function startFollow(get, onStop) {
      stopFollow();
      if (typeof get !== "function") return false;
      if (mode !== "detail") setMode("detail");
      if (mode !== "detail" || schematicLocked()) return false;
      leaveRest();
      follow = { get:get, onStop:onStop };
      followStep();
      return !!follow;
    }
    let fitCenter = null;
    let pan = null;
    let suppressClick = false;
    let canPanHere = false;
    let stage = null;
    window.mapViewIsPanning = function() { return !!pan || pinching; };
    // Screen px per map unit as displayed, without reading layout (the
    // layers keep the camera's aspect, letterboxed in fit view).
    window.mapScreenScale = function() {
      if (!camera || !(wrapWidth() > 0) || !(wrapHeight() > 0)) return NaN;
      return Math.min(wrapWidth() / camera.w, wrapHeight() / camera.h);
    };
    // The zoom as the zoom steps count it (1 = 100%, DETAIL_TILE_PX screen
    // px a tile; the fit view of a large map is below the smallest step).
    window.mapZoom = function() { return window.mapScreenScale() * Number(TILE) / DETAIL_TILE_PX; };
    // The camera as a viewBox string; in detail view the layers' own viewBox
    // is the whole stage (see applyBox), not the camera.
    window.mapViewBox = function() {
      const box = camera || currentDisplayedBox();
      return box ? [box.x, box.y, box.w, box.h].map(function(n) { return Number(n).toFixed(2); }).join(" ") : null;
    };

    const style = document.createElement("style");
    style.textContent = `
      #mapViewBtn {
        position:absolute;
        top:10px;
        right:10px;
        z-index:9;
        width:34px!important;
        height:34px!important;
        padding:0!important;
        font-family:var(--display,var(--sans))!important;
        font-size:20px!important;
        font-weight:400!important;
        line-height:1!important;
      }
      #mapViewBtn.active {
        color:var(--accent)!important;
        border-color:var(--accent)!important;
        background:rgba(221,180,79,.08)!important;
      }
      #layoutRailActions .realistic-zoom { display:flex;align-items:center;justify-content:center;padding:0!important; }
      #layoutRailActions .realistic-zoom svg { width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round; }
      #layoutRailActions .realistic-zoom[hidden] { display:none!important; }
      #map { touch-action:none; }
      /* A long press must stay a press: on touch devices it otherwise
         selects the nearest map label text (stop names in #mapLabels), and
         the browser then takes the gesture away from a route drag. */
      #mapWrap > svg { -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
      .map-touch-ring {
        position:fixed; width:28px; height:28px; margin:-14px 0 0 -14px;
        border:1.5px solid var(--accent,#ddb44f); border-radius:50%;
        pointer-events:none; z-index:8; animation:map-touch-ring .26s ease-out forwards;
      }
      @keyframes map-touch-ring { from { opacity:.95; transform:scale(.6); } to { opacity:0; transform:scale(1.35); } }
      @keyframes map-touch-ring-fade { from { opacity:.95; } to { opacity:0; } }
      @media (prefers-reduced-motion:reduce) { .map-touch-ring { animation-name:map-touch-ring-fade; } }
      #mapWrap.map-stage { overflow:clip; }
      /* Every layer of the stage is the compositor's to move. The labels
         and the route being edited had no layer of their own: they were
         painted into one screen-sized layer with the GUI panels above them,
         and each move of a pan painted that layer again, panels and all.
         On the test phone the panels blinked while the map was panned
         (owner, 2026-12-14). */
      #mapWrap.map-stage > svg[viewBox] {
        position:absolute!important; left:0!important; top:0!important;
        transform-origin:0 0; will-change:transform;
      }
      /* cursor is inherited: switching it on #map restyles every element in
         the map (~3000), which made finishing a route or starting a pan slow
         on the Android test phone. Touchscreens show no cursor, so the switch
         only exists where a hovering, precise pointer can see it. */
      @media (hover:hover) and (pointer:fine) {
        #map.map-view-pan-ready { cursor:grab; }
        #map.map-view-panning { cursor:grabbing; }
      }
      /* Traffic-light road paint should have the same subdued tone as the
         existing give-way marking in both physical and schematic views.
         Geometry stays distinct: signal stop lines remain solid and the
         crosswalk bars remain bars; only their paint tone/opacity changes. */
      #map line[stroke="#EDEFF0"][stroke-opacity="0.9"] { stroke:#C5B95A!important; stroke-opacity:.55!important; }
      #map polygon[fill="#EDEFF0"][fill-opacity="0.78"] { fill:#C5B95A!important; fill-opacity:.55!important; }
    `;
    document.head.appendChild(style);

    const button = document.createElement("button");
    button.id = "mapViewBtn";
    button.type = "button";
    button.className = "icon-btn";
    mapWrap.appendChild(button);
    const zoomStepsBtn = document.createElement("button");
    zoomStepsBtn.id = "realisticZoomBtn";
    zoomStepsBtn.type = "button";
    zoomStepsBtn.className = "icon-btn realistic-zoom";
    zoomStepsBtn.hidden = true;
    mapWrap.appendChild(zoomStepsBtn);
    const zoomOutBtn = document.createElement("button");
    zoomOutBtn.id = "realisticZoomOutBtn";
    zoomOutBtn.type = "button";
    zoomOutBtn.className = "icon-btn realistic-zoom";
    zoomOutBtn.hidden = true;
    mapWrap.appendChild(zoomOutBtn);
    [zoomStepsBtn, zoomOutBtn].forEach(function(control, i) {
        // A magnifying glass with the sign in it: a bare + and - read as the
        // route column's add and remove a bus, one column away (GUI review,
        // 2026-12-25).
        control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.3 15.3 20 20M7.6 10.5h5.8' + (i === 0 ? 'M10.5 7.6v5.8' : '') + '"/></svg>';
    });

    function finiteBox(box) {
      return box && Number.isFinite(Number(box.x)) && Number.isFinite(Number(box.y)) &&
        Number.isFinite(Number(box.w)) && Number.isFinite(Number(box.h)) &&
        Number(box.w) > 0 && Number(box.h) > 0;
    }

    function fitBox() {
      try {
        if (!finiteBox(VIEW_BOX)) return null;
        return { x:Number(VIEW_BOX.x), y:Number(VIEW_BOX.y), w:Number(VIEW_BOX.w), h:Number(VIEW_BOX.h) };
      } catch (err) {
        return null;
      }
    }

    function currentDisplayedBox() {
      if (stage && camera) return camera;
      const raw = (svg.getAttribute("viewBox") || "").trim().split(/\s+/).map(Number);
      if (raw.length === 4 && raw.every(Number.isFinite) && raw[2] > 0 && raw[3] > 0) {
        return { x:raw[0], y:raw[1], w:raw[2], h:raw[3] };
      }
      return fitBox();
    }

    function boxCenter(box) {
      return { x:box.x + box.w / 2, y:box.y + box.h / 2 };
    }

    function clamp(value, lo, hi) {
      return Math.max(lo, Math.min(hi, value));
    }

    // How far the persistent GUI panels reach into the map from each edge, in
    // screen px. Each panel counts for the edge it covers least deeply (the
    // top-left score panel is "top", the side rail "right"). Cached; refreshed
    // when the map or a panel resizes.
    const PANEL_SELECTORS = ["#layoutTopHud", "#layoutRightRail", "#layoutRailActions", "#layoutBottomFloat"];
    const FULL_SPAN = 0.9;  // share of the map's side a panel must cover to move its centre
    // How deep such a panel may be before it moves the centre, as a share of
    // the map's width (side panels) or height (top and bottom): a slim column
    // or bar leaves the map centred in the window (owner, 2026-12-15).
    const SLIM_SHARE = 0.12;
    let panelInsets = null, wrapSize = null;
    // A panel that changes size moves the camera's free area, so the view is
    // applied again: the camera was placed with the panel's old size, and a
    // stale placement stayed until the next redraw (the map jumped sideways
    // when a draft began and back on the next render). While a zoom is being
    // shown as its cheap scaled preview it stays a preview: the settled zoom
    // redraws the stage once, not this.
    const panelObserver = typeof ResizeObserver !== "undefined" ?
      new ResizeObserver(function() { panelInsets = null; wrapSize = null; keepBlendEnd(); applyView(zoomPreviewing || !!zoomFrame); }) : null;
    if (panelObserver) panelObserver.observe(mapWrap);
    window.addEventListener("resize", function() { panelInsets = null; wrapSize = null; });
    // #mapWrap's size, cached: reading it right after a pan's transform write
    // forced a style/layout pass on every pointer move.
    function wrapWidth() { if (!wrapSize || !panelObserver) wrapSize = {w:mapWrap.clientWidth, h:mapWrap.clientHeight}; return wrapSize.w; }
    function wrapHeight() { wrapWidth(); return wrapSize.h; }
    // The side panels that open over the map (information, flows, settings,
    // developer) move its centre too, but are no limit to panning: they come
    // and go, and the player pans to see under them. Where one covers the
    // whole map (a phone) there is no free area to centre in, so it is left out.
    const ALIGN_ONLY_SELECTOR = "#mapWrap .info-panel, #mapWrap .developer-panel";
    // Where a panel is, for placing the map. The rail beside the map is as
    // tall as its routes and grows with them, so it counts for the whole side it may
    // come to fill: a map opens with no stop where the rail will be, and does
    // not move as routes are added (DECISIONS.md 2026-12-27).
    function panelRect(el, wrap) {
      const r = el.getBoundingClientRect();
      if (el.id !== "layoutRightRail" || !(r.height > 0) || getComputedStyle(el).position !== "absolute") return r;
      return { left:r.left, right:r.right, top:wrap.top, bottom:wrap.bottom, width:r.width, height:wrap.height };
    }
    function measurePanelInsets() {
      const wrap = mapWrap.getBoundingClientRect();
      const insets = { left:0, top:0, right:0, bottom:0, align:{ left:0, top:0, right:0, bottom:0 },
        alignStable:{ left:0, top:0, right:0, bottom:0 }, cover:{ left:0, top:0, right:0, bottom:0 } };
      function measure(el, alignOnly) {
        // Panels may be created after this script; observe each once found.
        if (panelObserver) panelObserver.observe(el);
        const r = panelRect(el, wrap);
        if (!(r.width > 0) || !(r.height > 0) || r.right <= wrap.left || r.left >= wrap.right ||
            r.bottom <= wrap.top || r.top >= wrap.bottom) return;
        const across = (Math.min(r.right, wrap.right) - Math.max(r.left, wrap.left)) / wrap.width;
        const down = (Math.min(r.bottom, wrap.bottom) - Math.max(r.top, wrap.top)) / wrap.height;
        if (alignOnly && across >= FULL_SPAN && down >= FULL_SPAN) return;
        const depth = { left:r.right - wrap.left, top:r.bottom - wrap.top,
          right:wrap.right - r.left, bottom:wrap.bottom - r.top };
        const shallowest = function(sides) { return sides.reduce(function(a, b) { return depth[b] < depth[a] ? b : a; }); };
        const side = shallowest(Object.keys(depth));
        if (!alignOnly) insets[side] = Math.max(insets[side], Math.max(0, depth[side]));
        // A panel along the whole of its side (a side panel beside the map,
        // or a full-width bar on a portrait screen) moves the centre the map
        // is aligned on toward the middle of the area left free (owner bucket
        // list, 2026-12-14). Smaller panels do not: the map stays centred in
        // the window (DECISIONS.md 2026-11-28). And only by what it has beyond
        // a slim panel's depth (owner, 2026-12-15: the slim column should not
        // move it), so the map moves smoothly as a panel grows, never in a
        // jump at a threshold.
        // Its side for this is the shallowest of those it runs the whole
        // length of: a tall side panel in a short window may reach further
        // from its side than from the top (review of #461).
        const full = Object.keys(depth).filter(function(k) {
          return (k === "left" || k === "right" ? down : across) >= FULL_SPAN;
        });
        if (!full.length) return;
        const edge = shallowest(full);
        const slim = SLIM_SHARE * (edge === "left" || edge === "right" ? wrap.width : wrap.height);
        const by = Math.max(0, depth[edge] - slim);
        insets.align[edge] = Math.max(insets.align[edge], by);
        // How far it covers the map from that side, slim or not (following a
        // bus keeps it out from under; review of #467).
        insets.cover[edge] = Math.max(insets.cover[edge], Math.max(0, depth[edge]));
        if (!alignOnly) insets.alignStable[edge] = Math.max(insets.alignStable[edge], by);
      }
      PANEL_SELECTORS.forEach(function(selector) {
        const el = document.querySelector(selector);
        if (el) measure(el, false);
      });
      document.querySelectorAll(ALIGN_ONLY_SELECTOR).forEach(function(el) { measure(el, true); });
      return insets;
    }
    function currentPanelInsets() {
      if (panelInsets) return panelInsets;
      const insets = measurePanelInsets();
      // Cache only once the layout shell has built its panels.
      if (PANEL_SELECTORS.every(function(selector) { return document.querySelector(selector); })) panelInsets = insets;
      return insets;
    }

    // Where the map's centre rests for a view w map units wide: the middle of
    // the area the full-length panels leave free.
    // stable: by the panels that stay (the HUD, rail and bottom bar) alone,
    // without the side panels that open and close.
    function alignedMid(fit, w, stable) {
      const insets = currentPanelInsets(), mid = boxCenter(fit), a = stable ? insets.alignStable : insets.align;
      // The whole-map view stays as it was: centred in the window.
      if (!a || mode === "fit") return mid;
      const u = wrapWidth() > 0 ? w / wrapWidth() : 0;
      return { x:mid.x + (a.right - a.left) / 2 * u, y:mid.y + (a.bottom - a.top) / 2 * u };
    }
    function detailWidthUnits() {
      let tileUnits;
      try { tileUnits = Number(TILE); } catch (err) { tileUnits = NaN; }
      return tileUnits > 0 ? wrapWidth() * tileUnits / (DETAIL_TILE_PX * cameraZoom()) : NaN;
    }
    function clampCenter(center, w, h) {
      const fit = fitBox();
      if (!fit) return center;
      // Panning limits are symmetric about the window-centred position
      // (owner, 2026-11-28). Each map edge must be able to be panned clear of
      // the GUI panels on its side; whichever side needs to reach further sets
      // the limit both ways. A map that fits clear of the panels stays centred.
      const insets = currentPanelInsets();
      const u = wrapWidth() > 0 ? w / wrapWidth() : 0;
      const mid = alignedMid(fit, w, true);
      const loX = fit.x + w/2 - insets.left*u, hiX = fit.x + fit.w - w/2 + insets.right*u;
      const loY = fit.y + h/2 - insets.top*u, hiY = fit.y + fit.h - h/2 + insets.bottom*u;
      const rx = Math.max(0, mid.x - loX, hiX - mid.x), ry = Math.max(0, mid.y - loY, hiY - mid.y);
      // An open side panel does not move these limits; they only reach as
      // far as the resting centre it makes, for a resting view, and as far
      // as where the player took a view over (manualReach). The locked
      // schematic always rests on it. Opening or
      // closing one never moves a view the player panned (review of #461).
      let loCx = mid.x - rx, hiCx = mid.x + rx, loCy = mid.y - ry, hiCy = mid.y + ry;
      [followCentre || schematicLocked() ? alignedMid(fit, w) : null, manualReach].forEach(function(p) {
        if (!p) return;
        loCx = Math.min(loCx, p.x); hiCx = Math.max(hiCx, p.x);
        loCy = Math.min(loCy, p.y); hiCy = Math.max(hiCy, p.y);
      });
      return { x:clamp(center.x, loCx, hiCx), y:clamp(center.y, loCy, hiCy) };
    }

    function detailBox(center) {
      const widthPx = wrapWidth();
      const heightPx = wrapHeight();
      let tileUnits;
      try { tileUnits = Number(TILE); } catch (err) { tileUnits = NaN; }
      if (!(widthPx > 0) || !(heightPx > 0) || !(tileUnits > 0)) return fitBox();

      const unitsPerPx = tileUnits / (DETAIL_TILE_PX * cameraZoom());
      const w = widthPx * unitsPerPx;
      const h = heightPx * unitsPerPx;
      const fixedCenter = clampCenter(center, w, h);
      return { x:fixedCenter.x - w / 2, y:fixedCenter.y - h / 2, w:w, h:h };
    }

    function boxValue(box) {
      return [box.x, box.y, box.w, box.h].map(function(n) { return Number(n).toFixed(2); }).join(" ");
    }

    function setLayersViewBox(value) {
      if (svg.getAttribute("viewBox") !== value) svg.setAttribute("viewBox", value);
      if (dynamicSvg.getAttribute("viewBox") !== value) dynamicSvg.setAttribute("viewBox", value);
      const top = document.getElementById("mapDynamicTop");
      if (top && top.getAttribute("viewBox") !== value) top.setAttribute("viewBox", value);
    }

    // Every map layer is a direct <svg viewBox> child of #mapWrap; the
    // others mirror #map's viewBox.
    function stageLayers() {
      return mapWrap.querySelectorAll(":scope > svg[viewBox]");
    }

    // Detail view draws every layer once at the extent of the whole map
    // (plus the camera, on an axis where it is wider than the map) and moves
    // the camera with a CSS translate. Panning then only composites the
    // already-rasterized layers instead of re-rasterizing the texture-heavy
    // map on every pointer move (first Android test phone: ~1 fps while
    // panning). Zoom and resize change the stage and redraw once. Fit view
    // keeps the plain viewBox camera. See DECISIONS.md.
    function applyStage(box, preview) {
      const fit = fitBox(), k = wrapWidth() / box.w;
      if (!fit || !(k > 0)) return false;
      // While a zoom is in progress, scale the layers already drawn for the
      // current stage: compositing only, so the map follows the fingers or
      // button at once. The settled zoom redraws the stage sharply.
      if (preview && stage && Math.abs(k / stage.k - 1) > 1e-6) {
        const s = k / stage.k;
        // Zoomed out, the preview shows more of every layer at the size it
        // was drawn for: at half the scale four screens of each, and a phone
        // has memory for about ten screens of layers in all. Past this the
        // stage is redrawn now, in the middle of the gesture, and the
        // preview goes on from there (owner's phone, 2026-12-14: the
        // backdrop through the map on a quick zoom out, and layers that
        // blinked for as long as such a preview stayed).
        if (s < PREVIEW_MIN_SCALE) return false;
        const transform = "translate(" + (-(box.x - stage.x) * k).toFixed(2) + "px," +
          (-(box.y - stage.y) * k).toFixed(2) + "px) scale(" + s.toFixed(5) + ")";
        stageLayers().forEach(function(layer) {
          if (layer.style.transform !== transform) layer.style.transform = transform;
        });
        zoomPreviewing = true;
        return true;
      }
      zoomPreviewing = false;
      const x = Math.min(fit.x, box.x), y = Math.min(fit.y, box.y);
      const next = { x:x, y:y, w:Math.max(fit.x + fit.w, box.x + box.w) - x,
        h:Math.max(fit.y + fit.h, box.y + box.h) - y, k:k };
      if (!stage || ["x", "y", "w", "h", "k"].some(function(p) { return Math.abs(stage[p] - next[p]) > 1e-6; })) {
        stage = next;
        mapWrap.classList.add("map-stage");
      }
      sizeStageLayers();
      // renderMap() resets the viewBox on a full rebuild, so always check it.
      setLayersViewBox(boxValue(stage));
      // Whole device pixels, so the composited layers are never resampled.
      const dpr = window.devicePixelRatio || 1;
      const tx = Math.round(-(box.x - stage.x) * stage.k * dpr) / dpr;
      const ty = Math.round(-(box.y - stage.y) * stage.k * dpr) / dpr;
      const transform = "translate(" + tx + "px," + ty + "px)";
      stageLayers().forEach(function(layer) {
        if (layer.style.transform !== transform) layer.style.transform = transform;
      });
      return true;
    }

    // The stage size is set on each layer, not as a custom property on
    // #mapWrap: an inherited property change restyled every map element on
    // each zoom (most of the ~0.5 s redraw on the Android test phone).
    function sizeStageLayers() {
      if (!stage) return;
      const w = (stage.w * stage.k).toFixed(2) + "px", h = (stage.h * stage.k).toFixed(2) + "px";
      stageLayers().forEach(function(layer) {
        if (layer.style.getPropertyValue("width") !== w) layer.style.setProperty("width", w, "important");
        if (layer.style.getPropertyValue("height") !== h) layer.style.setProperty("height", h, "important");
      });
    }

    function clearStage() {
      zoomPreviewing = false;
      if (!stage) return;
      stage = null;
      mapWrap.classList.remove("map-stage");
      stageLayers().forEach(function(layer) {
        layer.style.removeProperty("transform");
        layer.style.removeProperty("width");
        layer.style.removeProperty("height");
      });
    }
    // Layers added later (textures, overlays) join the current stage as shown.
    new MutationObserver(function(records) {
      if (!stage || !records.some(function(r) {
        return Array.from(r.addedNodes).some(function(n) { return n.matches && n.matches("svg[viewBox]"); });
      })) return;
      sizeStageLayers();
      const transform = svg.style.transform;
      stageLayers().forEach(function(layer) { if (layer.style.transform !== transform) layer.style.transform = transform; });
    }).observe(mapWrap, {childList:true});

    function applyBox(box, preview) {
      if (!finiteBox(box)) return;
      if (mode === "detail" && preview && stage && applyStage(box, true)) {
        // Cheap: the animated water refits to the view, so zooming out shows no gap.
        window.dispatchEvent(new Event("mapcamerachange"));
        return;
      }
      if (!(mode === "detail" && applyStage(box))) {
        clearStage();
        setLayersViewBox(boxValue(box));
      }
      // The animated water plane covers only the water in view (city-textures.js).
      window.dispatchEvent(new Event("mapcamerachange"));
      // Label size depends only on the map's screen scale. A pan keeps it, and
      // re-reading the screen transform after each pan move forced a full
      // style/layout pass per pointer move.
      const textKey = mode + " " + (stage ? stage.k : box.w + "x" + box.h) + " " + wrapWidth() + "x" + wrapHeight();
      if (typeof syncMapTextScreenSize === "function" && textKey !== lastTextKey) {
        lastTextKey = textKey;
        syncMapTextScreenSize();
        requestAnimationFrame(syncMapTextScreenSize);
      }
    }
    let lastTextKey = null;

    function updateButton() {
      const detail = mode === "detail";
      button.classList.toggle("active", detail);
      button.setAttribute("aria-pressed", detail ? "true" : "false");
      button.setAttribute("aria-label", detail ? "Fit whole map" : "Open detail view");
      button.title = detail ? "Fit whole map" : "Detail view";
      button.textContent = detail ? "−" : "+";
      // The zoom shown is the camera's: past the fit the input's zoom goes on
      // down (it drives the blend) while the map stays the same size.
      const percent = Math.round(100 * cameraZoom());
      [zoomStepsBtn, zoomOutBtn].forEach(function(control, i) {
        const direction = i === 0 ? "in" : "out";
        control.title = "Zoom " + direction + " (" + percent + "%)";
        control.setAttribute("aria-label", "Zoom " + direction + ". Realistic map zoom: " + percent + "%.");
        control.hidden = false;
        control.disabled = !detail || (i === 0 ? realisticZoom >= REALISTIC_ZOOMS[REALISTIC_ZOOMS.length-1] : realisticZoom <= minZoom() * 1.0001);
        control.setAttribute("aria-disabled", String(control.disabled));
      });

      let drawingNow = false;
      try { drawingNow = !!drawing; } catch (err) {}
      // No grab cursor while schematic is locked (review of #450). Every zoom
      // runs applyView, which calls this, so it follows t across the switch.
      svg.classList.toggle("map-view-pan-ready", mode === "detail" && !schematicLocked() && (!drawingNow || canPanHere) && !pan);
      svg.classList.toggle("map-view-panning", !!pan);
    }

    function applyView(preview) {
      if (preview !== true) preview = false;
      if (mode === "fit") {
        const fit = fitBox();
        if (!fit) return;
        const center = clampCenter(fitCenter || alignedMid(fit, fit.w), fit.w, fit.h);
        camera = {x:center.x-fit.w/2,y:center.y-fit.h/2,w:fit.w,h:fit.h};
        applyBox(camera);
        updateButton();
        notifyBlend(preview);
        return;
      }

      if (openingZoomPending && PANEL_SELECTORS.every(function(selector) { return document.querySelector(selector); })) {
        openingZoomPending = false;
        const opening = openingView();
        if (opening) { realisticZoom = opening.zoom; detailCenter = opening.center; openedAt = opening.zoom; followCentre = !!opening.aligned; manualReach = null; }
        const kept = keptView();
        if (kept) {
          realisticZoom = clamp(kept.zoom, floorZoom(), REALISTIC_ZOOMS[REALISTIC_ZOOMS.length - 1]);
          followCentre = !!kept.aligned; manualReach = null; playerZoom = !!kept.player;
          if (!followCentre) { detailCenter = { x:kept.x, y:kept.y }; manualReach = detailCenter; }
        }
      }
      let center = detailCenter;
      if (!center || followCentre) {
        const fit = fitBox(), w = detailWidthUnits();
        if (fit && w > 0) { center = alignedMid(fit, w); if (!followCentre) manualReach = null; followCentre = true; }
      }
      if (!center) {
        const shown = currentDisplayedBox() || fitBox();
        if (!shown) return;
        center = boxCenter(shown);
      }
      // Schematic (past the blend's switch) is centred on the map and cannot
      // be panned (owner, 2026-12-14).
      if (schematicLocked()) { const fit = fitBox(); if (fit) center = alignedMid(fit, detailWidthUnits()); }
      const box = detailBox(center);
      if (!box) return;
      camera = box;
      detailCenter = boxCenter(box);
      applyBox(box, preview);
      updateButton();
      notifyBlend(preview);
    }
    function notifyBlend(preview) {
      blendPreviewed = !!preview;
      if (!preview) { const t = blendT(); if (t <= 0) restedEnd = 0; else if (t >= 1) restedEnd = 1; }
      if (window.schematicBlend) window.schematicBlend.set(blendT(), !!preview);
    }
    // The end of the blend (0 or 1) the view last rested at. A resize or a
    // phone turning changes the fit and so the blend's bounds: the zoom is
    // moved to the same end of the new bounds, so a settled view stays
    // realistic or schematic (review of #447). Mid-gesture, the settle snap
    // takes care of it.
    let restedEnd = null, blendPreviewed = false;
    function keepBlendEnd() {
      if (mode !== "detail") return;
      if (pinching || pan || heldPointers.size || zoomFrame || zoomSettle || snapFrame) { snapArmed = true; return; }
      const t = blendT();
      if (t > 0 && t < 1 && restedEnd !== null) realisticZoom = zoomAtT(restedEnd);
    }
    {
      // For the tools and for the way to the schematic end and back
      // (maps/schematic-mode.js).
      window.mapZoomBlend = {
        fitZoom: fitZoom, blendStart: blendStart, blendEnd: blendEnd, floorZoom: floorZoom, holdZoom: holdZoom, inPlace: inPlace,
        busPx: function() { return BUS_PX_PER_ZOOM * cameraZoom(); }, realisticBusPx: REALISTIC_BUS_PX, schematicBusPx: SCHEMATIC_BUS_PX,
        zoomAtT: zoomAtT, t: function() { return blendT(); },
        zoom: function() { return realisticZoom; },
        // Settled at once (no preview), as a button step would end.
        // The tools' settled states: no snap.
        setZoom: function(z) { zoomTo(z); snapArmed = false; flushZoom(); },
        setT: function(t) { zoomTo(zoomAtT(t)); snapArmed = false; flushZoom(); },
        // Live zoom as a gesture would drive it: preview frames, settled later.
        gestureZoom: function(z) { zoomTo(z); snapArmed = true; },
        snapping: function() { return !!snapFrame; },
      };
    }

    // For maps/bus-follow.js: get() gives the point in map units, or null
    // once it is gone; onStop runs however following ends.
    window.mapCameraFollow = {
      start: startFollow,
      stop: stopFollow,
      active: function() { return !!follow; },
    };

    function setMode(next) {
      if (next === mode) return;
      flushZoom();
      touches.clear(); heldPointers.clear(); pinch = null; pinching = false; gestureZoom = null;
      if (pan) finishPan({pointerId:pan.pointerId});
      if (mode === "detail" && camera) detailCenter = boxCenter(camera);
      mode = next;
      if (mode === "fit") { fitCenter = null; stopFollow(); }
      // From an unpanned whole-map view, applyView rests on the aligned centre.
      if (mode === "detail" && !detailCenter && fitCenter) {
        const shown = currentDisplayedBox() || fitBox();
        if (shown) detailCenter = boxCenter(shown);
      }
      applyView();
    }

    // The opening view is the largest zoom step, up to 100%, at which every
    // stop, with a tile around it, is on screen and clear of the panels, with
    // the stops centred in the area the panels leave free. Phones keep stops
    // large enough to tap (80% at least) and rely on panning; larger screens
    // may go down to the smallest step.
    function openingView() {
      let tileUnits, points;
      try {
        tileUnits = Number(TILE);
        points = Object.keys(STOP_TILE_TO_NAME).map(function(k) {
          const cr = k.split(",").map(Number);
          return cellCenter(cr[0], cr[1]);
        });
      } catch (err) { return null; }
      const widthPx = wrapWidth(), heightPx = wrapHeight();
      if (!(tileUnits > 0) || !points.length || !(widthPx > 0) || !(heightPx > 0)) return null;
      const wrapRect = mapWrap.getBoundingClientRect();
      const panels = PANEL_SELECTORS.map(function(selector) {
        const el = document.querySelector(selector);
        return el ? panelRect(el, wrapRect) : null;
      }).filter(function(r) { return r && r.width > 0 && r.height > 0; });
      const xs = points.map(function(p) { return p.x; }), ys = points.map(function(p) { return p.y; });
      const mid = { x:(Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2,
                    y:(Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2 };
      const insets = currentPanelInsets();
      // The happiness bar makes the score box taller. The stops must be clear
      // of it, but it does not push the centre down: that cost a zoom step on
      // maps whose stops were nowhere near it (DECISIONS.md 2026-12-23).
      const meter = document.getElementById("happinessMeter");
      const top = Math.max(0, insets.top - (meter ? meter.offsetHeight : 0));
      const margin = 12;  // px kept between a stop and an edge or panel
      const fit = fitBox();
      function viewAt(zoom, centred) {
        const u = tileUnits / (DETAIL_TILE_PX * zoom), w = widthPx * u, h = heightPx * u;
        // Either the usual centre of the map, or the stops centred in the free
        // area, whichever shows them all.
        const center = clampCenter(centred || !fit ? { x:mid.x - (insets.left - insets.right) / 2 * u,
                                                       y:mid.y - (top - insets.bottom) / 2 * u } : alignedMid(fit, w), w, h);
        const left = center.x - w / 2, upper = center.y - h / 2;
        const clear = points.every(function(p) {
          const sx = wrapRect.left + (p.x - left) / u, sy = wrapRect.top + (p.y - upper) / u;
          if (sx < wrapRect.left + margin || sy < wrapRect.top + margin ||
              sx > wrapRect.right - margin || sy > wrapRect.bottom - margin) return false;
          return !panels.some(function(r) {
            return sx > r.left - margin && sx < r.right + margin && sy > r.top - margin && sy < r.bottom + margin;
          });
        });
        // The plain view rests on the aligned centre, so it can follow that
        // centre as the panels change size (review of #458).
        return { zoom:zoom, center:center, clear:clear, aligned:!centred && !!fit };
      }
      const floor = Math.min(widthPx, heightPx) < 500 ? 0.8 : REALISTIC_ZOOMS[0];
      const steps = REALISTIC_ZOOMS.filter(function(z) { return z <= 1 + 1e-9 && z >= floor - 1e-9; }).reverse();
      for (let i = 0; i < steps.length; i++) {
        const plain = viewAt(steps[i], false);
        if (plain.clear) return plain;
        const centred = viewAt(steps[i], true);
        if (centred.clear) return centred;
      }
      return viewAt(floor, true);
    }

    // The view is kept with the network (maps/network-keep.js): a page that
    // opens with a map's saved network opens at the camera that map was left
    // at, once (owner, 2026-12-29). Saved a moment after the camera rests.
    let viewKeyUsed = false, viewSaveTimer = 0;
    function viewKey() {
      const K = window.GoodServiceNetworkKeep;
      let lv = null;
      try { lv = sessionLevelPicks[currentLevelIndex]; } catch (err) { return null; }
      if (!K || !lv || lv.mapId == null) return null;
      return { key:K.keyFor(lv) + ".view", map:(lv.mode === "free" ? "free:" : "course:") + lv.mapId };
    }
    function keptView() {
      if (viewKeyUsed) return null;
      viewKeyUsed = true;
      if (!window.__networkKeepPending) return null;
      const k = viewKey();
      if (!k) return null;
      try {
        const v = JSON.parse(window.localStorage.getItem(k.key) || "null");
        if (!v || v.map !== k.map || !(v.zoom > 0) || (!v.aligned && !(isFinite(v.x) && isFinite(v.y)))) return null;
        return v;
      } catch (err) { return null; }
    }
    function saveView() {
      viewSaveTimer = 0;
      if (mode !== "detail" || !camera || zoomPreviewing || openingZoomPending) return;
      const k = viewKey();
      if (!k) return;
      const c = boxCenter(camera);
      try {
        window.localStorage.setItem(k.key, JSON.stringify({ map:k.map, zoom:realisticZoom, x:c.x, y:c.y, aligned:!!followCentre, player:!!playerZoom }));
      } catch (err) {}
    }
    window.addEventListener("mapcamerachange", function() {
      if (viewSaveTimer) clearTimeout(viewSaveTimer);
      viewSaveTimer = setTimeout(saveView, 600);
    });
    window.addEventListener("pagehide", function() { if (viewSaveTimer) { clearTimeout(viewSaveTimer); saveView(); } });

    function resetCamera() {
      mode = "fit";
      realisticZoom = 1;
      openingZoomPending = true;
      cancelZoomWork(); touches.clear(); heldPointers.clear(); pinch = null; pinching = false; gestureZoom = null;
      camera = null;
      detailCenter = null;
      fitCenter = null;
      pan = null;
      applyView();
    }

    function mapPoint(clientX, clientY) {
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const point = svg.createSVGPoint();
      point.x = clientX; point.y = clientY;
      return point.matrixTransform(ctm.inverse());
    }
    function cancelZoomWork() {
      cancelSnap();
      if (zoomFrame) cancelAnimationFrame(zoomFrame);
      if (zoomSettle) clearTimeout(zoomSettle);
      zoomFrame = 0; zoomSettle = 0;
    }
    function flushZoom() {
      cancelZoomWork();
      if (mode === "detail") applyView();
    }
    // Show each zoom step on the next frame as a scaled preview; redraw once
    // the zoom has settled and no pinch or pan is still moving the preview.
    function queueZoomFrame() {
      if (!zoomFrame) zoomFrame = requestAnimationFrame(function() { zoomFrame = 0; applyView(true); });
      if (zoomSettle) clearTimeout(zoomSettle);
      zoomSettle = setTimeout(function() {
        zoomSettle = 0;
        settleZoom();
      }, ZOOM_SETTLE_MS);
    }
    // A new gesture continues from the preview as shown, without a redraw.
    function showPendingZoom() {
      if (!zoomFrame) return;
      cancelAnimationFrame(zoomFrame);
      zoomFrame = 0;
      applyView(true);
    }
    // Snap: a zoom that rests part way through the blend eases to the nearer
    // end (t < .5 to 0, else 1) over SNAP_MS, as preview frames, then
    // settles once. Only after the player's own zoom (wheel, pinch, buttons,
    // keys); any new input cancels it.
    let snapArmed = false, snapFrame = 0;
    // A snap cut short by new input snaps again once that rests.
    function cancelSnap() { if (snapFrame) { cancelAnimationFrame(snapFrame); snapArmed = true; } snapFrame = 0; }
    function startSnap() {
      const t = blendT();
      if (!(t > 0 && t < 1)) return false;
      // The end is chosen once; its zoom is worked out again every frame
      // against the current bounds, which a resize mid-snap changes (review
      // of #447: the snap finished at the old end's zoom, part way through
      // the new bounds).
      const end = t < .5 ? 0 : 1, from = Math.log(Math.max(realisticZoom, floorZoom())), began = performance.now();
      const step = function(now) {
        const u = Math.min(1, (now - began) / SNAP_MS), e = u * u * (3 - 2 * u), to = Math.log(zoomAtT(end));
        realisticZoom = u < 1 ? Math.exp(from + (to - from) * e) : zoomAtT(end);
        if (u < 1) { applyView(true); snapFrame = requestAnimationFrame(step); return; }
        snapFrame = 0;
        restedEnd = end;
        flushZoom();
      };
      snapFrame = requestAnimationFrame(step);
      return true;
    }
    function settleZoom() {
      if (pinching || pan || heldPointers.size || zoomSettle) return;
      if (snapArmed) { snapArmed = false; if (startSnap()) return; }
      // blendPreviewed: a zoom past the fit changes only the blend (the camera
      // holds), so the stage is never previewed; it must still be settled,
      // or the map stays frozen as the gesture began (owner, 2026-12-14:
      // the - button at the fit left buses, passengers and arrows realistic).
      if (zoomFrame || zoomPreviewing || blendPreviewed) flushZoom();
    }
    function zoomTo(value, clientX, clientY) {
      if (mode !== "detail" || !camera) return;
      const next = clamp(value, minZoom(), REALISTIC_ZOOMS[REALISTIC_ZOOMS.length-1]);
      if (!Number.isFinite(next) || next === realisticZoom) return;
      // Several events may arrive before a frame: anchor against the displayed box.
      // Buttons and keys zoom about the centre the panning limits are
      // centred on: the window's, moved off any full-length panel
      // (DECISIONS.md 2026-11-28, 2026-12-15).
      const pointerAnchored = Number.isFinite(clientX);
      if (!Number.isFinite(clientX)) {
        const r = mapWrap.getBoundingClientRect(), a = currentPanelInsets().align || { left:0, top:0, right:0, bottom:0 };
        clientX = r.left + (r.width + a.left - a.right) / 2;
        clientY = r.top + (r.height + a.top - a.bottom) / 2;
      }
      const anchor = mapPoint(clientX, clientY);
      const displayedZoom = TILE * wrapWidth() / (DETAIL_TILE_PX * camera.w);
      if (anchor && pointerAnchored) leaveRest();
      if (anchor) detailCenter = {
        x:anchor.x + (boxCenter(camera).x-anchor.x) * displayedZoom/cameraZoom(next),
        y:anchor.y + (boxCenter(camera).y-anchor.y) * displayedZoom/cameraZoom(next)
      };
      cancelSnap();
      realisticZoom = next;
      playerZoom = true;
      queueZoomFrame();
    }
    function stepZoom(direction) {
      if (heldPointers.size || pan || pinching || editingRoute()) return;
      const steps = zoomSteps();
      const levels = direction > 0 ? steps : steps.slice().reverse();
      const next = levels.find(function(value) { return direction * (value-realisticZoom) > 0.0001 * value; });
      if (next !== undefined) zoomTo(next);
    }
    [zoomStepsBtn, zoomOutBtn].forEach(function(control, i) {
      control.addEventListener("click", function(event) {
        event.preventDefault(); event.stopPropagation();
        stepZoom(i === 0 ? 1 : -1);
      });
    });
    function overControls(target) {
      return target.closest && target.closest("#layoutTopHud, #layoutRightRail, #layoutRailActions, #layoutBottomFloat, .info-panel, #settingsPanel, #odPanel, #infoPanel, #timetablePanel, button, input, select, textarea, [contenteditable]");
    }
    function editingRoute() {
      return document.getElementById("mapRouteEdit")?.classList.contains("route-edit-dragging");
    }
    // Trackpad pinch is delivered as ctrl+wheel in Chromium/Firefox. Keep
    // native browser zoom and panel scrolling available outside the map.
    mapWrap.addEventListener("wheel", function(event) {
      if (mode !== "detail" || overControls(event.target)) return;
      event.preventDefault();
      if (heldPointers.size || pan || pinching || editingRoute() || !event.deltaY) return;
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? mapWrap.clientHeight : 1);
      snapArmed = true;
      zoomTo(realisticZoom * Math.exp(-clamp(pixels, -240, 240) * 0.002), event.clientX, event.clientY);
    }, {passive:false});
    document.addEventListener("keydown", function(event) {
      if (mode !== "detail" || event.ctrlKey || event.metaKey || event.altKey || (overControls(event.target) && event.target !== zoomStepsBtn && event.target !== zoomOutBtn) || heldPointers.size || pan || pinching || editingRoute()) return;
      if (!["+", "=", "-", "−"].includes(event.key)) return;
      event.preventDefault();
      stepZoom(event.key === "+" || event.key === "=" ? 1 : -1);
    });
    // Safari trackpads expose GestureEvent instead of ctrl+wheel.
    mapWrap.addEventListener("gesturestart", function(event) {
      if (mode !== "detail" || overControls(event.target)) return;
      event.preventDefault();
      if (heldPointers.size || pinching || editingRoute()) return;
      showPendingZoom(); gestureZoom = realisticZoom;
    }, {passive:false});
    mapWrap.addEventListener("gesturechange", function(event) {
      if (mode !== "detail" || overControls(event.target)) return;
      event.preventDefault();
      if (gestureZoom !== null && !pinching) { snapArmed = true; zoomTo(gestureZoom * event.scale, event.clientX, event.clientY); }
    }, {passive:false});
    mapWrap.addEventListener("gestureend", function() { gestureZoom = null; });

    function touchPair() { return Array.from(touches.values()).slice(0, 2); }
    function startPinch() {
      showPendingZoom();
      // Route editing owns its drag. Its normal cancellation path releases
      // capture and discards the preview before the camera takes ownership.
      touches.forEach(function(touch, id) {
        const cancel = function(target) { target?.dispatchEvent(new PointerEvent("pointercancel", {bubbles:true, pointerId:id, pointerType:"touch"})); };
        cancel(document.getElementById("mapRouteEdit"));
        cancel(svg);
      });
      pan = null; pinching = true; suppressClick = true;
      const pair = touchPair();
      pinch = {distance:Math.max(1, Math.hypot(pair[1].x-pair[0].x, pair[1].y-pair[0].y)), zoom:realisticZoom,
        anchor:mapPoint((pair[0].x+pair[1].x)/2, (pair[0].y+pair[1].y)/2)};
      updateButton();
    }
    mapWrap.addEventListener("pointerdown", function(event) {
      // A first finger down means no other finger is on the screen. A
      // release that never arrived would otherwise hold the zoom preview
      // (settleZoom waits for every held pointer) until the page is left.
      if (event.isPrimary && event.pointerType === "touch" && (touches.size || heldPointers.size)) {
        touches.clear(); heldPointers.clear(); pinch = null; pinching = false;
      }
      if (!overControls(event.target)) {
        cancelSnap();
        if (!pinching) showPendingZoom();
        heldPointers.add(event.pointerId);
        if (!pinching) suppressClick = false;
      }
      if (event.pointerType !== "touch" || mode !== "detail" || overControls(event.target)) return;
      touches.set(event.pointerId, {x:event.clientX, y:event.clientY});
      if (touches.size >= 2 || pinching) {
        if (!pinching || !pinch) startPinch();
        event.preventDefault(); event.stopImmediatePropagation();
      }
    }, true);
    window.addEventListener("pointermove", function(event) {
      if (!touches.has(event.pointerId)) return;
      Object.assign(touches.get(event.pointerId), {x:event.clientX, y:event.clientY});
      if (!pinching) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (touches.size < 2 || !pinch || !pinch.anchor || mode !== "detail") return;
      const pair = touchPair();
      const value = pinch.zoom * Math.hypot(pair[1].x-pair[0].x, pair[1].y-pair[0].y)/pinch.distance;
      snapArmed = true;
      zoomTo(value);
      // A moving pinch midpoint pans around the same world-space anchor.
      const at = mapPoint((pair[0].x+pair[1].x)/2, (pair[0].y+pair[1].y)/2);
      const ratio = TILE * wrapWidth() / (DETAIL_TILE_PX * camera.w) / cameraZoom();
      const center = boxCenter(camera);
      detailCenter = {x:pinch.anchor.x+(center.x-at.x)*ratio, y:pinch.anchor.y+(center.y-at.y)*ratio};
      leaveRest();
      queueZoomFrame();
    }, {capture:true, passive:false});
    function endTouch(event) {
      // Allow our cancellation event to reach the route editor.
      if (event.type === "pointercancel" && !event.isTrusted) return;
      heldPointers.delete(event.pointerId);
      // A held press (route drag, tap) keeps the preview; redraw once released.
      if (!heldPointers.size) setTimeout(settleZoom, 0);
      if (!touches.has(event.pointerId)) return;
      touches.delete(event.pointerId);
      if (!pinching) return;
      event.preventDefault(); event.stopImmediatePropagation();
      pinch = null;
      if (touches.size >= 2) startPinch();
      if (!touches.size) { pinching = false; updateButton(); settleZoom(); }
    }
    window.addEventListener("pointerup", endTouch, true);
    window.addEventListener("pointercancel", endTouch, true);
    mapWrap.addEventListener("click", function(event) {
      if (!suppressClick || overControls(event.target)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      suppressClick = false;
    }, true);

    button.addEventListener("click", function(event) {
      event.preventDefault();
      event.stopPropagation();
      setMode(mode === "fit" ? "detail" : "fit");
    });

    // Touch feedback: on a slow phone the visible response to a tap or hold
    // (a route redraw) can lag, so mark the touch point at once. A separate
    // fixed element at the client position (no layout read) with a
    // compositor-only animation; map state and handlers are untouched.
    mapWrap.addEventListener("pointerdown", function(event) {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      if (!event.target || !event.target.closest || !event.target.closest("#mapWrap > svg")) return;
      const ring = document.createElement("div");
      ring.className = "map-touch-ring";
      ring.setAttribute("aria-hidden", "true");
      ring.style.left = event.clientX + "px";
      ring.style.top = event.clientY + "px";
      ring.addEventListener("animationend", function() { ring.remove(); });
      document.body.appendChild(ring);
    }, true);

    // The same long press also opens the context menu on Android, which
    // interrupts the gesture. Mouse right-click keeps the browser default.
    let lastPointerType = "mouse";
    mapWrap.addEventListener("pointerdown", function(event) { lastPointerType = event.pointerType; }, true);
    mapWrap.addEventListener("contextmenu", function(event) {
      if (lastPointerType === "mouse") return;
      if (event.target && event.target.closest && event.target.closest("#mapWrap > svg")) event.preventDefault();
    });

    // A press on a kept departure board (maps/timetable-overlay.js) pans the
    // map whatever lies under the board: a stop, or while drawing a road.
    window.mapPanFromBoard = function(event) { startPan(event, true); };
    svg.addEventListener("pointerdown", function(event) { startPan(event, false); });
    function startPan(event, onBoard) {
      suppressClick = false;
      let drawingNow = false;
      try { drawingNow = !!drawing; } catch (err) {}
      if (mode !== "detail" || pinching || pan || !event.isPrimary || event.button !== 0 || !camera || schematicLocked()) return;
      // A stop click must reach its own handler: its marker spans two road
      // tiles and only that handler knows the canonical starting stop tile.
      // Capturing here retargets the synthetic click to #map instead.
      if (!onBoard && event.target.closest && event.target.closest(".stop-marker")) return;
      // While drawing, a press near a road is a tap that extends the route,
      // so it is not captured. Only if it then moves past the pan threshold
      // does it become a pan, and its click is dropped: a drag that ends far
      // away used to extend the draft to wherever it ended (cold tutorial
      // review, 2026-11-20).
      const roadTap = !onBoard && drawingNow && (!window.routeDragNearestRoadTile ||
          !!window.routeDragNearestRoadTile(svg,event.clientX,event.clientY,2));
      const ctm = (typeof cachedScreenCTM === "function" ? cachedScreenCTM(svg) : svg.getScreenCTM());
      if (!ctm) return;
      pan = {
        pointerId:event.pointerId,
        startX:event.clientX,
        startY:event.clientY,
        center:boxCenter(camera),
        inverse:ctm.inverse(),
        drawing:drawingNow && !roadTap && !onBoard,
        roadTap:roadTap,
        moved:false
      };
      if (roadTap) return;
      document.getElementById("routeHoverTile")?.remove();
      event.preventDefault();
      try { svg.setPointerCapture(event.pointerId); } catch (err) {}
      updateButton();
    }

    svg.addEventListener("pointermove", function(event) {
      if (!pan) {
        let drawingNow = false;
        try { drawingNow = !!drawing; } catch (_) {}
        canPanHere = mode === "detail" && !schematicLocked() && (!drawingNow || !!(window.routeDragNearestRoadTile &&
          !window.routeDragNearestRoadTile(svg,event.clientX,event.clientY,2)));
        updateButton();
      }
      if (!pan || event.pointerId !== pan.pointerId || !camera) return;
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      // A road tap that has not moved yet is still a tap: leave its moves to
      // the drawing hover.
      if (pan.roadTap && !pan.moved && Math.hypot(dx, dy) < PAN_THRESHOLD_PX) return;
      event.stopImmediatePropagation();
      if (!pan.moved && Math.hypot(dx, dy) < PAN_THRESHOLD_PX) return;
      if (!pan.moved && pan.roadTap) {
        // The road tap became a drag: take the pointer now.
        document.getElementById("routeHoverTile")?.remove();
        try { svg.setPointerCapture(event.pointerId); } catch (err) {}
      }
      pan.moved = true;
      event.preventDefault();

      if (!(wrapWidth() > 0) || !(wrapHeight() > 0)) return;
      const center = {
        x:pan.center.x - dx*pan.inverse.a - dy*pan.inverse.c,
        y:pan.center.y - dx*pan.inverse.b - dy*pan.inverse.d
      };
      leaveRest();
      stopFollow();
      const fixed = clampCenter(center, camera.w, camera.h);
      camera = { x:fixed.x - camera.w / 2, y:fixed.y - camera.h / 2, w:camera.w, h:camera.h };
      detailCenter = fixed;
      applyBox(camera, zoomPreviewing);
    }, true);

    function finishPan(event) {
      if (!pan || event.pointerId !== pan.pointerId) return;
      const moved = pan.moved || pan.drawing;
      try { svg.releasePointerCapture(event.pointerId); } catch (err) {}
      pan = null;
      updateButton();
      if (moved) {
        suppressClick = true;
      }
      settleZoom();
    }

    svg.addEventListener("pointerup", finishPan);
    // An uncaptured road tap can be released outside the map.
    window.addEventListener("pointerup", finishPan);
    svg.addEventListener("pointercancel", finishPan);
    // Only the map's own capture ending finishes a pan. A finger pressed on a
    // road is implicitly captured by that SVG child; moving the capture to the
    // map when a road tap becomes a pan fires the child's lostpointercapture,
    // which bubbles here (review of #331).
    svg.addEventListener("lostpointercapture", function(event) { if (event.target === svg) finishPan(event); });
    window.addEventListener("blur", function() { touches.clear(); heldPointers.clear(); pinch = null; pinching = false; gestureZoom = null; if (pan) finishPan({pointerId:pan.pointerId}); settleZoom(); });
    svg.addEventListener("click", function(event) {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = false;
    }, true);

    // A mouse or pen click goes to the element that was pressed, and nowhere
    // once that element has left the page. A map redraw replaces the stop
    // markers and the route overlay, and one comes seconds after an edit,
    // when its search ends: a stop clicked just then did nothing.
    // So a press that nothing captured, whose element was redrawn away by the
    // release and which got no click, is given one on the element now at
    // that place. A touch tap is hit-tested at its release and always arrives
    // (DECISIONS.md 2026-12-25).
    let pressed = null;
    mapWrap.addEventListener("pointerdown", function(event) {
      pressed = null;
      if (event.pointerType === "touch" || !event.isPrimary || event.button !== 0) return;
      if (!event.target || !event.target.closest || !event.target.closest("#mapWrap > svg")) return;
      pressed = { id:event.pointerId, target:event.target, x:event.clientX, y:event.clientY };
    }, true);
    const dropPressed = function(event) { if (pressed && event.pointerId === pressed.id) pressed = null; };
    mapWrap.addEventListener("gotpointercapture", dropPressed, true);
    window.addEventListener("pointercancel", dropPressed, true);
    window.addEventListener("pointerup", function(event) {
      const down = pressed;
      if (!down || event.pointerId !== down.id) return;
      pressed = null;
      if (down.target.isConnected) return;
      const x = event.clientX, y = event.clientY, type = event.pointerType;
      let clicked = false;
      const seen = function() { clicked = true; };
      window.addEventListener("click", seen, true);
      setTimeout(function() {
        window.removeEventListener("click", seen, true);
        const now = clicked ? null : document.elementFromPoint(x, y);
        // As a click needs: released on what was pressed.
        if (!now || !now.closest || !now.closest("#mapWrap > svg") || document.elementFromPoint(down.x, down.y) !== now) return;
        const Click = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
        now.dispatchEvent(new Click("click", { bubbles:true, cancelable:true, composed:true, view:window, detail:1,
          clientX:x, clientY:y, button:0, pointerId:down.id, pointerType:type, isPrimary:true }));
      }, 0);
    }, true);

    // renderMap() deliberately restores the level's fit viewBox each time it
    // redraws. Reapply the camera in the same JS turn so route edits do not
    // kick the player out of detail view.
    if (typeof renderMap === "function") {
      const originalRenderMapForView = renderMap;
      renderMap = function() {
        const result = originalRenderMapForView.apply(this, arguments);
        applyView();
        return result;
      };
    }

    // A reset starts from the predictable whole-map view at 100%.
    if (typeof resetAll === "function") {
      const originalResetAllForView = resetAll;
      resetAll = function() {
        mode = "fit";
        realisticZoom = 1;
        playerZoom = false;
        openedAt = null;
        cancelZoomWork(); touches.clear(); heldPointers.clear(); pinch = null; pinching = false; gestureZoom = null;
        camera = null;
        detailCenter = null; followCentre = false; manualReach = null; stopFollow();
        fitCenter = null;
        pan = null;
        const result = originalResetAllForView.apply(this, arguments);
        applyView();
        return result;
      };
    }

    if (typeof loadLevel === "function") {
      const originalLoadLevelForView = loadLevel;
      // loadLevel() is now async (see maps/index.js's own wrapper comment).
      // applyView() only reads VIEW_BOX/GRID_BOUNDS, which loadLevel sets
      // synchronously before its first await -- so this was not actually
      // reading stale geometry -- but awaiting the real completion here is
      // strictly more correct and keeps this wrapper's own returned promise
      // meaningful for any future caller that awaits loadLevel().
      // A player's own zoom carries to the next map, centred on it within the
      // usual edge limits; otherwise the map opens at its opening view.
      loadLevel = async function() {
        mode = "fit";
        if (!playerZoom) {
          realisticZoom = 1;
          openingZoomPending = true;
        }
        openedAt = null;
        cancelZoomWork(); touches.clear(); heldPointers.clear(); pinch = null; pinching = false; gestureZoom = null;
        camera = null;
        detailCenter = null; followCentre = false; manualReach = null; stopFollow();
        fitCenter = null;
        pan = null;
        const result = await originalLoadLevelForView.apply(this, arguments);
        applyView();
        // A zoom kept from the last map never leaves this one part way
        // through the blend (its fit differs): to the nearer end.
        const t = blendT();
        if (t > 0 && t < 1) { realisticZoom = zoomAtT(t < .5 ? 0 : 1); applyView(); }
        return result;
      };
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(function() { wrapSize = null; panelInsets = null; keepBlendEnd(); applyView(); });
      observer.observe(mapWrap);
    } else {
      window.addEventListener("resize", function() { wrapSize = null; panelInsets = null; keepBlendEnd(); applyView(); });
    }

    resetCamera();
  }
})();
