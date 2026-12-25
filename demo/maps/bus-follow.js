/* Follow a bus with the camera (owner's bucket list 2026-12, item 18).
 *
 * A tap or click on a bus starts it: the camera keeps the bus where the
 * resting centre would be (maps/map-view-controls.js, mapCameraFollow), a
 * ring in its route's colour marks it, and a notice at the top of the map
 * says which bus is followed, with x to stop. A pan, Esc, the x, a level
 * load, a reset, the whole-map view or the schematic stop it; a zoom keeps
 * it, and so does starting to draw or drag a route. The stop on a tile and a route being drawn keep their taps: a bus
 * dwelling on a stop is followed by tapping it off the stop's tile.
 *
 * Display only: it reads where each bus was last drawn (bs.drawnAt) and
 * changes nothing the simulation or the score reads.
 */
(function() {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const HIT_PX = 18;            // a tap this close to a bus's centre takes it
  let followed = null;          // the bus state followed
  let ring = null, notice = null, frame = 0;

  function mapSvg() { return document.getElementById("map"); }
  function routesNow() {
    try { return typeof simulatedRoutes === "function" ? simulatedRoutes() : []; } catch (err) { return []; }
  }
  // The route a bus state is on now (a bus taken off a route keeps its state,
  // greyed, until it has let its riders off).
  function routeOf(bs) {
    const list = routesNow();
    for (let i = 0; i < list.length; i++) {
      const states = list[i].busStates;
      if (states && states.indexOf(bs) >= 0) return list[i];
    }
    return null;
  }
  function label(r) {
    if (!r) return "Following a bus";
    if (r.retiring) return "Following a bus going out of service";
    let n = 0;
    try { n = routeNumberOf(r); } catch (err) { n = 0; }
    return n ? "Following a route " + n + " bus" : "Following a bus";
  }

  function showNotice(r) {
    const wrap = document.getElementById("mapWrap");
    if (!wrap) return;
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "busFollowNotice";
      notice.setAttribute("role", "status");
      // As the map's other notice (blockedActionHint): panel colours, small
      // text; only its button takes taps.
      notice.style.cssText = "position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:69;display:flex;align-items:center;gap:10px;max-width:calc(100% - 32px);padding:6px 6px 6px 12px;background:var(--panel);color:var(--text);border:1px solid var(--border);font:12px/1.5 var(--sans);box-shadow:0 6px 18px #0008;pointer-events:none;white-space:nowrap;";
      const text = document.createElement("span");
      text.className = "bus-follow-text";
      // Below it, how the bus runs and the next stops it leaves, with when
      // (bucket list item 17; maps/timetable-overlay.js, busNext).
      const next = document.createElement("span");
      next.className = "bus-follow-next";
      next.style.cssText = "color:var(--muted);font-variant-numeric:tabular-nums;";
      const lines = document.createElement("span");
      lines.style.cssText = "display:flex;flex-direction:column;";
      lines.appendChild(text); lines.appendChild(next);
      const close = document.createElement("button");
      close.type = "button";
      close.textContent = "×";
      close.title = "Stop following (Esc)";
      close.setAttribute("aria-label", "Stop following the bus");
      close.style.cssText = "pointer-events:auto;min-width:28px;height:28px;padding:0;background:none;color:var(--text);border:1px solid var(--border);font:16px/1 var(--sans);cursor:pointer;";
      close.addEventListener("click", function(event) { event.stopPropagation(); stop(); });
      notice.appendChild(lines); notice.appendChild(close);
    }
    if (!notice.isConnected) { wrap.appendChild(notice); placeNotice(); watchHud(true); }
    const text = label(r);
    const span = notice.querySelector(".bus-follow-text");
    if (span.textContent !== text) span.textContent = text;
    showNext(r);
  }

  // Worked out twice a second, not every frame.
  const NEXT_MS = 500;
  let nextAt = 0, nextShown = null;
  function minuteText(abs) { return String(((Math.round(abs) % 60) + 60) % 60).padStart(2, "0"); }
  function showNext(r) {
    const now = Date.now();
    if (now - nextAt < NEXT_MS) return;
    nextAt = now;
    const tt = window.GoodServiceTimetableOverlay;
    const info = tt && typeof tt.busNext === "function" && followed ? tt.busNext(r, followed, 3) : null;
    const parts = [];
    if (info && info.delay !== null) {
      const d = info.delay;
      parts.push(["Now ", null], d === 0 ? ["on time", "good"] : d > 0 ? [d + " min late", "bad"] : [(-d) + " min early", "accent"]);
    }
    if (info && info.stops.length) {
      if (parts.length) parts.push([" \u00b7 next ", null]); else parts.push(["Next ", null]);
      info.stops.forEach(function(x, i) {
        // By place, as everywhere (stopPlaceLabel; owner, 2026-12-25).
        let name = x.stop;
        try { name = stopPlaceLabel(x.stop, info.stops.map(function(y) { return y.stop; })); } catch (err) {}
        parts.push([(i ? " \u00b7 " : "") + name, null]);
        if (x.expected !== null) parts.push([" ", null], [minuteText(x.expected), "text"]);
      });
    }
    const sig = JSON.stringify(parts);
    if (sig === nextShown) return;
    nextShown = sig;
    const el = notice.querySelector(".bus-follow-next");
    el.textContent = "";
    el.hidden = !parts.length;
    parts.forEach(function(p) {
      if (!p[1]) { el.appendChild(document.createTextNode(p[0])); return; }
      const b = document.createElement("b");
      b.textContent = p[0];
      b.style.color = "var(--" + p[1] + ")";
      if (p[1] === "text") b.style.fontWeight = "400";
      el.appendChild(b);
    });
  }

  // Below the score box where it spans the map's middle (a phone). Read
  // when the notice appears and on a resize, not every frame: a read of
  // layout each frame forces a layout pass while the buses move.
  function placeNotice() {
    const wrap = document.getElementById("mapWrap");
    if (!notice || !notice.isConnected || !wrap) return;
    const w = wrap.getBoundingClientRect(), hud = document.getElementById("layoutTopHud");
    const h = hud ? hud.getBoundingClientRect() : null, mid = w.left + w.width / 2;
    const top = (h && h.width && h.left < mid && h.right > mid ? Math.max(0, h.bottom - w.top) : 0) + 12;
    notice.style.top = top + "px";
  }
  window.addEventListener("resize", placeNotice);
  // The score box changes height without a resize (Solution space opens in
  // it): follow its size while the notice shows (review of #467).
  let hudWatch = null;
  function watchHud(on) {
    if (hudWatch) { hudWatch.disconnect(); hudWatch = null; }
    const hud = document.getElementById("layoutTopHud");
    if (on && hud && typeof ResizeObserver === "function") {
      hudWatch = new ResizeObserver(function() { placeNotice(); });
      hudWatch.observe(hud);
    }
  }

  function placeRing(bs, r) {
    const host = document.getElementById("mapDynamicTop") || document.getElementById("mapDynamic");
    if (!host || !bs.drawnAt) return;
    if (!ring) {
      ring = document.createElementNS(NS, "circle");
      ring.setAttribute("id", "busFollowRing");
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke-width", "3");
      ring.setAttribute("vector-effect", "non-scaling-stroke");
      ring.setAttribute("pointer-events", "none");
    }
    // renderMap may rebuild the layer: put the ring back on top.
    if (ring.parentNode !== host || ring.nextSibling) host.appendChild(ring);
    let length = 0;
    try { length = Number(VEHICLE_LENGTH); } catch (err) { length = 0; }
    ring.setAttribute("r", String((length > 0 ? length : 20) * 0.75));
    ring.setAttribute("cx", bs.drawnAt.x.toFixed(1));
    ring.setAttribute("cy", bs.drawnAt.y.toFixed(1));
    const colour = r && r.color ? r.color : "#ffffff";
    if (ring.getAttribute("stroke") !== colour) ring.setAttribute("stroke", colour);
  }

  function tick() {
    frame = 0;
    if (!followed) return;
    const r = routeOf(followed);
    // Drawing or dragging a route moves the camera itself.
    if (!r || busyDrawing()) { stop(); return; }
    placeRing(followed, r);
    showNotice(r);
    frame = requestAnimationFrame(tick);
  }

  function cleanUp() {
    followed = null;
    nextAt = 0; nextShown = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (ring) ring.remove();
    if (notice) notice.remove();
    watchHud(false);
  }
  function stop() {
    // The camera's onStop runs cleanUp.
    if (window.mapCameraFollow && window.mapCameraFollow.active()) window.mapCameraFollow.stop();
    else cleanUp();
  }

  function start(bs) {
    if (!window.mapCameraFollow) return false;
    if (followed === bs) return true;
    if (followed) stop();
    followed = bs;
    const ok = window.mapCameraFollow.start(function() {
      return followed === bs && routeOf(bs) && bs.drawnAt ? bs.drawnAt : null;
    }, cleanUp);
    if (!ok) { cleanUp(); return false; }
    tick();
    return true;
  }

  // The bus under a screen point, if any: the nearest drawn bus within its
  // own length or HIT_PX on screen, whichever is larger.
  function busAt(clientX, clientY) {
    const svg = mapSvg();
    if (!svg || typeof svg.getScreenCTM !== "function") return null;
    const m = svg.getScreenCTM();
    if (!m) return null;
    const inv = m.inverse();
    const x = inv.a * clientX + inv.c * clientY + inv.e, y = inv.b * clientX + inv.d * clientY + inv.f;
    const scale = Math.hypot(m.a, m.b) || 1;
    let length = 0;
    try { length = Number(VEHICLE_LENGTH); } catch (err) { length = 0; }
    let best = null, bestD = Math.max(HIT_PX / scale, (length > 0 ? length : 0) * 0.6);
    routesNow().forEach(function(r) {
      (r.busStates || []).forEach(function(bs) {
        if (!bs.drawnAt) return;
        const d = Math.hypot(bs.drawnAt.x - x, bs.drawnAt.y - y);
        if (d <= bestD) { best = bs; bestD = d; }
      });
    });
    return best;
  }

  function onStopTile(svg, clientX, clientY) {
    try {
      if (window.schematicTapStop && window.schematicTapStop(clientX, clientY)) return true;
      const tile = clientToTile(svg, clientX, clientY);
      return !!(tile && STOP_TILE_TO_NAME && STOP_TILE_TO_NAME[tile[0] + "," + tile[1]]);
    } catch (err) { return false; }
  }
  function busyDrawing() {
    try { if (drawing) return true; } catch (err) {}
    return !!document.getElementById("mapRouteEdit")?.classList.contains("route-edit-dragging");
  }

  // A tap at a screen point: follows the bus there, unless a route is being
  // drawn or the point is on a stop's tile. True if it took the tap. Also
  // called by maps/route-drag-edit.js for a press on a route's line, which
  // lies under every bus.
  function tapAt(clientX, clientY) {
    const svg = mapSvg();
    if (!svg || busyDrawing() || onStopTile(svg, clientX, clientY)) return false;
    const bs = busAt(clientX, clientY);
    return !!bs && start(bs);
  }

  function bind() {
    const svg = mapSvg();
    if (!svg || svg.__busFollowBound) return;
    svg.__busFollowBound = true;
    // Capture, after the camera's own (a pan's click is dropped there first).
    svg.addEventListener("click", function(event) {
      if (event.button !== 0) return;
      if (event.target && event.target.closest && event.target.closest(".stop-marker")) return;
      if (!tapAt(event.clientX, event.clientY)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
  document.addEventListener("keydown", function(event) {
    if (event.key === "Escape" && followed) stop();
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
  // The map svg may be created after load.
  window.addEventListener("load", bind);

  window.GoodServiceBusFollow = { start: start, stop: stop, tapAt: tapAt, followed: function() { return followed; }, busAt: busAt };
})();
