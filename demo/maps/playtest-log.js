/* Playtest instrumentation (owner, 2026-12-01; DECISIONS.md "Refusals
   counted for playtests"). How often each drawing refusal (refuseDraw in the
   game) was shown, per reason and per map, so a playtest can say which rule
   players hit without anyone watching over their shoulder.

   - The reason is a stable id (the DRAW_REFUSAL key: "fewStops",
     "noWayBack", ...), never the message text, so a rewording keeps the
     counts comparable.
   - Kept per map in localStorage (STORE), like the hint ladder's counts
     (maps/hint-ladder.js): a reload does not start them again.
   - Nothing is shown to players. Developer mode's "Copy playtest log"
     (maps/developer-mode.js) copies snapshot() as JSON; docs/PLAYTEST_SHEET.md
     says how to collect it.
   - Display state only: nothing here is scored or simulated.

   Networks (owner, 2026-12-05; DECISIONS.md "The playtest log keeps the
   networks a player builds"). Which lessons does a player meet? Each network
   the game has finished judging and left on screen for SETTLE_MS is kept, in
   order, per map: its routes (drawn ones without a bus too), their buses, the
   verdict ("ok", "incomplete", "fleet_incomplete", "infeasible") and, when
   scored, the trip time. The score panel's cache is the source, as for the
   hint ladder's tries, so nothing is scored here.
   - A network is kept each time the player comes to it, but not twice in a
     row.
   - A map's routes are stored once (their tile-path signature and stops) and
     its networks point at them, so a long session stays small. At most
     MAX_ROUTES routes and MAX_NETWORKS networks per map; what came after is
     only counted (dropped).
   - skill-investigation/diagnostics/played_networks.js reads the copied log
     and names the rules each network breaks.

   Notes (2026-12-08; DECISIONS.md "Lessons follow the player"). How often
   each note under Next (maps/route-notes.js) was shown on a map, how often
   its dashed route was asked for and its lesson card opened, and which
   lessons were met there for the first time: the measure of whether the
   lessons reach a player.

   Course events (2026-12-29; DECISIONS.md "The playtest log keeps the pass
   and the stuck box"). How hard a map was is tries and minutes until the
   game's own pass (happy passengers, not a score line), and whether the
   help was needed. Per map, in order, each with its time:
   - "pass": the map passed, with the tier shown then. A network kept while
     the pass holds is marked too (p), so a pass that comes with its network
     (a map judged by its score line) is not counted a try late.
   - "stuck": the "Still stuck?" box shown (maps/hint-ladder.js), once a
     visit; "route", "easier" (with the map given) and "skip": its buttons.
   At most MAX_EVENTS a map; what came after is only counted. Each map
   says how many of its networks were stored by an older build (o): those
   have no pass to go with them.

   Bus holds (owner, 2026-12-06; DECISIONS.md "The playtest log keeps who a
   standing bus waits for"). A bus that stands still outside a dwell for
   HOLD_STAGES minutes of game time (2, then 6, then 20) is kept, per map,
   with what the road rules say at that moment:
   - the bus: its tile, heading, route number, and each rule that holds it
     (priority, box, claimed, admission, ahead, red light, recovery) with
     the vehicles that rule waits for;
   - the same for each of those vehicles, and for the ones they wait for
     (HOLD_CHAIN of them), so a ring of vehicles waiting for each other shows.
     A car the traffic is not driving (waiting on its drive) is placed and
     marked "not driven";
   - every other bus and every vehicle within HOLD_NEAR tiles: tile and speed;
   - the light phase, the game clock and the recovery counters;
   - how it got there: from half a minute of standing on, each change of the
     rules holding the bus and of the vehicles they wait for, with those
     vehicles' tiles (HOLD_HISTORY changes; looked at every HOLD_LOOK samples).
   The rules are the game's own (junctionPriorityStop, keepBoxClearStop,
   acceptedJunctionOccupancyStop, busJunctionAdmissionStop,
   blockingDistanceAhead), asked again with the vehicle's last inputs: the
   game's advanceRoadVehicle is wrapped only to remember those inputs, and
   returns what it returned before. A rule's vehicles are the ones for which
   the rule still stops this one when they are alone on the road with it, so
   a hold that needs two others together shows the rule with no vehicle.
   diagnostics/played_holds.js prints the copied holds. */
(function() {
  "use strict";
  const STORE = "goodService.playtest.v1";
  function load() {
    try { const v = JSON.parse(localStorage.getItem(STORE) || "{}"); return v && typeof v === "object" ? v : {}; }
    catch (e) { return {}; }
  }
  function save(all) { try { localStorage.setItem(STORE, JSON.stringify(all)); } catch (e) {} }
  function mapId() { try { const id = currentMapId(); return id == null ? "unknown" : String(id); } catch (e) { return "unknown"; } }

  // One refusal of the given reason id on the map now loaded.
  function countRefusal(reason) {
    const id = String(reason || "other"), all = load();
    const refusals = all.refusals && typeof all.refusals === "object" ? all.refusals : {};
    const map = mapId(), counts = refusals[map] && typeof refusals[map] === "object" ? refusals[map] : {};
    counts[id] = (Number(counts[id]) || 0) + 1;
    refusals[map] = counts;
    all.refusals = refusals;
    save(all);
  }
  // One event of a note under Next (maps/route-notes.js) on the map now
  // loaded: "shown", "show" (its dashed route asked for) or "lesson" (its
  // lesson card opened), with what the note was about: a lesson's id
  // (maps/skills.js) or "longer". "new" counts a lesson's first meeting.
  function countNote(event, about) {
    const id = String(event || "shown") + ":" + String(about || "other"), all = load();
    const notes = object(all.notes), map = mapId(), counts = object(notes[map]);
    counts[id] = (Number(counts[id]) || 0) + 1;
    notes[map] = counts;
    all.notes = notes;
    save(all);
  }
  // ---- Networks ---------------------------------------------------------
  // The caps hold a long session whole: a tester's two hours on one map came
  // to 361 networks and 117 routes when the caps were 300 and 200 (playtest of
  // 2026-12-16). A network takes about 70 bytes and a route about a
  // kilobyte, so a map at both caps is about 0.6 MB of the browser's 5 MB.
  const SETTLE_MS = 1500, REFRESH_MS = 400, MAX_NETWORKS = 2000, MAX_ROUTES = 400;
  function object(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  // One judged network on the map now loaded:
  //   { status, value (trip time, when scored), missing (unserved places),
  //     routes: [{ sig, stops, buses }] }.
  // Returns whether it was kept.
  function recordNetwork(net) {
    if (!net || !Array.isArray(net.routes) || !net.routes.length) return false;
    const all = load(), networks = object(all.networks), map = mapId(), m = object(networks[map]);
    const table = (Array.isArray(m.routes) ? m.routes : []).slice(), seen = Array.isArray(m.seen) ? m.seen : [];
    const pairs = net.routes.map(function(r) {
      const sig = String(r.sig || "");
      let i = table.findIndex(function(x) { return x && x.sig === sig; });
      if (i < 0) { i = table.length; table.push({ sig: sig, stops: Array.isArray(r.stops) ? r.stops.map(String) : [] }); }
      return [i, Number(r.buses) || 0];
    }).sort(function(a, b) { return a[0] - b[0] || a[1] - b[1]; });
    const e = { r: pairs, s: String(net.status || "") };
    // How many of this map's networks are older than the pass in the log
    // (o): none on a map begun since, and on a map with networks stored by
    // an older build, all of those. The report judges those by their score
    // and the rest by the game's pass (review of #638).
    if (!Number.isInteger(m.o)) m.o = seen.length;
    if (net.passed) e.p = 1;
    if (Number.isFinite(net.value)) e.v = net.value;
    if (Array.isArray(net.missing) && net.missing.length) e.m = net.missing.map(String);
    const last = seen[seen.length - 1];
    if (last && JSON.stringify([last.r, last.s]) === JSON.stringify([e.r, e.s])) return false;
    const kept = seen.length < MAX_NETWORKS && table.length <= MAX_ROUTES;
    if (kept) { e.t = Math.round(Date.now() / 1000); seen.push(e); m.routes = table; }
    else m.dropped = (Number(m.dropped) || 0) + 1;
    if (!Array.isArray(m.routes)) m.routes = [];
    m.seen = seen;
    networks[map] = m;
    all.networks = networks;
    save(all);
    return kept;
  }
  // The network on screen, once the game has finished judging it. The cheap
  // identity (the game's own signature of every drawn route) is compared each
  // tick; the routes' shapes are only worked out when a network is kept.
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }
  function onScreen() {
    return read(function() {
      const live = routes.filter(function(r) { return r.buses > 0; }), r = renderScoreCacheResult;
      if (!routes.length || !r || renderScoreCacheLevel !== currentLevelIndex ||
          renderScoreCacheSignature !== activeNetworkSignature(live)) return null;
      return { id: mapId() + "#" + activeNetworkSignature(routes) + "#" + r.status, result: r };
    }, null);
  }
  function networkNow(result) {
    return read(function() {
      return { status: result.status, value: result.status === "ok" ? result.avgTravelTime : null, missing: result.missing, passed: passedNow(),
        routes: routes.map(function(x) { return { sig: canonicalClosedTilePathSignature(x.route.tileSeq), stops: stopsOn(x.route), buses: x.buses }; }) };
    }, null);
  }
  // ---- Course events ---------------------------------------------------
  const MAX_EVENTS = 200;
  function recordEvent(kind, about) {
    const all = load(), events = object(all.events), map = mapId(), m = object(events[map]);
    const list = Array.isArray(m.list) ? m.list : [];
    if (list.length < MAX_EVENTS) {
      const e = { e: String(kind || ""), t: Math.round(Date.now() / 1000) };
      if (about != null && about !== "") e.a = String(about);
      list.push(e);
    } else m.dropped = (Number(m.dropped) || 0) + 1;
    m.list = list;
    events[map] = m;
    all.events = events;
    save(all);
  }
  // The game's own pass, once each time it is reached on a map.
  function passedNow() { return read(function() { return !!levelPassed; }, false); }
  let passOn = null;
  function watchPass() {
    if (!passedNow()) { passOn = null; return; }
    const map = mapId();
    if (passOn === map) return;
    passOn = map;
    recordEvent("pass", read(function() { return document.getElementById("nextLevelBtn").getAttribute("data-tier") || ""; }, ""));
  }
  let settling = null;
  function watch() {
    watchPass();
    const s = onScreen(), now = Date.now();
    if (!s) { settling = null; return; }
    if (!settling || settling.id !== s.id) { settling = { id: s.id, at: now, kept: false }; return; }
    if (settling.kept || now - settling.at < SETTLE_MS) return;
    settling.kept = true;
    recordNetwork(networkNow(s.result));
  }
  if (typeof setInterval === "function" && typeof document !== "undefined") setInterval(watch, REFRESH_MS);

  // ---- Bus holds --------------------------------------------------------
  const HOLD_STAGES = [2, 6, 20], MAX_FIRST_HOLDS = 20, MAX_HOLDS = 40;
  const HOLD_NEAR = 8, HOLD_CHAIN = 10, HOLD_VEHICLES = 40, HOLD_WITHIN = 0.5, HOLD_NAMED = 4;
  const HOLD_HISTORY_FROM = 0.5, HOLD_HISTORY = 16, HOLD_LOOK = 5;
  // The last inputs of each vehicle's advanceRoadVehicle call (the wrapper
  // below), dropped when a car has not been advanced for two ticks of
  // sampleHolds or a bus has left the road.
  const lastInputs = new Map(), stillSince = new Map();
  // The recovery tries moves on copies of a vehicle's state (gridlockRoadStep
  // in maps/private-car-traffic.js): a state object counts from its second call.
  const realStates = new WeakSet();
  let tick = 0, hooked = false;
  function hook() {
    if (hooked) return true;
    try {
      if (typeof advanceRoadVehicle !== "function") return false;
      const original = advanceRoadVehicle;
      advanceRoadVehicle = function(state, path, dt, obstacles, key, routeId, stopNid, target) {
        if (!state || typeof state !== "object" || !realStates.has(state)) {
          if (state && typeof state === "object") realStates.add(state);
          return original.apply(this, arguments);
        }
        let e = lastInputs.get(key);
        if (!e) lastInputs.set(key, e = {});
        e.state = state; e.path = path; e.obstacles = obstacles; e.routeId = routeId; e.stopNid = stopNid;
        e.target = target; e.tick = tick;
        return original.apply(this, arguments);
      };
      hooked = true;
    } catch (e) { return false; }
    return true;
  }
  function tile(v) { return Math.round(v / TILE * 10) / 10; }
  function placeOf(path, dist) {
    const f = roadVehicleFootprint(path, dist);
    return { at: [tile(f.x), tile(f.y)], h: [Math.round(f.ux * 10) / 10, Math.round(f.uy * 10) / 10] };
  }
  // One vehicle: where it is and, with `rules`, what holds it and who for.
  // A bus at a stop is not advanced: it stands where its last inputs left it
  // (`bus`), and no rule is asked of it.
  function describe(key, rules, bus) {
    const a = lastInputs.get(key);
    if (!a) return null;
    if (a.tick < tick - 2) { if (!bus) return null; rules = false; }
    const s = a.state, p = a.path, d = s.dist;
    const out = placeOf(p, d);
    out.k = String(key);
    out.sp = Math.round(Number(s.speed) || 0);
    const flags = [];
    if (s.dwelling) flags.push("dwell");
    if (s.redLightBoxHold) flags.push("redBox");
    if (s.giveWayHolding) flags.push("giveWay");
    const rec = read(function() { return window.privateCarTraffic.gridlockControl(key); }, null);
    if (rec) flags.push(rec.reverse ? "recovery: reversing" : rec.hold ? "recovery: held" : "recovery: released");
    if (flags.length) out.f = flags;
    if (!rules) return out;
    // As advanceRoadVehicle does: a vehicle the recovery releases ignores the
    // vehicles the recovery names.
    const skip = rec && rec.ignore && typeof rec.ignore.has === "function" ? rec.ignore : null;
    const o = (a.obstacles || []).filter(function(x) { return x && (x.key === key || !skip || !skip.has(String(x.key))); });
    const ask = {
      priority: function(obs) { return junctionPriorityStop(p, s, obs, key); },
      box: function(obs) { return keepBoxClearStop(p, d, obs, key); },
      claimed: function(obs) { return acceptedJunctionOccupancyStop(p, d, obs, key); },
      admission: function(obs) { return busJunctionAdmissionStop(p, d, obs, key); },
      ahead: function(obs) { return blockingDistanceAhead(p, d, obs, key, a.routeId, a.stopNid); },
    };
    const holds = function(stop) { return stop - d <= TILE * HOLD_WITHIN; };
    const self = o.find(function(x) { return x && x.key === key; });
    out.w = [];
    Object.keys(ask).forEach(function(name) {
      if (!holds(read(function() { return ask[name](o); }, Infinity))) return;
      const who = [];
      for (const x of o) {
        if (x.key === key || who.length >= HOLD_NAMED || who.indexOf(String(x.key)) >= 0) continue;
        if (holds(read(function() { return ask[name](self ? [self, x] : [x]); }, Infinity))) who.push(String(x.key));
      }
      out.w.push([name, who]);
    });
    // Its own light: before the stop line, or past it and still in the
    // junction (the game's redLightBoxHold).
    read(function() {
      const light = trafficLightState(simClockMinutes());
      if ((p.trafficLightStops || []).some(function(t) {
        return t.stopDist >= d - 1e-6 && t.stopDist - d <= TILE * HOLD_WITHIN && !(light.phase === t.phase && light.color === "green") &&
          !(s.committedLightStopDist != null && Math.abs(s.committedLightStopDist - t.stopDist) < 1e-6);
      })) out.w.push(["red light", []]);
    });
    if (s.redLightBoxHold) out.w.push(["red light, past its line", []]);
    if (rec && (rec.hold || rec.reverse)) out.w.push(["recovery", []]);
    if (a.target <= 0.01) out.w.push(["told to stop", []]);
    return out;
  }
  // What holds a standing bus now, as one line of its history:
  //   [minutes stood, [[rule, [[key, col, row, speed], ...]], ...]].
  function historyLine(key, minutes) {
    const v = describe(key, true), a = lastInputs.get(key);
    if (!v) return null;
    return [Math.round(minutes * 10) / 10, v.w.map(function(w) {
      return [w[0], w[1].map(function(k) {
        const x = (a.obstacles || []).find(function(q) { return q && String(q.key) === k; });
        const at = x && x.path ? read(function() { return placeOf(x.path, x.dist).at; }, null) : null;
        return at ? [k, at[0], at[1], Math.round(Number(x.speed) || 0)] : [k];
      })];
    })];
  }
  function sameHolders(a, b) {
    const names = function(l) { return l[1].map(function(w) { return w[0] + "<" + w[1].map(function(x) { return x[0]; }).join(","); }).join(";"); };
    return names(a) === names(b);
  }
  // The held bus, the vehicles it waits for and theirs, the other buses and
  // the vehicles near it.
  // A car the traffic is not driving this moment (waiting on its drive, or for
  // a drive in use) has no inputs to ask the rules with: it is placed from the
  // held bus's own list of vehicles, with what the car traffic says of it.
  function carFlags(key) {
    const c = read(function() { return window.privateCarTraffic.inspect().cars.find(function(c) { return "car:" + c.id === key; }); }, null);
    if (!c) return [];
    const f = [];
    // accessWaiting means two things: before the car is let out, it waits to
    // leave; on the road, the drive it is going to is in use (1005, 2026-12-07:
    // a car at a red light was reported as waiting to leave its drive).
    if (c.accessWaiting) f.push(c.released ? "the drive it is going to is in use" : "waiting to leave its drive");
    if (c.turnHold) f.push("turn held");
    return f;
  }
  function notDriven(key, obstacles) {
    const x = (obstacles || []).find(function(q) { return q && String(q.key) === key && q.path && !q.reservation; });
    if (!x) return null;
    const v = placeOf(x.path, x.dist);
    v.k = key; v.sp = Math.round(Number(x.speed) || 0);
    v.f = ["not driven"].concat(carFlags(key));
    return v;
  }
  function holdSnapshot(key, minutes, busInfo, history) {
    const order = [String(key)], listed = new Set(order), vehicles = [], seen = lastInputs.get(key);
    for (let i = 0; i < order.length && vehicles.length < HOLD_VEHICLES; i++) {
      let v = read(function() { return describe(order[i], i < HOLD_CHAIN, busInfo[order[i]]); }, null);
      if (v && !busInfo[v.k]) { const f = carFlags(v.k); if (f.length) v.f = (v.f || []).concat(f); }
      if (!v) v = read(function() { return notDriven(order[i], seen && seen.obstacles); }, null);
      if (!v) continue;
      if (busInfo[v.k]) { v.route = busInfo[v.k].route; v.bus = busInfo[v.k].bus; }
      vehicles.push(v);
      (v.w || []).forEach(function(w) { w[1].forEach(function(k) { if (!listed.has(k)) { listed.add(k); order.push(k); } }); });
    }
    if (!vehicles.length) return null;
    const first = vehicles[0], mine = lastInputs.get(key);
    Object.keys(busInfo).forEach(function(k) { if (!listed.has(k)) { listed.add(k); order.push(k);
      const v = read(function() { return describe(k, false, true); }, null);
      if (v && vehicles.length < HOLD_VEHICLES) { v.route = busInfo[k].route; v.bus = busInfo[k].bus; vehicles.push(v); } } });
    ((mine && mine.obstacles) || []).forEach(function(x) {
      if (!x || !x.path || x.reservation || listed.has(String(x.key)) || vehicles.length >= HOLD_VEHICLES) return;
      const v = read(function() { return placeOf(x.path, x.dist); }, null);
      if (!v || Math.hypot(v.at[0] - first.at[0], v.at[1] - first.at[1]) > HOLD_NEAR) return;
      listed.add(String(x.key));
      v.k = String(x.key); v.sp = Math.round(Number(x.speed) || 0);
      vehicles.push(v);
    });
    const light = read(function() { const l = trafficLightState(simClockMinutes()); return l.phase + l.color[0]; }, "");
    const rec = read(function() { const r = window.privateCarTraffic.inspect().recovery; return [r.cycles, r.watchdog, r.faded]; }, null);
    const e = { t: Math.round(Date.now() / 1000), clock: Math.round(read(simClockAbsoluteMinutes, 0) * 100) / 100,
      min: Math.round(minutes * 10) / 10, light: light, v: vehicles };
    if (rec) e.recovery = rec;
    if (history && history.length) e.before = history.slice();
    return e;
  }
  function recordHold(e, stage) {
    if (!e) return false;
    const all = load(), holds = object(all.holds), map = mapId(), m = object(holds[map]);
    const list = Array.isArray(m.list) ? m.list : [];
    const networks = object(object(all.networks)[map]);
    e.net = Array.isArray(networks.seen) ? networks.seen.length : 0;
    // The short holds are common where traffic is heavy: they may fill half
    // the list, so a long one always has room.
    const firsts = list.filter(function(x) { return x && x.min < HOLD_STAGES[1]; }).length;
    const kept = list.length < MAX_HOLDS && (stage > 0 || firsts < MAX_FIRST_HOLDS);
    if (kept) list.push(e); else m.dropped = (Number(m.dropped) || 0) + 1;
    m.list = list;
    holds[map] = m;
    all.holds = holds;
    save(all);
    return kept;
  }
  // Called every REFRESH_MS: which buses have stood still outside a dwell, and
  // for how many minutes of game time.
  function sampleHolds() {
    tick++;
    if (!hook()) return;
    const now = read(simClockAbsoluteMinutes, NaN);
    if (!Number.isFinite(now)) return;
    const busInfo = {}, due = [];
    read(function() {
      simulatedRoutes().forEach(function(r) {
        const n = routes.indexOf(r) + 1;
        (r.busStates || []).forEach(function(bs, i) {
          const key = String(busObstacleKey(bs));
          busInfo[key] = { route: n, bus: i + 1 };
          if (bs.dwelling || !(bs.speed <= 0.01)) { stillSince.delete(key); return; }
          let e = stillSince.get(key);
          if (!e || now < e.since) stillSince.set(key, e = { since: now, stage: 0, history: [] });
          const stood = now - e.since;
          if (stood >= HOLD_HISTORY_FROM && tick % HOLD_LOOK === 0 && e.history.length < HOLD_HISTORY && e.stage < HOLD_STAGES.length) {
            const line = read(function() { return historyLine(key, stood); }, null), last = e.history[e.history.length - 1];
            if (line && (!last || !sameHolders(last, line))) e.history.push(line);
          }
          if (e.stage < HOLD_STAGES.length && stood >= HOLD_STAGES[e.stage]) due.push([key, stood, e.stage++, e.history]);
        });
      });
    });
    stillSince.forEach(function(e, k) { if (!busInfo[k]) stillSince.delete(k); });
    lastInputs.forEach(function(e, k) { if (e.tick < tick - 2 && !busInfo[k]) lastInputs.delete(k); });
    due.forEach(function(d) {
      recordHold(read(function() { return holdSnapshot(d[0], d[1], busInfo, d[3]); }, null), d[2]);
      d[3].length = 0;  // the next stage's hold carries what changed since this one
    });
  }
  if (typeof setInterval === "function" && typeof document !== "undefined") setInterval(sampleHolds, REFRESH_MS);

  // What "Copy playtest log" copies:
  //   { version, refusals: {mapId: {reason: n}}, notes: {mapId: {"event:about": n}},
  //     networks: {mapId: {routes: [{sig, stops}], seen: [{r: [[route, buses]], s, v, m, t}], dropped}},
  //     holds: {mapId: {list: [{t, clock, min, light, net, recovery, v: [vehicle, ...], before}], dropped}} }.
  // before: [[minutes stood, [[rule, [[key, col, row, speed], ...]], ...]], ...], one line per change.
  // A vehicle: { k (key), at: [col, row], h (heading), sp (speed), f (flags),
  //   route, bus (buses: route number as the player sees it, 0 for a bus taken
  //   off its route; bus number on it), w: [[rule, [keys it waits for]], ...] };
  //   v[0] is the held bus.
  function snapshot() {
    const all = load();
    return { version: 5, refusals: object(all.refusals), notes: object(all.notes), networks: object(all.networks), holds: object(all.holds), events: object(all.events) };
  }
  function clear() { try { localStorage.removeItem(STORE); } catch (e) {} }

  window.GoodServicePlaytestLog = { countRefusal: countRefusal, countNote: countNote, recordNetwork: recordNetwork, recordEvent: recordEvent, sampleHolds: sampleHolds,
    snapshot: snapshot, clear: clear, STORE: STORE };
})();
