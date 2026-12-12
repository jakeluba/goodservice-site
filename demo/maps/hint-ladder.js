/* Help for a stuck player (owner, 2026-11-27: "do as you think and
   eventually I'll ask for a change after testing"; the research is in
   docs/research/HINTS_AND_HELP_RESEARCH.md, the decisions in DECISIONS.md).

   No pop-ups: a few lines under Next in the score panel, like the debrief.
   Not while the first-run tips run (maps/course.js, courseTips).

   - A try is a new network the game has scored in full, below the pass
     line, and left on screen for SETTLE_MS: networks passed through on the
     way (a bus added one at a time, a route being redrawn) are not tries.
     A network is known by its routes' shapes and buses: drawing the same one
     again, even after a reload, is no new try. A try that beats the best so
     far resets the count of flat tries. The score panel's cache is the
     source, so nothing is scored here.
   - After GATE_TRIES tries, or GATE_FLAT flat ones: "Still stuck?" with two
     ways on: one route of the planner's network the player does not have,
     dashed on the map, once per map (the same route stays shown, and none
     follows once the player has it); and "Open the next map", which unlocks the next map
     without a pass. At most one map can be skipped and still unpassed at a
     time (GoodServiceProgress.skip).
   - There is no rule hint before that (owner, 2026-12-08). Until then a
     "Hint" was offered after three flat tries: it named two traps seen from
     the routes (Out of step, Split stops) or recalled the level's lesson.
     Following those rules scored better no more often than any other route
     change (DECISIONS.md, "The mend test"). What a broken rule can say for
     certain is in the note above this box (maps/route-notes.js).
   The counts are kept per map (localStorage HINT_STORE), so a reload does
   not start them again. Display only: nothing here is scored or simulated. */
(function() {
  "use strict";
  const STORE = "goodService.hints.v1", REFRESH_MS = 400, SETTLE_MS = 1500;
  const GATE_TRIES = 10, GATE_FLAT = 5, GATE_MIN = 6;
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
    return out;
  }
  function store(id, e) { const all = load(); all[id] = e; save(all); }

  // ---- The network as the game holds it --------------------------------
  function sig(r) { return read(function() { return canonicalClosedTilePathSignature(r.route.tileSeq); }, null); }
  function live() { return read(function() { return routes.filter(function(r) { return r.buses > 0; }); }, []); }
  // The score of the network on screen. The score panel's cache is emptied
  // when a deleted route's grey bus finishes (its "returning" result goes
  // stale) while the score stays shown, so the last full score seen for this
  // network is kept here too (every full score seen on this map).
  let scores = {};
  function scoredNow() {
    return read(function() {
      const s = activeNetworkSignature(live());
      const r = renderScoreCacheResult;
      if (r && r.status === "ok" && Number.isFinite(r.avgTravelTime) && renderScoreCacheLevel === currentLevelIndex)
        scores[renderScoreCacheSignature] = r.avgTravelTime;
      if (!Object.prototype.hasOwnProperty.call(scores, s)) return null;
      // A try is known by its routes' shapes and buses, not by the game's
      // route ids: a loop deleted and drawn again is the same network
      // (review of #380).
      const id = live().map(function(r) { return sig(r) + "x" + r.buses; }).sort().join("|");
      return { sig: s, id: id, value: scores[s] };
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
  function points(tiles) { return tiles.map(function(t) { const p = cellCenter(t[0], t[1]); return p.x + "," + p.y; }).join(" "); }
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
  function markRoute(tiles) {
    const g = layer("hintRouteMark");
    if (!g) return;
    const w = read(function() { return TILE * 0.16; }, 6), pl = document.createElementNS(NS, "polyline");
    pl.setAttribute("points", points(tiles));
    pl.setAttribute("class", "hint-route");
    pl.setAttribute("fill", "none");
    pl.setAttribute("stroke-width", String(w));
    pl.setAttribute("stroke-dasharray", (w * 2) + "," + (w * 1.6));
    g.appendChild(pl);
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

  // Session state for the map on screen.
  let mapKey = null, shownKey = null, settling = null;
  function resetForMap(key) {
    mapKey = key; shownKey = null; settling = null; scores = {};
    clearMark();
    if (box) { box.innerHTML = ""; box.style.display = "none"; }
  }
  function canSkip() { return !!(window.GoodServiceProgress && GoodServiceProgress.canSkip && read(function() { return GoodServiceProgress.canSkip(currentLevelIndex, LEVEL_POOLS.length); }, false)); }
  function skip() {
    if (!canSkip()) return;
    const id = read(function() { return currentMapId(); }, null);
    GoodServiceProgress.skip(currentLevelIndex, id, LEVEL_POOLS.length);
    loadLevel(currentLevelIndex + 1).catch(function(err) { console.error(err); });
  }

  function isGate(e) { return e.tries >= GATE_TRIES || (e.tries >= GATE_MIN && e.flat >= GATE_FLAT); }
  function draw(e) {
    const b = ensureBox(); if (!b) return;
    b.innerHTML = "";
    b.style.display = "";
    const gate = isGate(e), shown = revealedRoute(e);
    if (shown && shown.missing) markRoute(shown.tiles);
    if (gate) {
      // One planner route, once per map: the same one stays shown, and none
      // follows when the player has it (review of #380: no walk through the
      // planner's network).
      const t = shown ? null : plannerRoutes().find(function(x) { return x.missing; });
      const skipOk = canSkip(), ways = (t ? 1 : 0) + (skipOk ? 1 : 0);
      const head = ways === 2 ? "Still stuck? Two ways on." : ways === 1 ? "Still stuck? One way on." : "Still stuck?";
      b.appendChild(el("div", "hint-head", head));
      if (shown) b.appendChild(el("div", "hint-detail", shown.missing ? "Dashed: one route of the planner's network." : "You have that route now."));
      // The player's routes are all the planner's: what is left is buses
      // (review of #380: a gate with nothing to do).
      if (!t && !plannerRoutes().some(function(x) { return x.missing; }))
        b.appendChild(el("div", "hint-detail", "Your routes are the planner's: try other bus counts."));
      if (t) b.appendChild(button("Show one route", function() {
        const now = entry(currentMapIdSafe()); now.revealed = t.sig; store(currentMapIdSafe(), now); shownKey = null; refresh();
      }, true));
      if (skipOk) b.appendChild(button("Open the next map", skip));
    }
  }

  function refresh() {
    const id = read(function() { return String(currentMapId()); }, null);
    const key = id + "|" + read(function() { return currentLevelIndex; }, -1);
    if (key !== mapKey) resetForMap(key);
    const tips = read(function() { return courseTips(currentLevelIndex).stage < 2; }, true);
    const passed = read(function() { return !!levelPassed; }, false);
    if (!id || tips || read(function() { return tierModeRequested(); }, false)) return;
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
    if (s && settled && !passed && !counted) {
      e.seen.push(s.id);
      if (e.seen.length > SEEN_KEEP) e.seen = e.seen.slice(-SEEN_KEEP);
      e.tries = (e.tries || 0) + 1;
      if (e.best == null || s.value < e.best - 1e-9) { e.best = s.value; e.flat = 0; } else e.flat = (e.flat || 0) + 1;
      store(id, e);
    }
    const gate = isGate(e);
    const show = !passed && s && gate;
    const stateKey = show ? [s.id, e.tries, e.flat, e.revealed || "", canSkip()].join("|") : "";
    if (stateKey === shownKey) { keepMark(); return; }
    shownKey = stateKey;
    clearMark();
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
      "svg#mapDynamic .hint-route{stroke:#f2efe7;opacity:.9}"
    ].join("\n");
    document.head.appendChild(st);
  }

  window.GoodServiceHints = { refresh: refresh, STORE: STORE, GATE_TRIES: GATE_TRIES, GATE_FLAT: GATE_FLAT };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    addStyle();
    setInterval(refresh, REFRESH_MS);
  });
})();
