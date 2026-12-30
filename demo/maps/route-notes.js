/* Route notes (owner, 2026-12-07: "start on the route messages";
   docs/LESSON_REDESIGN_PROPOSAL.md, step b; DECISIONS.md, same date).

   When a scored network is below the pass line, the game compares each of
   its routes with the map's certified routes (the planner's candidates) and
   says what it can say for certain. Today that is one thing:

   longer   "Route 2: the same stops by a longer way." A planner route calls
            at the same stops in the same order, its round is shorter, and no
            stretch between two stops takes it longer. The note says by how
            much. Swapping it in cannot lengthen any ride.

   rule     When no such route is found and the network breaks a player rule
            that names a better network (maps/rule-checks.js: Spare time,
            Balance the load, Pool buses onto one route, Swap for a better
            route, Swap, then retune), the note says what that rule would
            change: the route to swap and for what, the routes to merge, or
            the buses to move. In the mend test those changes scored better
            for 95% to 100% of networks (DECISIONS.md, 2026-12-07). The five
            rules that name no better network give no note: making them pass
            was no better than a change at random.

   The proposal had three notes, comparing routes by the places they serve.
   Measured on the owner's log of 2026-12-06 (diagnostics/played_route_notes.js
   swaps the planner's route in and scores the network again), two of them
   pointed at a worse network in 5 cases of 6: most of the owner's routes
   outside the planner's set are a planner route run the other way round,
   and the planner keeps one direction of each loop. So a note is added here
   only once that swap test shows it helps.

   The rule notes are the game's lessons (owner, 2026-12-08: no level opens
   with a lesson; a lesson is met when the player's network breaks its rule).
   A rule note is headed by its lesson's name, "New lesson: Spare time" the
   first time the player meets it and "Lesson: Spare time" after, and its
   "Lesson" button opens the card with the rule in general terms
   (maps/lesson-card.js, which also keeps the lessons met). "Swap, then
   retune" reads to the player as "Swap for a better route": one lesson.

   - A note is a suggestion: it shows only below the pass line.
   - No pop-up: a few lines under Next in the score panel, like the hints.
     The other route is drawn dashed only when asked ("Show").
   - Not while the first-run tips run (maps/course.js, courseTips): from map
     2004 on, as the help for a stuck player (maps/hint-ladder.js), and on an
     earlier map once the tips are switched off or finished.
   - What was shown and asked for is counted for playtests
     (maps/playtest-log.js, countNote).
   - A network gets its note once its full score has stayed on screen for
     SETTLE_MS, so networks passed through on the way show nothing.
   Display only: nothing here is scored or simulated. classify() is a pure
   function of the route and the map's certified routes
   (regression_route_notes.js); ruleNote() puts the rule checks' answer into
   words (regression_rule_checks.js). */
(function() {
  "use strict";
  const REFRESH_MS = 400, SETTLE_MS = 1500, EPS = 1e-6;
  // The lesson a rule's note belongs to, where it is not the rule's own.
  const LESSON_OF = { static_pareto_semitail: "static_pareto_changes" };
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }

  // ---- A route by its stops ----------------------------------------------
  // A closed tile loop written from one of its stops, as the game roots it.
  function closedTiles(sig) {
    let x = sig.split(";").map(function(p) { return p.split(",").map(Number); });
    const si = x.findIndex(function(q) { return !!STOP_TILE_TO_NAME[q.join(",")]; });
    if (si > 0) x = x.slice(si).concat(x.slice(0, si));
    x.push(x[0].slice());
    return x;
  }
  // The stops in order from the first by name, with the time of the stretch
  // after each (to the next stop, the last one back to the first).
  function legs(stopPositions, round) {
    const n = stopPositions.length;
    let first = 0;
    for (let i = 1; i < n; i++) if (stopPositions[i][0] < stopPositions[first][0]) first = i;
    const stops = [], times = [];
    for (let k = 0; k < n; k++) {
      const a = stopPositions[(first + k) % n], b = stopPositions[(first + k + 1) % n];
      stops.push(a[0]);
      times.push(((b[1] - a[1]) % round + round) % round || round);
    }
    return { key: stops.join(">"), times: times, round: round };
  }
  // The map's certified routes, read once per map.
  let poolFor = null, poolNow = null;
  function pool() {
    const lv = read(function() { return sessionLevelPicks[currentLevelIndex]; }, null);
    const sigs = lv && (lv.certifiedCandidateRoutes || lv.certifiedRouteSpace);
    if (!Array.isArray(sigs)) return null;
    if (poolFor === sigs) return poolNow;
    const routes = [], bySig = {}, byStops = {};
    sigs.forEach(function(sig, i) {
      const tiles = closedTiles(sig), built = positionsFromTiles(tiles);
      const r = legs(built.stopPositions, built.baseCycleTime);
      r.index = i; r.sig = sig; r.tiles = tiles;
      routes.push(r); bySig[sig] = r;
      (byStops[r.key] = byStops[r.key] || []).push(r);
    });
    poolFor = sigs;
    poolNow = { routes: routes, bySig: bySig, byStops: byStops };
    return poolNow;
  }
  // A planner route timed from the tile the player's route is timed from
  // (one of the stops both have), so the two are measured alike.
  function timedFrom(q, tile) {
    const at = q.tiles.findIndex(function(t) { return t[0] === tile[0] && t[1] === tile[1]; });
    if (at <= 0) return q;
    const open = q.tiles.slice(0, -1), tiles = open.slice(at).concat(open.slice(0, at));
    tiles.push(tiles[0].slice());
    const built = positionsFromTiles(tiles);
    return legs(built.stopPositions, built.baseCycleTime);
  }
  // What can be said for certain about one route of the player's: null for a
  // planner route, or a route there is nothing certain to say about.
  function classify(route, P) {
    const sig = canonicalClosedTilePathSignature(route.tileSeq);
    if (!P || !sig || P.bySig[sig]) return null;
    const me = legs(route.stopPositions, route.baseCycleTime);
    let best = null;
    (P.byStops[me.key] || []).forEach(function(q) {
      const t = timedFrom(q, route.tileSeq[0]);
      if (t.round < me.round - EPS && t.times.every(function(x, k) { return x <= me.times[k] + EPS; }) && (!best || t.round < best.round - EPS))
        best = { route: q, round: t.round };
    });
    return best ? { kind: "longer", other: best.route, gain: me.round - best.round } : null;
  }
  // The note for a network: the route that loses most by its longer way.
  function noteFor(list) {
    const P = pool();
    let best = null;
    list.forEach(function(r) {
      const n = read(function() { return classify(r.route, P); }, null);
      if (n && (!best || n.gain > best.gain + EPS)) { n.route = r; best = n; }
    });
    return best;
  }

  // ---- A broken rule that names a better network -----------------------
  function placesOf(stopPositions) {
    const out = [];
    stopPositions.forEach(function(x) { const p = read(function() { return STOP_TO_PLACE[x[0]]; }, null); if (p && out.indexOf(p) < 0) out.push(p); });
    return out;
  }
  // The rule checks' advice as a note, undefined while they are working.
  // sync: do not wait for them (the tests).
  function ruleNote(list, drawn, sync) {
    const C = window.GoodServiceRuleChecks;
    if (!C) return null;
    const got = C.check(list, drawn || list, sync);
    if (got === undefined) return undefined;
    const a = got && got.advice;
    if (!a) return null;
    const n = { kind: "rule", bit: a.bit, skill: a.skill, lesson: LESSON_OF[a.skill] || a.skill, how: a.kind };
    if (a.kind === "buses") {
      if (!a.moves.length || a.moves.some(function(m) { return !m.route; })) return null;
      n.moves = a.moves;
      return n;
    }
    const tiles = closedTiles(a.other.sig), theirs = placesOf(positionsFromTiles(tiles).stopPositions);
    n.other = { sig: a.other.sig, tiles: tiles };
    if (a.kind === "pool") {
      if (a.routes.length < 2) return null;
      n.routes = a.routes; n.buses = a.buses;
      return n;
    }
    if (!a.route) return null;
    const mine = placesOf(a.route.route.stopPositions);
    n.route = a.route;
    n.adds = theirs.filter(function(p) { return mine.indexOf(p) < 0; });
    n.drops = mine.filter(function(p) { return theirs.indexOf(p) < 0; });
    return n;
  }

  // ---- Words -------------------------------------------------------------
  function number(r) { return read(function() { return routeNumberOf(r); }, "?"); }
  function listed(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function named(places) { return listed(places.map(function(p) { return read(function() { return placeLabel(p); }, p); })); }
  function words(n) {
    if (n.kind === "longer") {
      const min = Math.max(0.1, Math.round(n.gain * 10) / 10).toFixed(1);
      return { head: "Route " + number(n.route) + ": the same stops by a longer way.", detail: "The planner's way round is " + min + " min shorter." };
    }
    if (n.how === "buses") {
      const down = n.moves.filter(function(m) { return m.to < m.from; }), up = n.moves.filter(function(m) { return m.to > m.from; });
      const detail = "The most crowded stretch gets less crowded.";
      if (down.length === 1 && up.length === 1) {
        const k = down[0].from - down[0].to;
        return { head: "Move " + (k === 1 ? "a bus" : k + " buses") + " from route " + number(down[0].route) + " to route " + number(up[0].route) + ".", detail: detail };
      }
      return { head: "Balance the load: " + listed(n.moves.map(function(m) { return "route " + number(m.route) + " with " + m.to; })) + ".", detail: detail };
    }
    if (n.how === "pool")
      return { head: "Routes " + listed(n.routes.map(number)) + " can be one route.",
        detail: "One route serves their places at least as often on their " + n.buses + " buses." };
    if (n.bit === 26)
      return { head: "Route " + number(n.route) + " has spare time.",
        detail: n.adds.length ? "It can also serve " + named(n.adds) + " and run as often." : "It can serve one more stop and run as often." };
    return { head: "Route " + number(n.route) + ": swap it for a better route.",
      detail: n.adds.length && n.drops.length ? "A route that serves " + named(n.adds) + " instead of " + named(n.drops) + "."
        : n.adds.length ? "A route that also serves " + named(n.adds) + "."
        : n.drops.length ? "A route that leaves out " + named(n.drops) + "." : "A route through the same places." };
  }

  // ---- The network on screen, once scored ------------------------------
  function live() { return read(function() { return routes.filter(function(r) { return r.buses > 0; }); }, []); }
  function drawn() { return read(function() { return routes.slice(); }, []); }
  // The score panel's cache is emptied when a deleted route's grey bus
  // finishes while the score stays shown (maps/hint-ladder.js): the networks
  // seen with a full score on this map are kept here.
  let scored = {};
  function scoredNow() {
    return read(function() {
      const s = activeNetworkSignature(live()), r = renderScoreCacheResult;
      if (r && r.status === "ok" && Number.isFinite(r.avgTravelTime) && renderScoreCacheLevel === currentLevelIndex)
        scored[renderScoreCacheSignature] = true;
      return scored[s] ? s : null;
    }, null);
  }

  // ---- The dashed planner route ----------------------------------------
  let ghost = null;
  function hideGhost() { if (ghost) { ghost.remove(); ghost = null; } }
  function keepGhost() {
    if (!ghost || ghost.isConnected) return;
    const dyn = document.getElementById("mapDynamic");
    if (dyn) dyn.appendChild(ghost);
  }
  function showGhost(tiles) {
    hideGhost();
    const dyn = document.getElementById("mapDynamic");
    if (!dyn) return;
    const NS = "http://www.w3.org/2000/svg", w = read(function() { return TILE * 0.16; }, 6);
    ghost = document.createElementNS(NS, "g");
    ghost.id = "routeNoteGhost";
    ghost.setAttribute("pointer-events", "none");
    const pl = document.createElementNS(NS, "polyline");
    pl.setAttribute("points", tiles.map(function(t) { const p = cellCenter(t[0], t[1]); return p.x + "," + p.y; }).join(" "));
    pl.setAttribute("class", "route-note-ghost");
    pl.setAttribute("fill", "none");
    pl.setAttribute("stroke-width", String(w));
    pl.setAttribute("stroke-dasharray", (w * 2) + "," + (w * 1.6));
    ghost.appendChild(pl);
    dyn.appendChild(ghost);
  }

  // ---- The lines under Next --------------------------------------------
  let box = null;
  function ensureBox() {
    const next = document.getElementById("nextLevelBtn");
    if (!next || !next.parentNode) return null;
    if (!box) {
      box = document.createElement("div");
      box.id = "routeNote";
      box.setAttribute("role", "status");
    }
    // Directly under Next, above the hints (maps/hint-ladder.js).
    if (next.nextSibling !== box) next.parentNode.insertBefore(box, next.nextSibling);
    return box;
  }
  function line(text, cls) { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; }
  // The lesson of a rule note, if the game teaches it (maps/lesson-card.js).
  function lessonOf(n) {
    return n.kind === "rule" ? read(function() { return window.GoodServiceLesson.lesson(n.lesson); }, null) : null;
  }
  function count(event, n) {
    read(function() { window.GoodServicePlaytestLog.countNote(event, n.kind === "rule" ? n.lesson : n.kind); }, null);
  }
  function button(text, label, fn) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "note-btn";
    btn.textContent = text;
    btn.setAttribute("aria-label", label);
    btn.addEventListener("click", fn);
    return btn;
  }
  function draw(n, shown, isNew) {
    const b = ensureBox(); if (!b) return;
    b.innerHTML = "";
    b.style.display = "";
    const w = words(n), l = lessonOf(n);
    if (l) b.appendChild(line((isNew ? "New lesson: " : "Lesson: ") + l.title, "note-lesson"));
    b.appendChild(line(w.head, "note-head"));
    b.appendChild(line(w.detail, "note-detail"));
    // A note about buses has no route to show.
    const what = n.kind === "longer" ? "the planner's route" : "the other route";
    if (n.other) b.appendChild(button(shown ? "Hide" : "Show", shown ? "Hide " + what : "Show " + what + " on the map", function() {
      if (!shown) count("show", n);
      showing = !shown; shownKey = null; refresh();
    }));
    if (l) b.appendChild(button("Lesson", "Open the lesson: " + l.title, function() {
      count("lesson", n);
      read(function() { window.GoodServiceLesson.card(l.id); }, null);
    }));
    if (n.other && shown) { b.appendChild(line("Dashed: " + what + ".", "note-detail note-key")); showGhost(n.other.tiles); } else hideGhost();
  }
  function clear() {
    hideGhost();
    if (box) { box.innerHTML = ""; box.style.display = "none"; }
    shownKey = null;
  }

  // fresh: the lessons first met on this map, which stay "New lesson" on it.
  let mapKey = null, shownKey = null, notedKey = null, showing = false, settling = null, settledSig = null, fresh = {};
  function refresh() {
    const key = read(function() { return String(currentMapId()) + "|" + currentLevelIndex; }, null);
    if (key !== mapKey) { mapKey = key; scored = {}; settling = null; settledSig = null; notedKey = null; showing = false; fresh = {}; clear(); }
    // The first-run tips have this map: it is in their stages and they are
    // neither switched off nor finished (playtest of 2026-12-16).
    const tips = read(function() {
      if (courseTips(currentLevelIndex).stage >= 2) return false;
      const t = window.GoodServiceTutorial;
      return !t || typeof t.running !== "function" || t.running();
    }, true);
    if (!key || tips || read(function() { return tierModeRequested(); }, false)) { if (shownKey) clear(); return; }
    const s = scoredNow(), passed = read(function() { return !!levelPassed; }, false), now = Date.now();
    // The clock starts again whenever the network on screen changes or has
    // no score.
    if (!s) settling = null;
    else if (!settling || settling.sig !== s) settling = { sig: s, at: now };
    if (s && now - settling.at >= SETTLE_MS) settledSig = s;
    const show = s && !passed && settledSig === s;
    // The longer way first: it is certain. Else what a broken rule names,
    // once the rule checks have answered.
    const n = show ? noteFor(live()) || read(function() { return ruleNote(live(), drawn()); }, null) : null;
    if (!n) { if (shownKey) clear(); notedKey = null; showing = false; return; }
    // Another network or another note: the dashed route goes.
    const noteKey = [s, n.kind, n.bit || "", n.route ? n.route.id : "", n.other ? n.other.sig : "",
      (n.routes || []).map(function(r) { return r.id; }).join("+"), (n.moves || []).map(function(m) { return m.route.id + ":" + m.to; }).join("+")].join("|");
    if (noteKey !== notedKey) {
      notedKey = noteKey; showing = false;
      // A note newly on screen: counted, and its lesson met.
      count("shown", n);
      if (lessonOf(n) && read(function() { return window.GoodServiceLesson.meet(n.lesson); }, false)) { fresh[n.lesson] = true; count("new", n); }
    }
    const stateKey = noteKey + "|" + showing;
    if (stateKey === shownKey) { keepGhost(); return; }
    shownKey = stateKey;
    draw(n, showing, !!(n.lesson && fresh[n.lesson]));
  }

  function addStyle() {
    if (document.getElementById("routeNoteStyle")) return;
    const st = document.createElement("style");
    st.id = "routeNoteStyle";
    st.textContent = [
      "#routeNote{margin:0 14px 12px;font:13px/1.4 var(--sans);color:var(--text)}",
      "#routeNote .note-lesson{font:600 12px/1.3 var(--sans);color:var(--accent);margin-bottom:2px}",
      "#routeNote .note-head{font-weight:600}",
      "#routeNote .note-detail{color:var(--muted);margin-top:2px}",
      "#routeNote .note-btn{font:600 12px var(--sans);color:var(--text);background:transparent;border:1px solid var(--border);",
      "padding:0 10px;min-height:32px;margin:6px 8px 0 0;cursor:pointer}",
      "#routeNote .note-key{display:inline-block}",
      "#routeNote .note-btn:hover,#routeNote .note-btn:focus-visible{border-color:var(--accent)}",
      "@media (max-width:760px),(max-height:520px){#routeNote .note-btn{min-height:40px}}",
      // Portrait phones lay the HUD out as a grid (layout-shell.css): a full
      // row under Next, where the debrief sits after a pass.
      "@media (orientation:portrait) and (max-width:600px){#layoutTopHud #routeNote{grid-column:1 / -1;grid-row:3;margin:0 12px 10px}}",
      "svg#mapDynamic .route-note-ghost{stroke:#f2efe7;opacity:.9}"
    ].join("\n");
    document.head.appendChild(st);
  }

  window.GoodServiceRouteNotes = { refresh: refresh, clear: clear, classify: classify, pool: pool, noteFor: noteFor, ruleNote: ruleNote, words: words };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    addStyle();
    setInterval(refresh, REFRESH_MS);
  });
})();
