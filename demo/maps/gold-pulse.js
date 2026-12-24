/* The gold pulse (prototype; research recommendation 3, "a stronger gold
   payoff"; DECISIONS.md 2026-12-23). When a newly computed final score
   reaches gold, a short gold light runs once along each of the player's
   route lines, in the direction its buses run, while the lines are edged in
   the gold accent; then all of it fades and is removed. A pass and silver
   play it too, edged in their tiers' colours (owner, 2026-12-24: "zero
   effects when only pass, easy to miss"): the off-white of the text and
   --silver, as the Next button takes them (UI_STYLE_GUIDE.md).

   Display only: it copies the route lines already drawn and never touches
   routes, scoring or the simulation. Once per better tier a map visit,
   like the tier stings (maps/game-audio.js): a rescore or redraw does not
   replay it, a pass then gold plays it twice. With reduced motion there is no travelling light, only
   the gold edge fading in and out.

   It draws above everything on the map: in the realistic view into
   #mapDynamicTop (the same viewBox as #map), in the schematic view into
   #mapSchematicTransit, copying that view's own lines. Its widths are in
   screen pixels, so it reads the same at every zoom. renderMap may wipe
   #mapDynamicTop, so each frame puts the group back if it was removed. */
(function() {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const GOLD = "#ddb44f", LIGHT = "#fffaeb";
  const EDGES = { pass: "#f2efe7", silver: "#c4c8bf", gold: GOLD }, RANK = { pass: 1, silver: 2, gold: 3 };
  const TRAVEL_MS = 1400, EDGE_IN_MS = 250, TOTAL_MS = 2100;
  let playedKey = null, playedRank = 0, running = null;

  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (err) { return false; }
  }
  function schematicShown() {
    try { return typeof window.schematicViewShown === "function" && !!window.schematicViewShown(); } catch (err) { return false; }
  }
  // The route lines on screen and the layer to draw over them. Dashed lines
  // are drafts or retiring routes, not the network.
  function sources() {
    if (schematicShown()) {
      const overlay = document.getElementById("mapSchematicTransit");
      if (!overlay) return null;
      return { host: overlay,
        paths: Array.from(overlay.querySelectorAll(".schematic-route-line")).filter(function(p) { return typeof p.getTotalLength === "function" && !p.getAttribute("stroke-dasharray"); }) };
    }
    const map = document.getElementById("map"), top = document.getElementById("mapDynamicTop");
    if (!map || !top) return null;
    return { host: top,
      paths: Array.from(map.querySelectorAll("path.route-rounded-path[data-route-id]")).filter(function(p) { return typeof p.getTotalLength === "function" && !p.getAttribute("stroke-dasharray"); }) };
  }
  function copyPath(src, cls) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", src.getAttribute("d"));
    p.setAttribute("class", cls);
    p.setAttribute("fill", "none");
    p.setAttribute("pointer-events", "none");
    return p;
  }
  function stop() {
    if (!running) return;
    cancelAnimationFrame(running.raf);
    if (running.group.parentNode) running.group.parentNode.removeChild(running.group);
    running = null;
  }

  // Draw the pulse now (also the check's and the developer's way in).
  function play(tier) {
    const edgeColour = EDGES[tier] || GOLD;
    stop();
    const src = sources();
    if (!src || !src.paths.length) return false;
    const reduce = reducedMotion();
    // Widths in screen pixels, turned into the host's units, so the pulse
    // reads the same at every zoom: an edge wider than the route line and a
    // pale core inside it.
    let perPx = 1;
    try { const m = src.host.getScreenCTM(); if (m && m.a > 0) perPx = 1 / m.a; } catch (err) {}
    const EDGE_PX = 8, LIGHT_PX = 5;
    const group = document.createElementNS(NS, "g");
    group.setAttribute("id", "goldPulse");
    group.setAttribute("data-tier", EDGES[tier] ? tier : "gold");
    group.setAttribute("pointer-events", "none");
    const items = src.paths.map(function(sp) {
      const edge = copyPath(sp, "gold-pulse-edge"), light = copyPath(sp, "gold-pulse-light");
      [edge, light].forEach(function(p) { p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round"); });
      edge.setAttribute("stroke", edgeColour);
      edge.setAttribute("stroke-width", (EDGE_PX * perPx).toFixed(2));
      edge.setAttribute("opacity", "0");
      const len = sp.getTotalLength() || 0;
      light.setAttribute("stroke", LIGHT);
      light.setAttribute("stroke-width", (LIGHT_PX * perPx).toFixed(2));
      // The light is about 90 px of the line on screen (at most a third of
      // it) and runs from just before the line's start to past its end.
      const dash = Math.min(len / 3, 90 * perPx);
      light.setAttribute("stroke-dasharray", dash.toFixed(1) + " " + (len + dash).toFixed(1));
      light.setAttribute("stroke-dashoffset", dash.toFixed(1));
      group.appendChild(edge);
      if (!reduce) group.appendChild(light);
      return { edge: edge, light: light, len: len, dash: dash };
    });
    src.host.appendChild(group);
    const t0 = performance.now();
    const ease = function(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
    const frame = function(now) {
      if (!running) return;
      const t = now - t0;
      // renderMap may have wiped the layer: put the pulse back on top.
      if (group.parentNode !== src.host || group.nextSibling) src.host.appendChild(group);
      const edgeOp = t < EDGE_IN_MS ? t / EDGE_IN_MS : t < TRAVEL_MS ? 1 : Math.max(0, 1 - (t - TRAVEL_MS) / (TOTAL_MS - TRAVEL_MS));
      const k = ease(Math.min(1, t / TRAVEL_MS));
      items.forEach(function(it) {
        it.edge.setAttribute("opacity", (0.6 * edgeOp).toFixed(3));
        if (!reduce) {
          it.light.setAttribute("stroke-dashoffset", (it.dash - k * (it.len + it.dash)).toFixed(1));
          if (t > TRAVEL_MS) it.light.setAttribute("opacity", "0");
        }
      });
      if (t >= TOTAL_MS) { stop(); return; }
      running.raf = requestAnimationFrame(frame);
    };
    running = { group: group, raf: requestAnimationFrame(frame) };
    return true;
  }

  window.GoodServiceGoldPulse = {
    // A newly computed final score's tier (or a pass by happy passengers),
    // on the map with this key: a tier better than any played this visit
    // plays the pulse.
    tier: function(tier, mapKey) {
      if (!RANK[tier]) return false;
      const key = String(mapKey);
      if (playedKey === key && RANK[tier] <= playedRank) return false;
      // Marked played only once it drew: with no route lines on screen yet,
      // the visit's next score tries again (review of #509).
      if (!play(tier)) return false;
      if (playedKey !== key) { playedKey = key; playedRank = 0; }
      playedRank = RANK[tier];
      return true;
    },
    // A map opened (again): its tiers pulse again.
    visit: function() { playedKey = null; playedRank = 0; stop(); },
    play: play,
    playing: function() { return !!running; },
  };
})();
