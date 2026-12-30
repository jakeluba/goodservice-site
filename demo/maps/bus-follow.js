/* Follow a bus with the camera (owner's bucket list 2026-12, item 18).
 *
 * A tap or click on a bus starts it: the camera keeps the bus where the
 * resting centre would be (maps/map-view-controls.js, mapCameraFollow), a
 * ring in its route's colour marks it, and a notice at the top of the map
 * says which bus is followed, with x to stop. A pan, Esc, the x, a level
 * load, a reset, the whole-map view or the schematic stop it; a zoom keeps
 * it, and so does starting to draw or drag a route.
 *
 * It is the bus that is followed, whatever it does (owner, 2026-12-26): the
 * same bus state goes from route to route, grey to its next stop when taken
 * off (RETIRING_ROUTES), off the map where it left (OFFMAP_BUSES, "No bus
 * teleports", 2026-12-18), and back on a route from there (reenterOffMapBus);
 * an undo moves buses with changeBuses too. While it is off the map the
 * camera stays on the spot where it left, and the notice says so. The stop on a tile and a route being drawn keep their taps: a bus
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
  // The route a bus state is drawn on now (a bus taken off a route keeps its
  // state, greyed, until it has let its riders off).
  function routeOf(bs) {
    const list = routesNow();
    for (let i = 0; i < list.length; i++) {
      const states = list[i].busStates;
      if (states && states.indexOf(bs) >= 0) return list[i];
    }
    return null;
  }
  // Where the bus is now: {kind, r, live, off}. kind: "route" (in service on
  // live), "joining" (driving out of service to live: a transition), "grey"
  // (taken off, to let its riders off at its next stop; r is its
  // RETIRING_ROUTES entry), "off" (waiting off the map: off is its
  // OFFMAP_BUSES entry). Null once it is nowhere (a level load or reset).
  function whereIs(bs) {
    const r = routeOf(bs);
    if (r && r.retiring) return { kind: "grey", r: r, live: null, off: null };
    if (r) {
      let live = null;
      try { live = routes.find(function(x) { return (x.busStates || []).indexOf(bs) >= 0; }) || null; } catch (err) {}
      return { kind: bs.transition ? "joining" : "route", r: r, live: live || r, off: null };
    }
    let off = null;
    try { off = OFFMAP_BUSES.find(function(o) { return o.bs === bs; }) || null; } catch (err) {}
    return off ? { kind: "off", r: null, live: null, off: off } : null;
  }
  function routeNumber(r) {
    let n = 0;
    try { n = r ? routeNumberOf(r) : 0; } catch (err) { n = 0; }
    return n;
  }
  function routeById(id) {
    try { return id === null || id === undefined ? null : routes.find(function(x) { return x.id === id; }) || null; } catch (err) { return null; }
  }
  // What the bus is doing now, as the notice's first line.
  function label(at) {
    if (!at) return "Following a bus";
    if (at.kind === "route") {
      const n = routeNumber(at.live);
      return n ? "Following a route " + n + " bus" : "Following a bus";
    }
    if (at.kind === "joining") {
      const n = routeNumber(at.live);
      return n ? "Following a bus on its way to route " + n : "Following a bus out of service";
    }
    if (at.kind === "grey") {
      const n = routeNumber(routeById(at.r.replacesRouteId));
      return "Following a bus out of service" + (n ? ", then on route " + n : "");
    }
    const n = routeNumber(routeById(at.off.assignedTo));
    return n ? "Following a bus off the map, coming back for route " + n : "Following a bus waiting off the map";
  }

  function showNotice(at) {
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
      // Below it, how the bus runs (bucket list item 17;
      // maps/timetable-overlay.js, busNext) and how many of its riders are
      // happy and unhappy (owner, 2026-12-26; maps/passenger-happiness.js).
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
    const text = label(at);
    const span = notice.querySelector(".bus-follow-text");
    if (span.textContent !== text) span.textContent = text;
    notice.dataset.state = at ? at.kind : "";
    showNext(at);
  }

  // Worked out twice a second, not every frame.
  const NEXT_MS = 500;
  let nextAt = 0, nextShown = null;
  // The followed bus's riders by their mood, as the meter counted them
  // (GoodServiceHappiness.mood): {aboard, happy, unhappy}. Display only.
  function riderMoods(bs) {
    const h = window.GoodServiceHappiness, out = { aboard: 0, happy: 0, unhappy: 0 };
    const judged = h && typeof h.mood === "function" && h.available();
    (bs.seatOccupied || []).forEach(function(on, i) {
      const t = on && bs.seatTraveler ? bs.seatTraveler[i] : null;
      if (!on) return;
      out.aboard++;
      const m = judged && t ? h.mood(t.id) : null;
      if (m) out[m]++;
    });
    return out;
  }
  function minuteText(abs) { return String(((Math.round(abs) % 60) + 60) % 60).padStart(2, "0"); }
  function showNext(at) {
    const now = Date.now();
    if (now - nextAt < NEXT_MS) return;
    nextAt = now;
    const tt = window.GoodServiceTimetableOverlay;
    // How it runs only in service; its riders wherever it is (a grey bus
    // still has them until its next stop; off the map, nobody).
    const r = at && at.kind === "route" ? at.live : null;
    // A map whose passengers are never judged (no yardsticks: free play)
    // keeps the next stops, with when, in place of a meter that would stay
    // grey (review of #586).
    const h = window.GoodServiceHappiness;
    const judging = !!(h && typeof h.mood === "function" && h.available());
    const info = tt && typeof tt.busNext === "function" && followed && r ? tt.busNext(r, followed, judging ? 1 : 3) : null;
    const parts = [];
    if (info && info.delay !== null) {
      const d = info.delay;
      parts.push(["Now ", null], d === 0 ? ["on time", "good"] : d > 0 ? [d + " min late", "bad"] : [(-d) + " min early", "accent"]);
    }
    // Elsewhere, in place of the next stops (owner, 2026-12-26): a meter of the riders.
    // moods (riderMeter). Nobody is judged before the network has reached
    // every place once (passengerServiceStartMs), nor a rider who boarded
    // before their first look: their faces are grey and level.
    let meter = null;
    if (!judging) {
      // Never judged: the stops when the forecast has them, else nothing
      // (no meter: its faces would stay grey; review of #586).
      // Out of service (no forecast, a grey bus): how many still ride.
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
      else if (followed && at && at.kind !== "route" && at.kind !== "off") {
        const n = riderMoods(followed).aboard;
        if (n) parts.push([(parts.length ? " \u00b7 " : "") + n + " aboard", null]);
      }
    }
    else if (followed && at && at.kind !== "off") {
      const m = riderMoods(followed), sep = parts.length ? " \u00b7 " : "";
      let started = false;
      try { started = typeof passengerServiceStartMs !== "function" || passengerServiceStartMs() !== null; } catch (err) {}
      if (!started) { m.happy = 0; m.unhappy = 0; }
      if (!m.aboard) parts.push([sep + "Nobody aboard", null]);
      else { parts.push([sep, null]); meter = m; }
    }
    const sig = JSON.stringify([parts, meter]);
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
    if (meter) el.appendChild(riderMeter(meter));
  }

  // The riders' meter (owner, 2026-12-26: "a little meter consisting of 10
  // half-overlapping faces. Each face would mean 3 people and it could change
  // its color at 1/3 or 2/3 line (of the visible portion) if there's a need.
  // The empty seats would show as empty space at the end."). The faces are
  // the happiness meter's face (maps/passenger-happiness.js): happy riders
  // first, smiling in the good colour; then unhappy ones, frowning in the bad
  // colour; then those not judged yet, level in grey. Each face lies over the
  // right half of the one before, so a face shows its left half, the last
  // its whole; a rider is a third of what shows. Empty seats are empty
  // space, the meter as wide for an empty bus as for a full one.
  const PER_FACE = 3, FACE = 16, STEP = 8;
  const MOUTH = { happy: "M4.2 9.4L8 11.8L11.8 9.4", unhappy: "M4.2 11.8L8 9.4L11.8 11.8", none: "M4.2 10.6L8 10.6L11.8 10.6" };
  const MOOD_COLOUR = { happy: "var(--good)", unhappy: "var(--bad)", none: "var(--muted)" };
  function riderMeter(m, seats) {
    const capacity = seats || (followed && followed.seatOccupied && followed.seatOccupied.length) || 30;
    const faces = Math.ceil(capacity / PER_FACE), width = FACE + (faces - 1) * STEP;
    const moods = [];
    for (let i = 0; i < m.happy; i++) moods.push("happy");
    for (let i = 0; i < m.unhappy; i++) moods.push("unhappy");
    while (moods.length < m.aboard) moods.push("none");
    const shown = Math.ceil(m.aboard / PER_FACE);
    let body = "";
    for (let k = 0; k < shown; k++) {
      const left = k * STEP, last = k === shown - 1, seen = last ? FACE : STEP;
      // This face's thirds, runs of one mood drawn as one clipped face.
      let j = 0;
      while (j < PER_FACE && moods[k * PER_FACE + j]) {
        const mood = moods[k * PER_FACE + j];
        let e = j;
        while (e + 1 < PER_FACE && moods[k * PER_FACE + e + 1] === mood) e++;
        const filledToEnd = e === PER_FACE - 1;
        // Past the face's edges a little, for its outline; a face under the
        // next one is drawn on under it.
        const x0 = j === 0 ? left - 1 : left + seen * j / PER_FACE;
        const x1 = filledToEnd ? left + FACE + 1 : left + seen * (e + 1) / PER_FACE;
        const id = "bfm" + k + "_" + j;
        body += "<clipPath id='" + id + "'><rect x='" + x0.toFixed(2) + "' y='-1' width='" + (x1 - x0).toFixed(2) + "' height='" + (FACE + 2) + "'/></clipPath>" +
          "<g clip-path='url(#" + id + ")' data-mood='" + mood + "' data-seats='" + (e - j + 1) + "'><g transform='translate(" + left + " 0)'>" +
          "<circle cx='8' cy='8' r='7.5' fill='" + MOOD_COLOUR[mood] + "' stroke='var(--panel)' stroke-width='1.2'/>" +
          "<rect x='4.6' y='4.6' width='2' height='2' fill='var(--bg,#111310)'/><rect x='9.4' y='4.6' width='2' height='2' fill='var(--bg,#111310)'/>" +
          "<path d='" + MOUTH[mood] + "' fill='none' stroke='var(--bg,#111310)' stroke-width='1.5' stroke-linecap='square'/></g></g>";
        j = e + 1;
      }
    }
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "bus-follow-riders");
    svg.setAttribute("viewBox", "-1 -1 " + (width + 2) + " " + (FACE + 2));
    svg.setAttribute("role", "img");
    const rest = m.aboard - m.happy - m.unhappy, words = [];
    if (m.happy) words.push(m.happy + " happy");
    if (m.unhappy) words.push(m.unhappy + " unhappy");
    if (rest) words.push(rest + " not judged yet");
    words.push((capacity - m.aboard) + " seats free");
    svg.setAttribute("aria-label", words.join(", "));
    svg.dataset.happy = m.happy; svg.dataset.unhappy = m.unhappy; svg.dataset.unjudged = rest; svg.dataset.aboard = m.aboard; svg.dataset.capacity = capacity;
    svg.style.cssText = "display:inline-block;height:14px;width:" + ((width + 2) * 14 / (FACE + 2)).toFixed(1) + "px;vertical-align:-3px;overflow:visible;";
    svg.innerHTML = body;
    return svg;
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
  // The score box changes height without a resize (its status line opens,
  // Next appears): follow its size while the notice shows (review of #467).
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

  // Where the camera holds while the bus is off the map: where it was last
  // drawn, which is where it left (and where it will come back).
  let spot = null;
  function tick() {
    frame = 0;
    if (!followed) return;
    const at = whereIs(followed);
    // Drawing or dragging a route moves the camera itself.
    if (!at || busyDrawing()) { stop(); return; }
    if (at.kind === "off") { if (ring) ring.remove(); }
    else { placeRing(followed, at.kind === "grey" ? at.r : at.live); if (followed.drawnAt) spot = { x: followed.drawnAt.x, y: followed.drawnAt.y }; }
    showNotice(at);
    frame = requestAnimationFrame(tick);
  }

  function cleanUp() {
    followed = null; spot = null;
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
    if (!followRestoreDone) followChosen = true;
    if (followed === bs) return true;
    if (followed) stop();
    followed = bs;
    spot = bs.drawnAt ? { x: bs.drawnAt.x, y: bs.drawnAt.y } : null;
    const ok = window.mapCameraFollow.start(function() {
      if (followed !== bs) return null;
      const at = whereIs(bs);
      if (!at) return null;
      return at.kind === "off" ? spot : bs.drawnAt || spot;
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
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
  // The map svg may be created after load.
  window.addEventListener("load", bind);

  // The followed bus is kept with the network and its city (owner,
  // 2026-12-29): where it is (its route and place in that route's buses, or
  // its place off the map) is written while it is followed and when the page
  // goes, and once the saved city is back the same bus is followed again.
  // Only on a page that opened with the map's saved network, and only when
  // its city was put back: a fresh city's buses are not the ones saved.
  function followKey() {
    const K = window.GoodServiceNetworkKeep;
    let lv = null;
    try { lv = sessionLevelPicks[currentLevelIndex]; } catch (err) { return null; }
    if (!K || !lv || lv.mapId == null) return null;
    return { key: K.keyFor(lv) + ".follow", map: (lv.mode === "free" ? "free:" : "course:") + lv.mapId };
  }
  function followPlace(bs) {
    let off = -1;
    try { off = OFFMAP_BUSES.findIndex(function(o) { return o.bs === bs; }); } catch (err) {}
    if (off >= 0) return { off: off };
    const list = routesNow();
    for (let i = 0; i < list.length; i++) {
      const j = (list[i].busStates || []).indexOf(bs);
      if (j >= 0) return { i: i, id: list[i].id === undefined ? null : list[i].id, j: j };
    }
    return null;
  }
  function busAtPlace(p) {
    if (!p) return null;
    if (p.off !== undefined) { try { const o = OFFMAP_BUSES[p.off]; return o ? o.bs : null; } catch (err) { return null; } }
    const list = routesNow();
    let r = list[p.i];
    if (!r || (p.id !== null && r.id !== p.id)) r = p.id !== null ? list.find(function(x) { return x.id === p.id; }) : null;
    return r && r.busStates ? r.busStates[p.j] || null : null;
  }
  let followSaveAt = 0;
  // Until the saved city is back the saved bus is kept, whatever the page
  // does meanwhile (going to the background saves; review of #640), unless
  // the player follows a bus of their own first.
  let followRestoreDone = false, followChosen = false;
  function saveFollow() {
    const k = followKey();
    if (!k) return;
    if (!followRestoreDone && !followChosen && window.__networkKeepPending) return;
    const place = followed ? followPlace(followed) : null;
    try {
      if (place) window.localStorage.setItem(k.key, JSON.stringify(Object.assign({ map: k.map }, place)));
      else window.localStorage.removeItem(k.key);
    } catch (err) {}
  }
  setInterval(function() { if (followed || followSaveAt) { followSaveAt = followed ? 1 : 0; saveFollow(); } }, 5000);
  window.addEventListener("pagehide", saveFollow);
  document.addEventListener("visibilitychange", function() { if (document.visibilityState === "hidden") saveFollow(); });
  // The saved bus stays saved until it is followed again or there is
  // definitely nothing to follow: not merely until the restore is reported,
  // as the bus is taken up a frame later and a phone put away meanwhile saved
  // over it (second review of #640).
  let followRestoreSeen = false;
  window.addEventListener("goodservice-simrestored", function(e) {
    if (followRestoreSeen) return;
    followRestoreSeen = true;
    const done = function() { followRestoreDone = true; };
    if (followChosen) return done();
    const r = e.detail;
    if (!window.__networkKeepPending || (r !== "restored" && r !== "sent to the worker")) return done();
    const k = followKey();
    let p = null;
    try { p = JSON.parse(window.localStorage.getItem(k ? k.key : "") || "null"); } catch (err) { p = null; }
    if (!p || p.map !== k.map) return done();
    // In the worker the page's copy holds the restored buses once the restore
    // is reported; a frame later they have been drawn (drawnAt).
    requestAnimationFrame(function() {
      const bs = followChosen ? null : busAtPlace(p);
      done();
      if (bs) start(bs);
    });
  });

  window.GoodServiceBusFollow = { start: start, stop: stop, tapAt: tapAt, followed: function() { return followed; }, busAt: busAt,
    // For the browser check: the riders' meter for given counts.
    riderMeter: riderMeter };
})();
