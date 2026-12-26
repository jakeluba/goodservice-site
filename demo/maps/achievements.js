/* Steam achievements (RELEASE_PLAN.md M2; DECISIONS.md 2026-12-25, "The
   achievement list for 1.0"). Display only: nothing here feeds scoring, PAR
   or certified data, and the game plays the same without it.

   An earned achievement is kept in its own localStorage entry,

     goodService.achievements.v1 = { version: 1, earned: { "<ID>": <ms> } }

   which Settings > Reset progress leaves alone (Steam keeps them too), and is
   handed to Steam through the page bridge `window.GoodServiceSteam.unlock(id)`.
   The desktop app defines the bridge only when it was built with its `steam`
   feature and Steam started (src-tauri/src/steam.rs); in a browser and in the
   web demo it is absent, and unlocking is only recorded. Every earned one is
   handed over again at each start, so one earned while Steam was not running
   reaches it later.

   The progress achievements are read from saved progress (maps/progress.js),
   at start and after each recorded score, so wins saved before this module
   existed count as well. The network-shape ones are read from each scored
   course network (`scored()`, called by the score panel), and the live ones
   from the running simulation (`live()`, called each frame, and
   `networkScored()`, called with each network's final score). The web demo and the tools' tier mode earn nothing. */
(function() {
  "use strict";
  const KEY = "goodService.achievements.v1";
  const VERSION = 1;
  // Steam API names, the names and descriptions for the Steamworks entries,
  // and which are hidden until earned. Order is the list's.
  const LIST = [
    { id: "IT_WORKS", name: "It Works!", desc: "Pass any course map." },
    { id: "GOOD_SERVICE", name: "Good Service", desc: "Reach silver on any map." },
    { id: "NAILED_IT", name: "Nailed It!", desc: "Reach gold on any map." },
    { id: "GRADUATION_DAY", name: "Graduation Day", desc: "Pass every course map." },
    { id: "SILVER_LINE", name: "Silver Line", desc: "Silver or better on all 19 course maps." },
    { id: "NATURAL_TALENT", name: "Natural Talent", desc: "Gold on every Level 1 map.", level: 0 },
    { id: "DOUBLE_ACT", name: "Double Act", desc: "Gold on every Level 2 map.", level: 1 },
    { id: "HAT_TRICK", name: "Hat Trick", desc: "Gold on every Level 3 map.", level: 2 },
    { id: "KEY_TO_THE_CITY", name: "Key to the City", desc: "Gold on every Level 4 map.", level: 3 },
    { id: "NETWORK_GENIUS", name: "The Network Genius", desc: "Gold on both Level 5 maps.", level: 4 },
    { id: "MASTER_PLANNER", name: "Master Planner", desc: "Gold on all 19 course maps." },
    { id: "BETTER_THAN_EXPECTED", name: "Better Than Expected", desc: "Beat the rival planner on a free-play map." },
    { id: "LESS_IS_MORE", name: "Less Is More", desc: "Pass a map with fewer routes than buses." },
    { id: "GRAND_CENTRAL", name: "Grand Central", desc: "Have three routes meet at one stop." },
    { id: "TIGHT_SHIP", name: "Tight Ship", desc: "Pass a map with no spare time on any route." },
    { id: "DANCE_PARTNERS", name: "Dance Partners", desc: "Run two routes that share a corridor at the same frequency." },
    { id: "PURE_INSTINCT", name: "Pure Instinct", desc: "Gold on a Level 4 or 5 map without opening a hint." },
    { id: "SO_CLOSE", name: "So Close", desc: "Score 99.9%, one step from matching the planner.", hidden: true },
    { id: "COMMITTEE_HAS_DECIDED", name: "The Committee Has Decided", desc: "Make 20 scored tries on one map without beating your best.", hidden: true },
    { id: "CHANGE_HERE", name: "Change Here", desc: "A passenger changes buses." },
    { id: "TWO_WAY_STREET", name: "Two-Way Street", desc: "Quick transfers both ways between two routes." },
    { id: "HOLD_THE_DOOR", name: "Hold the Door!", desc: "A passenger catches a connecting bus with under 30 seconds to spare." },
    { id: "NOBODY_LEFT_BEHIND", name: "Nobody Left Behind", desc: "100 transfers in a row, none missed." },
    { id: "STANDING_ROOM_ONLY", name: "Standing Room Only", desc: "Have 80 passengers on board at once." },
    { id: "LIKE_CLOCKWORK", name: "Like Clockwork", desc: "Every bus on time for 5 minutes, with 4 or more buses." },
    { id: "THIS_IS_FINE", name: "This Is Fine", desc: "Make a bad network worse, and leave it.", hidden: true },
    { id: "YOU_HAD_ONE_JOB", name: "You Had One Job", desc: "A bus goes a whole lap empty while someone waits on its route.", hidden: true },
  ];
  const IDS = {};
  LIST.forEach(function(a) { IDS[a.id] = a; });

  const DEMO = typeof DEMO_BUILD !== "undefined" && !!DEMO_BUILD;
  const TIER_MODE = typeof tierModeRequested === "function" && (function() { try { return tierModeRequested(); } catch (err) { return false; } })();
  const OFF = DEMO || TIER_MODE;

  function read() {
    try {
      const raw = window.localStorage.getItem(KEY);
      const o = raw ? JSON.parse(raw) : null;
      if (o && o.version === VERSION && o.earned && typeof o.earned === "object") return o;
    } catch (err) {}
    return { version: VERSION, earned: {} };
  }
  // Read on every use, so two tabs never drop each other's.
  function write(state) { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) {} }

  // Handing one to Steam. The app answers true once Steam holds it, false
  // when Steam could not take it yet (its stats still loading after start,
  // or a passing error; review of #559). A refused one is tried again in
  // this session, later and later, until Steam takes it; the next start
  // hands every earned one over anyway.
  const RETRY_MS = [5000, 15000, 30000, 60000];
  const pending = {};   // id -> refusals so far
  const inFlight = {};
  let retryTimer = null;
  function settled(id, ok) {
    delete inFlight[id];
    if (ok) { delete pending[id]; return; }
    pending[id] = (pending[id] || 0) + 1;
    scheduleRetry();
  }
  function scheduleRetry() {
    if (retryTimer !== null) return;
    const ids = Object.keys(pending);
    if (!ids.length) return;
    const fewest = Math.min.apply(null, ids.map(function(id) { return pending[id]; }));
    retryTimer = setTimeout(function() {
      retryTimer = null;
      Object.keys(pending).forEach(toSteam);
    }, RETRY_MS[Math.min(fewest, RETRY_MS.length) - 1]);
  }
  function toSteam(id) {
    const bridge = window.GoodServiceSteam;
    if (!bridge || typeof bridge.unlock !== "function" || inFlight[id]) return;
    inFlight[id] = true;
    try {
      const r = bridge.unlock(id);
      if (r && typeof r.then === "function") r.then(function(v) { settled(id, v === true); }, function() { settled(id, false); });
      else settled(id, r === true);
    } catch (err) { settled(id, false); }
  }

  function unlock(id) {
    if (OFF || !IDS[id]) return false;
    const state = read();
    if (state.earned[id]) return false;
    state.earned[id] = Date.now();
    write(state);
    toSteam(id);
    return true;
  }

  // The progress achievements, from saved progress. Course ones only where
  // the course is loaded (a free-play page loads none), free play's only
  // where its maps are listed.
  function tierOf(p, id) { const b = p.best(id); return b && b.tier; }
  function checkProgress() {
    const p = window.GoodServiceProgress;
    if (OFF || !p) return;
    if (typeof COURSE !== "undefined" && Array.isArray(COURSE) && COURSE.length) {
      const rank = { pass: 1, silver: 2, gold: 3 };
      const levels = COURSE.map(function(level) {
        return level.maps.map(function(id) { return rank[tierOf(p, id)] || 0; });
      });
      const all = [].concat.apply([], levels);
      const some = function(r) { return all.some(function(x) { return x >= r; }); };
      const every = function(list, r) { return list.length > 0 && list.every(function(x) { return x >= r; }); };
      if (some(1)) unlock("IT_WORKS");
      if (some(2)) unlock("GOOD_SERVICE");
      if (some(3)) unlock("NAILED_IT");
      if (every(all, 1)) unlock("GRADUATION_DAY");
      if (every(all, 2)) unlock("SILVER_LINE");
      if (every(all, 3)) unlock("MASTER_PLANNER");
      LIST.forEach(function(a) { if (a.level !== undefined && levels[a.level] && every(levels[a.level], 3)) unlock(a.id); });
    }
    if (typeof FREE_MAP_LIBRARY !== "undefined" && p.free && typeof p.free.map === "function") {
      if (FREE_MAP_LIBRARY.some(function(m) { const e = p.free.map(m.id); return e && e.ahead; })) unlock("BETTER_THAN_EXPECTED");
    }
  }

  // After each recorded score: the callers reach these through
  // window.GoodServiceProgress, so wrapping them here is enough.
  function after(obj, name) {
    const fn = obj && obj[name];
    if (typeof fn !== "function") return;
    obj[name] = function() {
      const out = fn.apply(this, arguments);
      try { checkProgress(); } catch (err) {}
      return out;
    };
  }

  // The network-shape achievements, read from a scored course network when
  // the game records its score (scored(), called by the score panel after
  // recordScore). shape() is the pure part: what the route controls and the
  // rule checks would say of these routes (the helpers are the page's own:
  // stopsOn, fMax, spareTimeMinutes, STOP_TO_PLACE).
  function pageHelpers() {
    return {
      stops: function(route) { return stopsOn(route); },
      frequency: function(route, buses) { return fMax(route, buses); },
      spare: function(route, buses, f) { return spareTimeMinutes(route, buses, f); },
      place: function(stop) { const p = typeof STOP_TO_PLACE !== "undefined" && STOP_TO_PLACE ? STOP_TO_PLACE[stop] : undefined; return p === undefined ? "s" + stop : "p" + p; },
    };
  }
  function shape(routes, h) {
    const live = (routes || []).filter(function(r) { return r && r.buses > 0; });
    const net = live.map(function(r) {
      const f = h.frequency(r.route, r.buses);
      const places = h.stops(r.route).map(h.place);
      // The places in visiting order, a place's adjacent platforms as one
      // visit, the loop's wrap as no extra visit (as the rule checks read it).
      const seq = places.filter(function(x, k) { return k === 0 || x !== places[k - 1]; });
      if (seq.length > 1 && seq[0] === seq[seq.length - 1]) seq.pop();
      const corridors = {};
      for (let k = 0; k < seq.length; k++) {
        const a = seq[k], b = seq[(k + 1) % seq.length], c = seq[(k + 2) % seq.length];
        if (a !== b && b !== c && a !== c) corridors[a + ">" + b + ">" + c] = true;
      }
      return { buses: r.buses, frequency: f, spare: f > 0 ? Math.floor(h.spare(r.route, r.buses, f)) : null, places: seq, corridors: corridors };
    });
    const atPlace = {};
    net.forEach(function(r, i) { r.places.forEach(function(p) { (atPlace[p] || (atPlace[p] = {}))[i] = true; }); });
    let mostAtPlace = 0;
    Object.keys(atPlace).forEach(function(p) { mostAtPlace = Math.max(mostAtPlace, Object.keys(atPlace[p]).length); });
    // A trunk: two routes passing the same three places in a row, the same
    // way round (maps/rule-checks-lib.js, shared_trunk_frequency).
    let trunkInStep = false;
    for (let i = 0; i < net.length && !trunkInStep; i++) for (let j = i + 1; j < net.length && !trunkInStep; j++) {
      if (!(net[i].frequency > 0) || net[i].frequency !== net[j].frequency) continue;
      trunkInStep = Object.keys(net[i].corridors).some(function(c) { return net[j].corridors[c]; });
    }
    return {
      routes: net.length,
      buses: net.reduce(function(a, r) { return a + r.buses; }, 0),
      noSpare: net.length > 0 && net.every(function(r) { return r.spare === 0; }),
      mostAtPlace: mostAtPlace,
      trunkInStep: trunkInStep,
    };
  }
  const COMMITTEE_TRIES = 20;
  function hintsEntry(mapId) {
    try {
      const store = window.GoodServiceHints && window.GoodServiceHints.STORE || "goodService.hints.v1";
      const all = JSON.parse(window.localStorage.getItem(store) || "{}") || {};
      const e = all[String(mapId)];
      return e && typeof e === "object" ? e : null;
    } catch (err) { return null; }
  }
  // The hint ladder's tries not beating the best (its `flat` count,
  // maps/hint-ladder.js) reach 20.
  function checkCommittee(mapId) {
    const e = hintsEntry(mapId);
    if (e && e.flat >= COMMITTEE_TRIES) unlock("COMMITTEE_HAS_DECIDED");
  }
  // info: {mapId, level (0-based course level), tier (null, "pass",
  // "silver", "gold"), percentText (as the score shows it), routes}.
  function scored(info, helpers) {
    if (OFF || !info) return;
    const f = shape(info.routes, helpers || pageHelpers());
    if (info.tier && f.routes > 0 && f.routes < f.buses) unlock("LESS_IS_MORE");
    if (info.tier && f.noSpare) unlock("TIGHT_SHIP");
    if (f.mostAtPlace >= 3) unlock("GRAND_CENTRAL");
    if (f.trunkInStep) unlock("DANCE_PARTNERS");
    if (info.percentText === "99.9%") unlock("SO_CLOSE");
    if (info.tier === "gold" && info.level >= 3) {
      const e = hintsEntry(info.mapId);
      if (!(e && e.revealed)) unlock("PURE_INSTINCT");
    }
    // The ladder counts a try once it has stayed on screen for 1.5 s: look
    // again after that, as well as now.
    checkCommittee(info.mapId);
    if (typeof setTimeout === "function") setTimeout(function() { checkCommittee(info.mapId); }, 2500);
  }

  // ---- The live ones (part 3): read from the running simulation --------
  // live(env) is called once a frame by the game (animate()) and only reads.
  // env, the page's own state unless a test passes one: {mapId, course (a
  // course map, not free play), now (simulated minutes), routes
  // (simulatedRoutes()), waiting (WAITING_TRAVELERS), walking
  // (WALKING_TRAVELERS), population (the waiting-passenger table, which
  // loadLevel() replaces: a reload of the same map is a new visit), timetable
  // (TIMETABLE_CHANGES.count), stopsOn, fMax, happy (100 - the happiness
  // module's late share, or null), ownerOf(bs) (the route whose bus it is),
  // boardsAt(bs, stop) (busBoardsAt: whether a bus joining a route boards there)}.
  // The rules and the planner's figures are in DECISIONS.md (2026-12-25,
  // "Achievements, third part") and docs/measurements/achievement-thresholds/.
  const QUICK_MIN = 3, DOOR_MIN = 0.5, RUN = 100, CROWD = 80, CLOCK_MIN = 5, CLOCK_BUSES = 4;
  const SETTLE_MIN = 5, JOB_WARMUP_MIN = 5, FINE_WAIT_MIN = 10, FINE_STOOD_MIN = 5;
  const SILVER = 98, HAPPY_LINE = 95, FINE_SCORE_DROP = 1, FINE_HAPPY_DROP = 5;
  let visit = null;
  function newVisit(mapId, population, now) {
    return { mapId: mapId, population: population, startedAt: now, seats: new Map(), lastRoute: new Map(), pendingTransfer: new Map(),
      arrived: new Map(), walkSeen: new Map(),
      departures: new Map(), dwell: new WeakMap(), quick: {}, run: 0, clockSince: null, laps: new WeakMap(), timetable: null,
      net: null, base: null, fineChecked: false, happy: null };
  }
  function pageEnv() {
    let happy = null;
    try {
      const H = window.GoodServiceHappiness;
      if (H && H.available()) { const st = H.state(); if (st && st.share !== null) happy = 100 - st.share; }
    } catch (err) {}
    return { mapId: currentMapId(), course: !(typeof isFreePlay === "function" && isFreePlay()),
      now: gameClockMs() / 1000 / PAD_SECONDS_PER_MIN, routes: simulatedRoutes(), waiting: WAITING_TRAVELERS,
      walking: WALKING_TRAVELERS, population: WAITING_TRAVELERS, timetable: TIMETABLE_CHANGES.count, stopsOn: stopsOn, fMax: fMax, happy: happy,
      boardsAt: busBoardsAt,
      ownerOf: function(bs) { const r = routes.find(function(x) { return (x.busStates || []).indexOf(bs) >= 0; }); return r ? r.id : null; } };
  }
  function remember(map, key, value, cap) {
    map.delete(key); map.set(key, value);
    if (map.size > cap) map.delete(map.keys().next().value);
  }
  function transfer(v, t) {
    unlock("CHANGE_HERE");
    if (t.wait < DOOR_MIN) unlock("HOLD_THE_DOOR");
    if (t.wait < QUICK_MIN) {
      v.quick[t.from + ">" + t.to] = true;
      if (v.quick[t.to + ">" + t.from]) unlock("TWO_WAY_STREET");
    }
    v.run = t.missed ? 0 : v.run + 1;
    if (v.run >= RUN) unlock("NOBODY_LEFT_BEHIND");
  }
  function live(env) {
    if (OFF) return;
    const e = env || pageEnv();
    if (!e || e.mapId == null) return;
    if (!visit || visit.mapId !== e.mapId || visit.population !== e.population) visit = newVisit(e.mapId, e.population, e.now);
    const v = visit, m = e.now;
    if (v.timetable !== e.timetable) { v.timetable = e.timetable; v.laps = new WeakMap(); v.clockSince = null; }
    v.happy = e.happy;
    // Passengers changing buses: seen waiting or walking with transferSince
    // (the seat they take holds a copy without it, so it is kept by id).
    // Their wait is timed from reaching the connecting stop: first seen
    // waiting there, or else last seen walking to it.
    for (const stop in e.waiting) for (const t of e.waiting[stop] || []) {
      if (!t || !Number.isFinite(t.transferSince)) continue;
      if (!v.pendingTransfer.has(t.id)) remember(v.pendingTransfer, t.id, t.transferSince, 5000);
      if (!v.arrived.has(t.id)) remember(v.arrived, t.id, m, 5000);
    }
    for (const w of e.walking || []) { const t = w && w.traveler;
      if (!t || !Number.isFinite(t.transferSince)) continue;
      if (!v.pendingTransfer.has(t.id)) remember(v.pendingTransfer, t.id, t.transferSince, 5000);
      v.arrived.delete(t.id); remember(v.walkSeen, t.id, m, 5000); }
    const seats = new Map();
    let onBoard = 0, buses = 0, onTime = 0;
    for (const r of e.routes || []) {
      // A bus retiring or moving between routes is listed under a temporary
      // id (simulatedRoutes()). It serves its home route, or the route it is
      // joining (which it boards for); a retiring one boards nobody.
      const stops = e.stopsOn(r.route);
      let f = null; try { f = e.fMax(r.route, r.buses); } catch (err) {}
      const lapMin = f > 0 && r.buses > 0 ? 60 * r.buses / f : null;
      (r.busStates || []).forEach(function(bs) {
        let service = r.id;
        if (r.retiring) service = r.homeRouteId != null ? r.homeRouteId : r.id;
        else if (r.transition) { const o = e.ownerOf && e.ownerOf(bs); if (o != null) service = o; }
        let riders = 0;
        for (const t of bs.seatTraveler || []) {
          if (!t) continue;
          riders++; seats.set(t.id, bs);
          // Boarded since the last frame: not seated then, or seated in
          // another bus (a change at one stop can take a single frame). The
          // same bus, retiring or moving between routes, is listed under a
          // temporary route id (simulatedRoutes()): its riders have not
          // changed buses (review of #567). Nobody boards such a bus.
          const before = v.seats.get(t.id);
          if (before === undefined || before !== bs) {
            const at = v.arrived.has(t.id) ? v.arrived.get(t.id) : v.walkSeen.get(t.id);
            v.pendingTransfer.delete(t.id); v.arrived.delete(t.id); v.walkSeen.delete(t.id);
            const from = v.lastRoute.get(t.id);
            // A rider boarding another route than the one it last rode has
            // changed buses. Its wait runs from reaching the stop; one never
            // seen there or walking boarded the frame it arrived.
            if (from !== undefined && from !== service) {
              const sinceMin = Number.isFinite(at) ? at : m, stop = bs.dwellStopNid || null;
              const missed = (v.departures.get(service + "|" + stop) || []).filter(function(x) { return x > sinceMin + 1e-6 && x < m - 1e-6; }).length;
              transfer(v, { from: from, to: service, wait: m - sinceMin, missed: missed });
            }
            remember(v.lastRoute, t.id, service, 5000);
          }
        }
        onBoard += riders;
        if (!r.retiring) {
          buses++;
          const d = bs.lastRegisteredDelay;
          if (Number.isFinite(d) && Math.round(d) === 0) onTime++;
        }
        // Departures: a bus that was dwelling and now is not.
        const dwelt = v.dwell.get(bs), was = dwelt ? dwelt.stop : null;
        if (was && !bs.dwelling) {
          // Only a departure that could have taken the passenger is one they
          // missed: not a retiring bus's, nor a joining bus's where it only
          // lets riders off (busBoardsAt, read while it dwelt; review of #567).
          if (dwelt.boards) {
            const k = service + "|" + was, list = v.departures.get(k) || [];
            list.push(m); while (list.length > 20) list.shift();
            v.departures.set(k, list);
          }
          // You Had One Job: an empty lap, from one departure to the next from
          // the same stop, begun with someone waiting on the route, a few
          // minutes into the map.
          // A stop passed twice a lap does not end it: a lap lasts its timetable cycle.
          const lap = v.laps.get(bs);
          const done = lap && lap.stop === was && lapMin && m - lap.at >= lapMin - 1e-6;
          if (done && riders === 0) unlock("YOU_HAD_ONE_JOB");
          if (!lap || done) {
            const someone = !r.retiring && riders === 0 && m - v.startedAt >= JOB_WARMUP_MIN &&
              stops.some(function(s) { return (e.waiting[s] || []).length > 0; });
            if (someone) v.laps.set(bs, { stop: was, at: m }); else v.laps.delete(bs);
          }
        }
        if (riders > 0) v.laps.delete(bs);
        v.dwell.set(bs, bs.dwelling && bs.dwellStopNid ? { stop: bs.dwellStopNid,
          boards: !r.retiring && (!r.transition || !e.boardsAt || !!e.boardsAt(bs, bs.dwellStopNid)) } : null);
      });
    }
    v.seats = seats;
    if (onBoard >= CROWD) unlock("STANDING_ROOM_ONLY");
    // Like Clockwork: every bus left its last stop on time (to the minute),
    // for five minutes running, with four or more buses.
    if (buses >= CLOCK_BUSES && onTime === buses) {
      if (v.clockSince === null) v.clockSince = m;
      else if (m - v.clockSince >= CLOCK_MIN) unlock("LIKE_CLOCKWORK");
    } else v.clockSince = null;
    fineCheck(v, m);
  }
  // This Is Fine (DECISIONS.md 2026-12-25, "The This Is Fine achievement's
  // rule"): the score panel reports each network's final result
  // (networkScored); live() reads the happiness and the clock.
  // info: {mapId, course, now (simulated minutes), sig (the network), percent
  // (the score as shown, or null), covers (it reaches every place), pending
  // (true: the panel's report at the edit itself, before its score)}.
  function networkScored(info) {
    if (OFF || !info || !info.course || !visit || visit.mapId !== info.mapId) return;
    const v = visit, m = info.now;
    if (v.net && v.net.sig === info.sig) {   // the same network again: a redraw, or its final score
      if (!info.pending && !v.net.final) {
        v.net.pct = Number.isFinite(info.percent) ? info.percent : null;
        v.net.covers = !!info.covers;
        v.net.final = true;
      }
      return;
    }
    // An edit. The network it replaces is the baseline if it stood long
    // enough; a quick run of edits keeps the baseline from before them.
    if (v.net && m - v.net.since >= FINE_STOOD_MIN) {
      v.base = v.net.pct !== null && v.net.pct < SILVER && v.net.covers && Number.isFinite(v.happy) && v.happy < HAPPY_LINE
        ? { pct: v.net.pct, happy: v.happy } : null;
    }
    v.net = { sig: info.sig, since: m, pct: !info.pending && Number.isFinite(info.percent) ? info.percent : null, covers: !info.pending && !!info.covers,
      final: !info.pending, happyAt: undefined };
    v.fineChecked = false;
  }
  function fineCheck(v, m) {
    if (!v.net || v.fineChecked || !v.base || m - v.net.since < FINE_WAIT_MIN) return;
    const n = v.net, b = v.base;
    // Happiness is read at the 10 minutes; a score still being worked out
    // then gives its verdict when it arrives (review of #567).
    if (n.happyAt === undefined) n.happyAt = v.happy;
    if (!n.final) return;
    v.fineChecked = true;
    const h = n.happyAt;
    if (n.covers && n.pct !== null && Number.isFinite(h) &&
        n.pct <= b.pct - FINE_SCORE_DROP && h <= b.happy - FINE_HAPPY_DROP && h < HAPPY_LINE) unlock("THIS_IS_FINE");
  }

  const api = {
    LIST: LIST,
    live: live,
    networkScored: networkScored,
    scored: scored,
    shape: shape,
    unlock: unlock,
    earned: function() { return Object.keys(read().earned); },
    has: function(id) { return !!read().earned[id]; },
    checkProgress: checkProgress,
    // Refused by Steam so far in this session, waiting to be tried again.
    pending: function() { return Object.keys(pending); },
  };
  window.GoodServiceAchievements = api;
  if (OFF) return;
  const progress = window.GoodServiceProgress;
  if (progress) { after(progress, "recordScore"); after(progress.free, "record"); }
  // At start: the bridge may be defined after this file runs, so wait for
  // the page to load, then hand every earned one over and read progress.
  function start() {
    Object.keys(read().earned).forEach(function(id) { if (IDS[id]) toSteam(id); });
    try { checkProgress(); } catch (err) {}
  }
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start);
})();
