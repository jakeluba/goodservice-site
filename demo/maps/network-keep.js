/* The network on the map is kept across a reload (DECISIONS.md 2026-12-28,
   "The network survives a reload"). A night of free play in the Windows app
   ended in WebView2's page process crashing; the reload brought the same
   map back, empty, and the player's network was gone.

   - One localStorage entry for the course: the course map last open and its
     routes, each as its tiles, colour and buses, written within a second of
     any change and when the page is hidden or closed.
   - Free play keeps an entry for every free map, its network as it was left
     (owner, 2026-12-28: "the free play mode must have a reliable saving
     function"). Each free map is a page of its own (maps/menu.js, ?free=),
     so opening one is a page start, and it opens with its network.
   - When the page starts on the map its entry names (same ID, same mode), the
     routes are put back once, as Restore puts back a tried network
     (maps/network-replace.js): every route rebuilt by buildRoute, which
     re-checks it. They are put back as soon as the map is drawn, before the
     player can touch it: on a course map the player may draw during the
     planner's check, and a route drawn first would have kept the save from
     being put back, then been saved over it (review of #623). Their buses
     follow when the check ends, as giving out buses must wait for it, and
     the network is scored as after any edit. Not an undo step.
   - A route that can no longer be built (the map changed) puts nothing back.
   - On a course map, only the map the page starts on: opening another course
     map later starts it empty, as before. Reset progress forgets the course's
     save before its reload; the free maps keep theirs (owner, 2026-12-28). The web demo and the tools' tier mode keep entries of their own.
   Display and editing state only: nothing here feeds scoring. */
(function () {
  "use strict";

  const TIER_MODE = typeof tierModeRequested === "function" && (function () { try { return tierModeRequested(); } catch (err) { return false; } })();
  const DEMO = typeof DEMO_BUILD !== "undefined" && !!DEMO_BUILD;
  const KEY = TIER_MODE ? "goodService.network.tiers.v1" : DEMO ? "goodService.demo.network.v1" : "goodService.network.v1";
  // A free map's entry: KEY + ".free." + its ID.
  const FREE_PREFIX = KEY + ".free.";
  const VERSION = 1;
  const SAVE_MS = 1000;

  function level() { try { return sessionLevelPicks[currentLevelIndex]; } catch (err) { return null; } }
  function mapKey(lv) { return lv && lv.mapId != null ? (lv.mode === "free" ? "free:" : "course:") + lv.mapId : null; }
  function network() {
    return routes.map(function (r) {
      // ui, route: its ids, so that the simulation saved with it finds its
      // routes when they are put back (maps/sim-save.js).
      return { tiles: r.route.tileSeq.map(function (t) { return [t[0], t[1]]; }), color: r.color, buses: r.buses, ui: r.id, route: r.route.id };
    });
  }
  function keyFor(lv) { return lv && lv.mode === "free" && lv.mapId != null ? FREE_PREFIX + lv.mapId : KEY; }
  function read(lv) {
    if (lv === undefined) lv = level();
    try {
      const own = window.localStorage.getItem(keyFor(lv));
      if (own !== null) return JSON.parse(own);   // an empty network saved is kept so
      // Before each free map had its own entry, the one entry held the map
      // last open, free ones too: a free map with none of its own takes that,
      // if it names this map (review of #624).
      if (keyFor(lv) === KEY) return null;
      const old = JSON.parse(window.localStorage.getItem(KEY) || "null");
      return old && old.map === mapKey(lv) ? old : null;
    } catch (err) { return null; }
  }

  let ready = false, lastWritten = null, stopped = false, migrated = false;
  function save() {
    if (!ready || stopped) return;  // never write the empty map over the save before it is put back
    const lv = level(), map = mapKey(lv);
    if (!map) return;
    if (keyFor(lv) === KEY && !migrated && !(migrated = migrate())) return;   // an old free map's only copy
    let text;
    try { text = JSON.stringify({ version: VERSION, map: map, routes: network() }); } catch (err) { return; }
    if (text === lastWritten) return;
    try { window.localStorage.setItem(keyFor(lv), text); lastWritten = text; } catch (err) {}
  }

  // The saved network, as routes without buses: { level, placed: [{route,
  // want}] }, the route entries themselves, or null.
  // An empty network saved for this map, on a map still empty: kept as it
  // was, so the simulation saved with it is put back too (review of #624).
  let keptEmpty = false;
  function place() {
    const lv = level();
    const saved = read(lv);
    const map = mapKey(lv);
    if (!saved || saved.version !== VERSION || !map || saved.map !== map) return null;
    if (Array.isArray(saved.routes) && !saved.routes.length && !routes.length) { keptEmpty = true; return null; }
    if (!Array.isArray(saved.routes) || !saved.routes.length || routes.length) return null;
    const specs = saved.routes.filter(function (r) { return r && Array.isArray(r.tiles) && r.tiles.length > 1; })
      .map(function (r) { return { tiles: r.tiles, color: r.color, buses: 0, want: Math.max(0, Math.floor(Number(r.buses) || 0)), ui: r.ui, route: r.route }; });
    if (!specs.length || !window.GoodServiceReplaceNetwork) return null;
    // The saved ids, when every route has them, none twice (a save from before
    // they were kept has none: the routes are numbered afresh).
    const ok = function (key) { const seen = new Set(); return specs.every(function (s) { const v = s[key]; if (!Number.isInteger(v) || v < 0 || seen.has(v)) return false; seen.add(v); return true; }); };
    const ids = ok("ui") && ok("route") ? specs.map(function (s) { return { ui: s.ui, route: s.route }; }) : null;
    const before = nextRouteUiId;
    const run = function () { return window.GoodServiceReplaceNetwork.replace(specs, "restore", "reload", { atOnce: true, ids: ids }); };
    if (!(window.GoodServiceUndo ? window.GoodServiceUndo.quiet(run) : run())) return null;
    return { level: lv, placed: specs.map(function (s, k) {
      const id = ids ? ids[k].ui : before + k;
      return { route: routes.find(function (x) { return x.id === id; }), want: s.want };
    }).filter(function (p) { return p.route; }) };
  }
  // Their buses, once the planner's check is over: only on the same map (the
  // Levels menu can open another during the check, and route numbers start
  // again there: review of #623), to the routes still on it, as many as were
  // saved and the fleet has free. An undo step taken during the check gets
  // the same counts.
  function giveBuses(kept) {
    if (level() !== kept.level) return;
    const counts = {};
    const give = function () {
      kept.placed.forEach(function (p) {
        const r = p.route;
        // Deleted during the check: its saved buses, so undoing the delete
        // brings them back with it (third review of #623).
        if (routes.indexOf(r) < 0) { counts[r.id] = p.want; return; }
        while (r.buses < p.want && freeFleetCount() > 0) {
          const was = r.buses;
          changeBuses(r.id, +1);
          if (r.buses === was) break;
        }
        counts[r.id] = r.buses;
      });
    };
    if (window.GoodServiceUndo) window.GoodServiceUndo.quiet(give); else give();
    if (window.GoodServiceUndo && window.GoodServiceUndo.amendBuses) window.GoodServiceUndo.amendBuses(kept.level, counts);
  }

  // An old single entry holding a free map moves to that map's own entry
  // (unless it has one, even empty) before anything here can write the course
  // over it: an update opened on the course first keeps it (second review of #624).
  // True once the old entry is no free map's only copy. A copy refused (storage
  // full) leaves it in place: the course is not written over it until a later
  // try succeeds (third review of #624).
  // An entry that cannot be read is nobody's copy: the course may replace it.
  function migrate() {
    let old = null;
    try { old = JSON.parse(window.localStorage.getItem(KEY) || "null"); } catch (err) { return true; }
    const m = old && typeof old.map === "string" && /^free:(.+)$/.exec(old.map);
    if (!m) return true;
    try {
      if (window.localStorage.getItem(FREE_PREFIX + m[1]) === null) window.localStorage.setItem(FREE_PREFIX + m[1], JSON.stringify(old));
      return true;
    } catch (err) { return false; }
  }

  function start() {
    migrated = migrate();
    let placed = null;
    try { placed = place(); } catch (err) { console.error(err); }
    window.__networkKeepPlaced = placed ? { routes: placed.placed.length, duringCheck: !!parCheckInProgress } : null;
    // Opened with its saved network (or its saved empty one): the simulation
    // saved with it may follow, behind the resume screen (maps/sim-save.js).
    window.__networkKeepPending = !!placed || keptEmpty;
    const kept0 = level();
    const loaded = window.__initialLoadPromise;
    const begin = function () {
      if (placed) { try { giveBuses(placed); } catch (err) { console.error(err); } }
      // Put back, or kept empty (and still empty): the simulation saved with
      // it may follow (maps/sim-save.js checks the network itself).
      window.__networkKeepRestored = !!placed || (keptEmpty && level() === kept0 && !routes.length);
      ready = true;
      save();
      setInterval(save, SAVE_MS);
    };
    if (loaded && typeof loaded.then === "function") loaded.then(begin, begin); else begin();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") save(); });
  }

  // Reset progress: a new run starts empty, though its first map is the
  // same. The save goes, and this page writes no more before the reset's
  // reload, not even when it is hidden (fourth review of #623).
  // keepSaving: the reset loads no new page (its first map opens in this
  // one), so the map then open is saved as before.
  function forget(keepSaving) {
    if (!keepSaving) stopped = true;
    lastWritten = null;
    // The course's entry only: free play is not the course, and a reset
    // keeps the free maps' networks (owner, 2026-12-28).
    // Not while it is an old free map's only copy (its copy refused): that is
    // no course save, and is kept for a later try (fourth review of #624).
    try { if (migrated || (migrated = migrate())) window.localStorage.removeItem(KEY); } catch (err) {}
    // The course's saved simulation goes with it (maps/sim-save.js).
    if (window.GoodServiceSimSave) window.GoodServiceSimSave.forget(!!keepSaving);
  }

  window.GoodServiceNetworkKeep = { save: save, read: read, forget: forget, key: KEY, keyFor: keyFor };
  start();
})();
