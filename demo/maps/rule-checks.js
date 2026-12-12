/* Rule checks in the game (owner, 2026-12-07: lessons that follow the
   player; docs/LESSON_REDESIGN_PROPOSAL.md, step a; DECISIONS.md, "The mend
   test").

   Says which player rules the network on screen breaks and, for the rules
   that name a better network, what that network is. The verdicts are the
   research tools': maps/rule-checks-lib.js is their code, bundled unchanged
   (tools/build-rule-checks.cjs). This file gives it the map as those tools
   read it (the pool: skill-investigation/diagnostics/score_player_conditions.js
   exports the same fields) and turns its answer into routes of the game.

   - The pool is the map's certified routes, then the player's own routes
     that are in no certified pool (as played_networks.js adds them), so a
     network with a drawn route is judged too, and a drawn route with no bus
     can be the better route a rule names.
   - Only the five rules whose mend scored better in the mend test give
     advice: Spare time, Balance the load, Pool buses onto one route, Swap for
     a better route, Swap, then retune. advise() returns the first of them the
     network breaks, in that order, with the first mend its check names.
     The other five rules are reported in `fails` and give no advice.
   - A rule the planner's own network breaks is off on that map.
   - The checks run in a worker made from the library's own text, so a big
     pool does not hold up the page; where no worker can be made (the
     headless tests), they run in place.
   Nothing here is scored, simulated or drawn. */
(function() {
  "use strict";
  // The order advice is taken in: the taught rules first.
  const ADVICE = [26, 23, 22, 24, 25];
  const SKILL = { 2: "avoid_third_overlap", 5: "shared_trunk_frequency", 6: "shared_link_stops", 14: "meeting_branch_demand",
    22: "pool_fleet_scaled", 23: "load_balance", 24: "static_pareto_changes", 25: "static_pareto_semitail",
    26: "spare_time_refined", 28: "transfer_pairs_sync" };
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }

  // ---- The checks, in a worker or in place --------------------------------
  // serve(lib, post) answers {pool: key, json} (a new pool) and
  // {check: id, pool: key, net} with post({check: id, fails, mends} or
  // {check: id, error}). It keeps the checks of the last two pools.
  function serve(lib, post) {
    const made = {}, order = [];
    return function(msg) {
      if (msg.json !== undefined) {
        try { made[msg.pool] = lib.makeEvidence(JSON.parse(msg.json)); } catch (e) { made[msg.pool] = { error: String(e && e.message || e) }; }
        order.push(msg.pool);
        while (order.length > 2) delete made[order.shift()];
        return;
      }
      const E = made[msg.pool];
      if (!E || E.error) { post({ check: msg.check, error: E ? E.error : "no pool" }); return; }
      try {
        const fails = E.fails(msg.net), mends = {};
        fails.forEach(function(b) { if (msg.advice.indexOf(b) >= 0) mends[b] = E.mends(msg.net, b).slice(0, 1); });
        post({ check: msg.check, fails: fails, mends: mends });
      } catch (e) { post({ check: msg.check, error: String(e && e.message || e) }); }
    };
  }
  let channel = null;   // {send(msg)}; answers go to onAnswer
  function open() {
    if (channel) return channel;
    const lib = window.GoodServiceRuleLib;
    if (typeof lib !== "function") return null;
    let worker = null;
    try {
      if (typeof Worker === "function" && typeof Blob === "function" && typeof URL !== "undefined" && URL.createObjectURL) {
        const src = "var window=self;var handle=(" + serve.toString() + ")((" + lib.toString() + ")(),function(m){self.postMessage(m);});" +
          "self.onmessage=function(e){handle(e.data);};";
        worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
      }
    } catch (e) { worker = null; }
    if (worker) {
      const sent = [];
      worker.onmessage = function(e) { onAnswer(e.data); };
      // A worker that cannot start (a page that forbids it): the checks run in place from then on.
      worker.onerror = function() { channel = inPlace(lib); sent.forEach(function(m) { channel.send(m); }); };
      channel = { send: function(m) { sent.push(m); if (sent.length > 400) sent.splice(0, 200); worker.postMessage(m); }, worker: true };
    } else channel = inPlace(lib);
    return channel;
  }
  function inPlace(lib) {
    const handle = serve(lib(), onAnswer);
    return { send: handle, worker: false };
  }

  // ---- The pool of the map on screen ----------------------------------
  // One entry per route signature, built once per map: what the checks read
  // of a research pool's route (its stops with their times, its round and
  // the most departures an hour for each number of buses). The route is
  // rooted as buildRoute roots it, without the drawing geometry buildRoute
  // also makes, which the checks do not use and which takes far longer
  // (regression_rule_checks.js compares the two on every pool route).
  let builtFor = null, built = {};
  function entry(sig, lv) {
    if (builtFor !== lv) { builtFor = lv; built = {}; }
    if (built[sig] !== undefined) return built[sig];
    let tiles = sig.split(";").map(function(p) { return p.split(",").map(Number); });
    const at = tiles.findIndex(function(t) { return !!STOP_TILE_TO_NAME[t.join(",")]; });
    let out = null;
    if (at >= 0) {
      tiles = tiles.slice(at).concat(tiles.slice(0, at));
      tiles.push(tiles[0].slice());
      let b = positionsFromTiles(tiles);
      const anchors = chooseScoringAnchor(b.stopPositions, b.baseCycleTime);
      const root = tiles.slice(0, -1).findIndex(function(t) { return STOP_TILE_TO_NAME[t[0] + "," + t[1]] === anchors[0]; });
      if (root > 0) { tiles = tiles.slice(root, -1).concat(tiles.slice(0, root + 1)); b = positionsFromTiles(tiles); }
      const route = { tileSeq: tiles, edges: b.edges, stopPositions: b.stopPositions, cumAtNode: b.cumAtNode, baseCycleTime: b.baseCycleTime,
        anchor1: anchors[0], anchor2: anchors[1] };
      out = { signature: sig, tile_path: tiles, base_cycle_time: b.baseCycleTime, stop_positions: b.stopPositions,
        fmax: Array.from({ length: lv.buses + 1 }, function(_, k) { return k ? fMax(route, k) : 0; }) };
    }
    return built[sig] = out;
  }
  // A pool has up to 255 routes, so the game builds them a slice at a time
  // between frames; a caller that cannot wait (the tests) passes sync.
  const SLICE_MS = 8;
  let queue = [], queueLv = null, timer = false;
  function slice() {
    timer = false;
    if (queueLv !== read(function() { return sessionLevelPicks[currentLevelIndex]; }, null)) { queue = []; return; }
    const t0 = Date.now();
    while (queue.length && Date.now() - t0 < SLICE_MS) read(function() { return entry(queue.shift(), queueLv); }, null);
    if (queue.length) { timer = true; setTimeout(slice, 0); }
  }
  // True once every one of these routes is built (or found unbuildable).
  function ready(sigs, lv, sync) {
    if (builtFor !== lv) { builtFor = lv; built = {}; }
    const todo = sigs.filter(function(s) { return built[s] === undefined; });
    if (!todo.length) return true;
    if (sync) { todo.forEach(function(s) { entry(s, lv); }); return true; }
    queue = todo; queueLv = lv;
    if (!timer) { timer = true; setTimeout(slice, 0); }
    return false;
  }
  // The pool for a set of the player's own routes (signatures, sorted):
  // {key, index (signature -> pool index), sigs} once the checks have it,
  // undefined while its routes are being built, null when there is none.
  let pools = {};
  function poolFor(lv, own, sync) {
    const key = String(lv.mapId) + "|" + own.join("|");
    if (pools[key] !== undefined) return pools[key];
    const certified = lv.certifiedCandidateRoutes || lv.certifiedRouteSpace || [];
    const sigs = certified.concat(own), routes = [], index = {};
    if (!ready(sigs, lv, sync)) return undefined;
    for (let i = 0; i < sigs.length; i++) {
      const r = entry(sigs[i], lv);
      if (!r) return pools[key] = null;      // a route with no stop: no checks
      routes.push(Object.assign({ id: i }, r)); index[sigs[i]] = i;
    }
    const witness = lv.parWitness.routes.map(function(w) { return index[canonicalClosedTilePathSignature(w.tilePath)]; });
    if (witness.some(function(i) { return i === undefined; })) return pools[key] = null;
    const ch = open();
    if (!ch) return pools[key] = null;
    ch.send({ pool: key, json: JSON.stringify({ map_id: lv.mapId, witness_indices: witness, par: lv.par, witness: lv.parWitness, buses: lv.buses,
      all_stops: ALL_STOPS, places: GRAPH.places, demand: DEMAND, stop_coords: GRID_NODES, routes: routes }) });
    const keys = Object.keys(pools);
    if (keys.length > 8) keys.slice(0, keys.length - 8).forEach(function(k) { delete pools[k]; });
    return pools[key] = { key: key, index: index, sigs: sigs };
  }

  // ---- Questions and answers -------------------------------------------
  const asked = {}, answers = {};
  function onAnswer(m) { answers[m.check] = m; }
  // The live routes as the research tools write a network: pool indices in
  // order with their buses. Two drawn routes with one path are one route.
  function network(live, P) {
    const buses = {};
    live.forEach(function(r) { const i = P.index[sigOf(r)]; buses[i] = (buses[i] || 0) + r.buses; });
    const ids = Object.keys(buses).map(Number).sort(function(a, b) { return a - b; });
    return [ids, ids.map(function(i) { return buses[i]; })];
  }
  function sigOf(r) { return canonicalClosedTilePathSignature(r.route.tileSeq); }
  // check(live, drawn, sync): undefined while the checks work, null when they
  // cannot say, else {fails: [bits], advice: null | {bit, skill, kind, ...}}.
  // live: the routes with buses; drawn: every route on screen (a drawn route
  // with no bus can be the better route a rule names); sync: do not wait.
  //   The advice:
  //   kind "swap"  {route (the player's), other: {sig}}             26, 24, 25
  //   kind "pool"  {routes: [the player's], other: {sig}, buses}    22
  //   kind "buses" {moves: [{route, from, to}]}                     23
  function check(live, drawn, sync) {
    const lv = read(function() { return sessionLevelPicks[currentLevelIndex]; }, null);
    if (!lv || !lv.parWitness || !live.length) return null;
    const certified = lv.certifiedCandidateRoutes || lv.certifiedRouteSpace || [];
    const isCertified = {}; certified.forEach(function(s) { isCertified[s] = true; });
    const own = Array.from(new Set((drawn || live).map(sigOf).filter(function(s) { return s && !isCertified[s]; }))).sort();
    let P = null;
    try { P = poolFor(lv, own, sync); } catch (e) { P = null; }
    if (P === undefined) return undefined;
    if (!P) return null;
    const net = network(live, P), id = P.key + "#" + JSON.stringify(net);
    if (!asked[id]) { asked[id] = true; open().send({ check: id, pool: P.key, net: net, advice: ADVICE }); }
    const a = answers[id];
    if (!a) return undefined;
    if (a.error) return null;
    const out = { fails: a.fails, advice: null };
    const bit = ADVICE.find(function(b) { return a.mends[b] && a.mends[b].length; });
    if (bit === undefined) return out;
    const next = a.mends[bit][0].next, mine = function(i) { return live.filter(function(r) { return P.index[sigOf(r)] === i; }); };
    const gone = net[0].filter(function(i) { return next[0].indexOf(i) < 0; }), added = next[0].filter(function(i) { return net[0].indexOf(i) < 0; });
    const base = { bit: bit, skill: SKILL[bit] };
    if (bit === 23) {
      const moves = [];
      net[0].forEach(function(i, k) { const to = next[1][next[0].indexOf(i)]; if (to !== net[1][k]) moves.push({ route: mine(i)[0], from: net[1][k], to: to }); });
      out.advice = Object.assign(base, { kind: "buses", moves: moves });
    } else if (added.length === 1 && gone.length >= 1) {
      const other = { sig: P.sigs[added[0]], certified: !!isCertified[P.sigs[added[0]]] };
      if (bit === 22) out.advice = Object.assign(base, { kind: "pool", routes: [].concat.apply([], gone.map(mine)), other: other, buses: next[1][next[0].indexOf(added[0])] });
      else if (gone.length === 1) out.advice = Object.assign(base, { kind: "swap", route: mine(gone[0])[0], other: other });
    }
    return out;
  }

  window.GoodServiceRuleChecks = { check: check, ADVICE: ADVICE, SKILL: SKILL, entry: entry, usesWorker: function() { const c = open(); return !!(c && c.worker); } };
})();
