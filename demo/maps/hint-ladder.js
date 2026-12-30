/* Help for a stuck player (owner, 2026-11-27: "do as you think and
   eventually I'll ask for a change after testing"; the research is in
   docs/research/HINTS_AND_HELP_RESEARCH.md, the decisions in DECISIONS.md).

   No pop-ups: a few lines under Next in the score panel, like the debrief.
   Not while the first-run tips run (maps/course.js, courseTips): on their
   maps only once they are switched off or finished.

   - A try is a new network the game has scored, below the pass line, and
     left on screen for SETTLE_MS. The preview's estimate counts as its
     score while the full search runs (final scores take minutes on the
     whole-city maps, so help would come late where players stall). A
     preview that passes is no try yet: the final score decides. When the
     final score arrives for a try counted on its preview, the try is
     counted again with it, or taken back if the network passes. Networks
     passed through on the way are not tries: networks passed through on the
     way (a bus added one at a time, a route being redrawn) are not tries.
     A network is known by its routes' shapes and buses: drawing the same one
     again, even after a reload, is no new try. A try that beats the best so
     far resets the count of flat tries. The score panel's cache is the
     source, so nothing is scored here.
   - After GATE_TRIES tries, or GATE_FLAT flat ones, and once the player has
     paused for PAUSE_MS: "Still stuck?" with two ways on (owner, 2026-12-26:
     "It should show after I pause, so it looks like I've run out"). A pause
     is real time with no edit, no route being drawn (a draft left open
     counts as drawing) or dragged, no bus
     change and no button pressed (a panel opened, Undo, Settings) outside
     this box; panning and zooming the map are no activity. Once shown on a
     map visit it stays while the gate holds, editing or not: hiding it
     again would flicker. Each visit, the same map reopened too, waits for
     its own pause. The ways on: one route of the planner's network the player does not have,
     dashed on the map, once per map (the same route stays shown, and none
     follows once the player has it); and "Open the next map", which unlocks the next map
     without a pass. At most one map can be skipped and still unpassed at a
     time (GoodServiceProgress.skip). When there is an easier map for
     this player (maps/course-pool.js: one between the hardest map they
     have passed and this one), the second way is "Try an easier map"
     instead. A spare map takes this one's place for the rest of the run
     and the page loads again on it; a map of the run that a quick pass
     moved the player past (maps/course-pace.js) is opened, and the course goes on
     from the easier map, up to this one again (owner, 2026-12-29, -30).
   - There is no rule hint before that (owner, 2026-12-08). Until then a
     "Hint" was offered after three flat tries: it named two traps seen from
     the routes (Out of step, Split stops) or recalled the level's lesson.
     Following those rules scored better no more often than any other route
     change (DECISIONS.md, "The mend test"). What a broken rule can say for
     certain is in the note above this box (maps/route-notes.js).
   - After a pass that leads further on than the next map (a quick pass,
     maps/course-pace.js): one line here saying which maps are passed over
     and that they stay open.
   The counts are kept per map (localStorage HINT_STORE), so a reload does
   not start them again. Display only: nothing here is scored or simulated. */
(function() {
  "use strict";
  const STORE = "goodService.hints.v1", REFRESH_MS = 400, SETTLE_MS = 1500;
  const GATE_TRIES = 10, GATE_FLAT = 5, GATE_MIN = 6;
  // 25 s: longer than a considered edit takes (the preview's score comes in
  // a second or two, a look at it and the next idea a few more), shorter
  // than a player waits before giving up on the map (DECISIONS.md
  // 2026-12-26). A check may set window.__HINT_PAUSE_MS__.
  const PAUSE_MS = 25000;
  function pauseMs() { const v = typeof window !== "undefined" ? window.__HINT_PAUSE_MS__ : undefined; return Number.isFinite(v) ? v : PAUSE_MS; }
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }
  function load() { try { return JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch (e) { return {}; } }
  function save(all) { try { localStorage.setItem(STORE, JSON.stringify(all)); } catch (e) {} }
  // Per map: tries, flat tries, the best score, the networks counted (by
  // shape and buses, the last SEEN_KEEP, so a reload does not count them
  // again), and the planner route shown, if any.
  const SEEN_KEEP = 200;
  function entry(id) {
    const e = load()[id], out = e && typeof e === "object" ? e : { tries: 0, flat: 0, best: null };
    if (!Array.isArray(out.seen)) out.seen = [];
    if (out.prov && !Array.isArray(out.prov.log)) out.prov = null;  // the one-snapshot form before #456's review
    return out;
  }
  function store(id, e) { const all = load(); all[id] = e; save(all); }

  // ---- The network as the game holds it --------------------------------
  function sig(r) { return read(function() { return canonicalClosedTilePathSignature(r.route.tileSeq); }, null); }
  function live() { return read(function() { return routes.filter(function(r) { return r.buses > 0; }); }, []); }
  // The score of the network on screen: its full score, or else the
  // preview's estimate of it while the full search runs (provisional).
  // The score panel's cache is emptied
  // when a deleted route's grey bus finishes (its "returning" result goes
  // stale) while the score stays shown, so the last full score seen for this
  // network is kept here too (every full score seen on this map).
  let scores = {};
  function networkId() { return live().map(function(r) { return sig(r) + "x" + r.buses; }).sort().join("|"); }
  function scoredNow() {
    return read(function() {
      const s = activeNetworkSignature(live());
      const r = renderScoreCacheResult;
      if (r && r.status === "ok" && Number.isFinite(r.avgTravelTime) && renderScoreCacheLevel === currentLevelIndex)
        scores[renderScoreCacheSignature] = r.avgTravelTime;
      // A try is known by its routes' shapes and buses, not by the game's
      // route ids: a loop deleted and drawn again is the same network
      // (review of #380).
      const id = networkId();
      if (Object.prototype.hasOwnProperty.call(scores, s)) return { sig: s, id: id, value: scores[s], provisional: false };
      const p = PLAYER_TIMETABLE_SEARCH_PROGRESS;
      if (!p || p.unfinished || p.signature !== s || !Number.isFinite(p.preview)) return null;
      // A preview that passes is left to the final score (no try, no hint).
      if (typeof goalTier === "function" && goalTier(currentMapId(), PAR, p.preview, p.preview <= PAR + 0.01)) return null;
      return { sig: s, id: id, value: p.preview, provisional: true };
    }, null);
  }

  // ---- Marks on the map -------------------------------------------------
  let mark = null;
  function clearMark() { if (mark) { mark.remove(); mark = null; } }
  function keepMark() {
    if (!mark || mark.isConnected) return;
    const dyn = document.getElementById("mapDynamic");
    if (dyn) dyn.appendChild(mark);
  }
  const NS = "http://www.w3.org/2000/svg";
  function layer(id) {
    clearMark();
    const dyn = document.getElementById("mapDynamic");
    if (!dyn) return null;
    mark = document.createElementNS(NS, "g");
    mark.id = id;
    mark.setAttribute("pointer-events", "none");
    dyn.appendChild(mark);
    return mark;
  }
  // The planner's routes, each with whether the player's network lacks it.
  function plannerRoutes() {
    const w = read(function() { return sessionLevelPicks[currentLevelIndex].parWitness.routes; }, []);
    const mine = new Set(read(function() { return routes.map(sig); }, []));
    return w.map(function(wr) {
      const tiles = wr.tilePath.map(function(q) { return [+q[0], +q[1]]; });
      const s = read(function() { return canonicalClosedTilePathSignature(tiles); }, null);
      return { sig: s, tiles: tiles, missing: !!s && !mine.has(s) };
    }).filter(function(x) { return x.sig; });
  }
  // The route shown on this map, if one was.
  function revealedRoute(e) {
    if (!e.revealed) return null;
    return plannerRoutes().find(function(x) { return x.sig === e.revealed; }) || null;
  }
  function currentMapIdSafe() { return read(function() { return String(currentMapId()); }, null); }
  // The colour the player's next route takes (the first route colour no
  // route uses; draftRouteColor), so the dashed route reads as a route still
  // to draw, with the corners rounded like every route's (owner bucket list,
  // 2026-12-14: the white dashed line was unclear).
  function hintColor() { return read(function() { return draftRouteColor(); }, "#f2efe7"); }
  function markRoute(tiles) {
    const g = layer("hintRouteMark");
    if (!g) return;
    const w = read(function() { return TILE * 0.16; }, 6), color = hintColor();
    const dash = (w * 2) + "," + (w * 1.6);
    for (let i = 0; i + 1 < tiles.length; i++) {
      const a = cellCenter(tiles[i][0], tiles[i][1]), b = cellCenter(tiles[i + 1][0], tiles[i + 1][1]);
      const ln = document.createElementNS(NS, "line");
      ln.setAttribute("x1", a.x); ln.setAttribute("y1", a.y);
      ln.setAttribute("x2", b.x); ln.setAttribute("y2", b.y);
      ln.setAttribute("class", "route-line");
      ln.setAttribute("stroke", color);
      ln.setAttribute("stroke-dasharray", dash);
      g.appendChild(ln);
    }
    if (typeof window.roundRenderedRouteTurns === "function") read(function() { window.roundRenderedRouteTurns(g); }, null);
    // Not a route line: drag and hit-testing look for .route-line.
    Array.from(g.children).forEach(function(el) {
      el.setAttribute("class", "hint-route");
      el.setAttribute("fill", "none");
      el.setAttribute("stroke-width", String(w));
      el.setAttribute("stroke-linecap", "round");
      el.setAttribute("stroke-linejoin", "round");
    });
  }

  // ---- The lines under Next --------------------------------------------
  let box = null;
  function ensureBox() {
    if (box && box.isConnected) return box;
    const next = document.getElementById("nextLevelBtn");
    if (!next || !next.parentNode) return null;
    box = document.createElement("div");
    box.id = "hintLadder";
    box.setAttribute("role", "status");
    next.parentNode.insertBefore(box, next.nextSibling);
    return box;
  }
  function el(tag, cls, text) { const d = document.createElement(tag); if (cls) d.className = cls; if (text) d.textContent = text; return d; }
  function button(text, fn, primary) {
    const b = el("button", "hint-btn" + (primary ? " primary" : ""), text);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  // ---- The player's pause -----------------------------------------------
  // What the player is doing, as the game holds it: every route's shape and
  // buses (none too), the route being drawn, a drag. A change is activity,
  // and so is a draft or a drag held open, however long (review of #592).
  function doing() {
    return read(function() {
      const net = routes.map(function(r) { return r.id + ":" + (r.route && r.route.tileSeq ? r.route.tileSeq.join(";") : "") + "x" + r.buses; }).join("|");
      const d = drawing && drawing.tileSeq ? drawing.tileSeq.join(";") : "";
      const drag = (typeof window.routeDragInProgress === "function" && window.routeDragInProgress()) || drawing ? "open" : "";
      return net + "/" + d + "/" + drag;
    }, "");
  }
  let lastDoing = null, activeAt = 0;
  function active() { activeAt = Date.now(); }
  function noteDoing() {
    const d = doing();
    if (d !== lastDoing || d.slice(-5) === "/open") { lastDoing = d; active(); }
  }
  // A button pressed outside this box (a panel opened, Undo, Settings), by
  // mouse, touch or keyboard; not the zoom buttons, which only move the view.
  function onClick(ev) {
    const t = ev && ev.target && ev.target.closest ? ev.target.closest("button,input,select,textarea,a,[role=button]") : null;
    if (!t || t.closest("#hintLadder") || t.closest(".realistic-zoom")) return;
    active();
  }

  // A map opened, the same one again too: the box waits for a new pause
  // (review of #592). The counts and the scores seen are kept as before.
  function newVisit() { offered = false; shownKey = null; lastDoing = doing(); active(); logged = false; }
  // For playtests (maps/playtest-log.js): the box shown, once a visit, and
  // its buttons.
  let logged = false;
  function log(kind, about) { read(function() { window.GoodServicePlaytestLog.recordEvent(kind, about); }, null); }

  // Session state for the map on screen.
  let mapKey = null, shownKey = null, settling = null, offered = false;
  function resetForMap(key) {
    mapKey = key; shownKey = null; settling = null; scores = {}; offered = false;
    newVisit();
    clearMark();
    if (box) { box.innerHTML = ""; box.style.display = "none"; }
  }
  function canSkip() { return !!(window.GoodServiceProgress && GoodServiceProgress.canSkip && read(function() { return GoodServiceProgress.canSkip(currentLevelIndex, LEVEL_POOLS.length); }, false)); }
  function skip() {
    if (!canSkip()) return;
    const id = read(function() { return currentMapId(); }, null);
    log("skip");
    GoodServiceProgress.skip(currentLevelIndex, id, LEVEL_POOLS.length);
    loadLevel(currentLevelIndex + 1).catch(function(err) { console.error(err); });
  }

  // An easier map instead (maps/course-pool.js; owner, 2026-12-29, -30): a
  // map between the hardest map passed and this one. Only from the furthest
  // map open, as the skip, or from the map the course asks for behind it
  // (the easier map gone back to, or one after it); in the skip's place:
  // "Open the next map" is offered when there is no such map: so too for a
  // player back on the stuck map with the maps between passed.
  function lineup() { return COURSE_ENTRIES.map(function(e) { return String(e.mapId); }); }
  function easierMap() {
    return read(function() {
      const P = window.GoodServiceProgress;
      if (!P || typeof GoodServiceCoursePool === "undefined") return null;
      const id = String(currentMapId()), all = lineup();
      if (currentLevelIndex !== P.unlocked() && !(typeof P.easier === "function" && P.easier() === id)) return null;
      const passed = {};
      all.forEach(function(m) { const b = P.best(m); if (b && (b.tier || b.matched)) passed[m] = true; });
      return GoodServiceCoursePool.easier(id, all, passed, all.slice(0, currentLevelIndex));
    }, null);
  }
  function tryEasier(map) {
    const id = currentMapIdSafe();
    if (id == null) return;
    const at = read(function() { return lineup().indexOf(String(map)); }, -1);
    if (at >= 0) {
      // A map of this run, open already: the player goes back to it, and
      // the course goes on from there, up to this map again.
      if (!read(function() { return GoodServiceProgress.takeEasier(at, map); }, false)) return;
      log("easier", map);
      loadLevel(at).catch(function(err) { console.error(err); });
      return;
    }
    // A spare map takes this one's place. The place is saved first, as this
    // lineup has it (GoodServiceProgress.keep). Where this one was itself
    // the easier map gone back to, the spare map is that now.
    const mine = read(function() { return GoodServiceProgress.easier() === id; }, false);
    if (!read(function() { return GoodServiceProgress.keep() && GoodServiceCoursePool.giveEasier(id, map); }, false)) return;
    if (mine) read(function() { return GoodServiceProgress.takeEasier(currentLevelIndex, map); }, false);
    // Back on this map in a later run, the player has their tries again
    // before the next "Still stuck?".
    const e = entry(id); e.tries = 0; e.flat = 0; e.prov = null; store(id, e);
    log("easier", map);
    // The run's maps have changed: only they are loaded (maps/index.js).
    location.reload();
  }
  // For the course's pace (maps/course-pace.js): the complete networks the
  // player has tried on the map on screen, the one on screen counted, and
  // whether a planner's route was shown there. null while the first-run
  // tips have the map: no tries are counted then.
  function tipsHaveMap() {
    return read(function() {
      if (courseTips(currentLevelIndex).stage >= 2) return false;
      const t = window.GoodServiceTutorial;
      return !t || typeof t.running !== "function" || t.running();
    }, true);
  }
  function tried() {
    const id = currentMapIdSafe();
    if (!id || tipsHaveMap() || read(function() { return tierModeRequested(); }, false)) return null;
    const e = entry(id), now = networkId();
    return { networks: (e.tries || 0) - (e.seen.indexOf(now) >= 0 ? 1 : 0) + 1, helped: !!e.revealed };
  }

  // After a pass that leads further on than the next map (a quick pass,
  // maps/course-pace.js, or an easier map passed): which maps Next passes
  // over. They stay open.
  function place(i) { const e = COURSE_ENTRIES[i]; return (e.level + 1) + (e.maps > 1 ? "." + (e.map + 1) : ""); }
  function skipNote() {
    return read(function() {
      const to = GoodServiceProgress.nextFrom(currentLevelIndex, currentMapId(), LEVEL_POOLS.length);
      if (!(to > currentLevelIndex + 1) || to >= LEVEL_POOLS.length) return null;
      const a = currentLevelIndex + 1, b = to - 1;
      return ["Skipping ahead.", (a === b ? "Map " + place(a) + " stays" : "Maps " + place(a) + " to " + place(b) + " stay") + " open in Levels."];
    }, null);
  }

  function isGate(e) { return e.tries >= GATE_TRIES || (e.tries >= GATE_MIN && e.flat >= GATE_FLAT); }
  function draw(e) {
    const b = ensureBox(); if (!b) return;
    b.innerHTML = "";
    b.style.display = "";
    const gate = isGate(e), shown = revealedRoute(e);
    if (shown && shown.missing) markRoute(shown.tiles);
    if (gate) {
      if (!logged) { logged = true; log("stuck"); }
      // One planner route, once per map: the same one stays shown, and none
      // follows when the player has it (review of #380: no walk through the
      // planner's network).
      const t = shown ? null : plannerRoutes().find(function(x) { return x.missing; });
      const easy = easierMap(), skipOk = !easy && canSkip(), ways = (t ? 1 : 0) + (easy || skipOk ? 1 : 0);
      const head = ways === 2 ? "Still stuck? Two ways on." : ways === 1 ? "Still stuck? One way on." : "Still stuck?";
      b.appendChild(el("div", "hint-head", head));
      if (shown) b.appendChild(el("div", "hint-detail", shown.missing ? "Dashed: one route of the planner's network." : "You have that route now."));
      // The player's routes are all the planner's: what is left is buses
      // (review of #380: a gate with nothing to do).
      if (!t && !plannerRoutes().some(function(x) { return x.missing; }))
        b.appendChild(el("div", "hint-detail", "Your routes are the planner's: try other bus counts."));
      if (t) b.appendChild(button("Show one route", function() {
        const now = entry(currentMapIdSafe()); now.revealed = t.sig; store(currentMapIdSafe(), now); shownKey = null; log("route"); refresh();
      }, true));
      if (easy) b.appendChild(button("Try an easier map", function() { tryEasier(easy); }));
      else if (skipOk) b.appendChild(button("Open the next map", skip));
    }
  }

  // Counts the network on screen as a try. While a try counted on its
  // preview waits for its final score, e.prov keeps the counters from
  // before it (base) and every try counted since (log), so a final score
  // that arrives after further tries can still correct it (review of #456).
  const PROV_KEEP = 50;
  function tally(e, v) {
    e.tries = (e.tries || 0) + 1;
    if (e.best == null || v < e.best - 1e-9) { e.best = v; e.flat = 0; } else e.flat = (e.flat || 0) + 1;
  }
  function countTry(e, s) {
    if (s.provisional && !e.prov) e.prov = { base: { tries: e.tries || 0, best: e.best, flat: e.flat || 0 }, log: [] };
    if (e.prov) {
      e.prov.log.push({ id: s.id, value: s.value, provisional: !!s.provisional });
      // A very long wait: the oldest try keeps its count as it stands.
      while (e.prov.log.length > PROV_KEEP) {
        const t = e.prov.log.shift(), b = e.prov.base, tmp = { tries: b.tries, best: b.best, flat: b.flat };
        tally(tmp, t.value); e.prov.base = tmp;
      }
    }
    e.seen.push(s.id);
    if (e.seen.length > SEEN_KEEP) e.seen = e.seen.slice(-SEEN_KEEP);
    tally(e, s.value);
  }
  // The final score of a try counted on its preview: count it with the final
  // score instead, or take it back if the network passes, and count the tries
  // since then again.
  function settle(e, s, passed) {
    const log = e.prov.log, i = log.findIndex(function(t) { return t.provisional && t.id === s.id; });
    if (i < 0) return false;
    if (passed) { log.splice(i, 1); e.seen = e.seen.filter(function(x) { return x !== s.id; }); }
    else { log[i].value = s.value; log[i].provisional = false; }
    e.tries = e.prov.base.tries; e.best = e.prov.base.best; e.flat = e.prov.base.flat;
    log.forEach(function(t) { tally(e, t.value); });
    if (!log.some(function(t) { return t.provisional; })) e.prov = null;
    return true;
  }
  function refresh() {
    const id = read(function() { return String(currentMapId()); }, null);
    const key = id + "|" + read(function() { return currentLevelIndex; }, -1);
    if (key !== mapKey) resetForMap(key);
    noteDoing();
    // The first-run tips have this map: it is in their stages and they are
    // neither switched off nor finished (playtest of 2026-12-16).
    const tips = tipsHaveMap();
    const passed = read(function() { return !!levelPassed; }, false);
    if (!id || tips || read(function() { return tierModeRequested(); }, false)) {
      // The tips were switched on again over the box: the map is theirs.
      if (shownKey) { shownKey = null; clearMark(); if (box) { box.innerHTML = ""; box.style.display = "none"; } }
      return;
    }
    // A try: a newly scored network below the pass line.
    const s = scoredNow();
    const e = entry(id);
    // A score counts once it has stayed on screen for SETTLE_MS.
    const now = Date.now();
    const counted = s && e.seen.indexOf(s.id) >= 0;
    // Time away does not count: the clock starts again whenever the network
    // on screen has no score or was counted already (review of #380).
    if (!s || counted) settling = null;
    else if (!settling || settling.id !== s.id) settling = { id: s.id, at: now };
    const settled = s && settling && settling.id === s.id && now - settling.at >= SETTLE_MS;
    if (s && settled && !passed && !counted) { countTry(e, s); store(id, e); }
    // The final score of a try counted on its preview.
    if (s && !s.provisional && e.prov && settle(e, s, passed)) store(id, e);
    const gate = isGate(e);
    // First shown once the player has paused; then kept while the gate holds.
    const paused = now - activeAt >= pauseMs();
    const show = !passed && gate && (offered || (s && paused));
    offered = !!show;
    const note = passed ? skipNote() : null;
    const stateKey = show ? [s ? s.id : "", e.tries, e.flat, e.revealed || "", easierMap() || canSkip(), hintColor()].join("|") : note ? "skip|" + note.join("|") : "";
    if (stateKey === shownKey) { keepMark(); return; }
    shownKey = stateKey;
    clearMark();
    if (note) {
      const b = ensureBox(); if (!b) return;
      b.innerHTML = ""; b.style.display = "";
      b.appendChild(el("div", "hint-head", note[0]));
      b.appendChild(el("div", "hint-detail", note[1]));
      return;
    }
    if (!show) { if (box) { box.innerHTML = ""; box.style.display = "none"; } return; }
    draw(e);
  }

  function addStyle() {
    if (document.getElementById("hintLadderStyle")) return;
    const st = document.createElement("style");
    st.id = "hintLadderStyle";
    st.textContent = [
      "#hintLadder{margin:0 14px 12px;font:13px/1.4 var(--sans);color:var(--text)}",
      "#hintLadder .hint-head{font-weight:600}",
      "#hintLadder .hint-detail{color:var(--muted);margin-top:2px}",
      "#hintLadder .hint-btn{font:600 12px var(--sans);color:var(--text);background:transparent;border:1px solid var(--border);",
      "padding:0 10px;min-height:32px;margin:6px 6px 0 0;cursor:pointer}",
      "#hintLadder .hint-btn.primary{border-color:var(--accent)}",
      "#hintLadder .hint-btn:hover,#hintLadder .hint-btn:focus-visible{border-color:var(--accent)}",
      "@media (max-width:760px),(max-height:520px){#hintLadder .hint-btn{min-height:40px}}",
      "@media (orientation:portrait) and (max-width:600px){#layoutTopHud #hintLadder{grid-column:1 / -1;grid-row:4;margin:0 12px 10px}}",
      "svg#mapDynamic .hint-route{opacity:.95}"
    ].join("\n");
    document.head.appendChild(st);
  }

  window.GoodServiceHints = { refresh: refresh, tried: tried, STORE: STORE, GATE_TRIES: GATE_TRIES, GATE_FLAT: GATE_FLAT, PAUSE_MS: PAUSE_MS };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    addStyle();
    if (typeof document.addEventListener === "function") document.addEventListener("click", onClick, true);
    if (typeof loadLevel === "function") {
      const originalLoadLevel = loadLevel;
      loadLevel = function() { newVisit(); return originalLoadLevel.apply(this, arguments); };
    }
    setInterval(refresh, REFRESH_MS);
  });
})();
