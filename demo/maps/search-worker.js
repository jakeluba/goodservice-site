/* The timetable search in a Web Worker (DECISIONS.md 2026-12-13, "The
   search in a worker"; study: docs/measurements/search-worker/STUDY.md).
   Off unless the page is opened with ?searchworker=1 (remembered until
   ?searchworker=0).

   The worker runs the page's own search, not a copy: its source is built
   here, once, from the text of the very functions the page calls
   (Function.prototype.toString), the page's constant values, and the level
   data. MANIFEST names them; tools/check-search-worker.cjs walks the game's
   script from the search's entry points and fails if MANIFEST misses a name
   the search reaches, or lists one it no longer reaches. A name missing at
   runtime is an error in the worker, and the search then runs in place.

   Only two names are the worker's own (the seams): computeScoreToken, the
   job's token, and installPreviewTimetable, which posts the preview timetable
   for the page to install with its own function.

   runTimetableSearchLadder is wrapped: an edit's search (a token, no `only`)
   runs in the worker; the witness replay (`only`) and offline calls (no
   token) run in place as before. The worker sends back each route's anchor,
   offset and layover split; the page rebuilds the rooted routes with
   rerootRouteForAnchor, the function the search itself used, and
   computeScore carries on unchanged. A newer edit terminates the worker (a
   warm spare takes the next job). Where no worker can be made or one fails
   (no Worker, a page that forbids blob workers, an error inside), the search
   runs in place, from the same untouched contexts. */
(function() {
  "use strict";
  // ?searchworker=1 turns it on and is remembered (as ?dev=1 is), ?searchworker=0
  // turns it off again, so the app builds can be tried with it.
  const KEY = "goodService.searchWorker";
  let enabled = false;
  try {
    const asked = new URLSearchParams(location.search).get("searchworker");
    try { if (asked === "1") localStorage.setItem(KEY, "1"); if (asked === "0") localStorage.removeItem(KEY); } catch (e) {}
    let stored = null; try { stored = localStorage.getItem(KEY); } catch (e) {}
    enabled = asked === "1" || (asked !== "0" && stored === "1");
  } catch (e) { enabled = false; }
  // ---- MANIFEST (checked by tools/check-search-worker.cjs) --------------
  // functions: their text. constants: their values (JSON-like, Infinity and
  // NaN allowed). caches: pure memos, each a fresh one of the page's kind
  // (WeakMap, or Map for one keyed by numbers). derived: a
  // constant whose value is made by calling a manifest function. data: level
  // data, sent once per map. live: switches, sent with every job. own: the
  // worker's own state, with its starting value. externals: window properties
  // the text mentions (privateCarTraffic: buildRoutePath only, guarded; absent
  // in the worker, which never builds a gridPath).
  const MANIFEST = /*MANIFEST*/{
    "functions": ["runTimetableSearchLadder", "optimizeOffsets", "optimizeOffsetsFromSeed", "maybeYield",
      "evaluateSolution", "evaluateSolutionScore", "makeContext", "ladderBoundFraction", "comparePhaseContextKeys",
      "travelTimeObjective", "neutralEventActionFlow", "neutralSourceEventFlow", "passengerEventFlows",
      "loadsFromEventActionFlow", "capacityExcessPassengers", "scoreTimetableState", "fMax", "phaseContextKey", "stopsOn",
      "physicalMinRoundTrip", "frequencyFeasible", "legalLayoverFractions", "platformSchedulePenalty", "parsedDemandByDestination",
      "buildEventGraphBasis", "eventPolicyForDestination", "originEventIntervals", "platformPassengerDelayMinutes", "cumTime", "mod",
      "edgeIndicesBetween", "roundTripTime", "tripSegmentKeysBetween", "eventValuesForDestination", "reachableOptimalActions",
      "rerootRouteForAnchor", "numericTie", "phasePeriodForFrequency", "travelTimeScore", "coarseOffsetGrid", "fineOffsetWindow",
      "refinementOffsetCandidates", "layoverMinutes", "minimumLayover", "minuteScheduleFrequency", "minuteGridLayoverSplits",
      "totalLayoverMinutes", "dispatchTimesAtStop", "eventDwellTime", "platformReversalProbability", "buildDepartureEvents",
      "platformServiceDelays", "rideOptionsFor", "transferCost", "optimalActionsAtEvent", "platformFinalAlightFlow",
      "propagatedPlatformEventDelays", "platformDelayFromEventFlows", "yieldToEventLoop", "yieldSearchChunk", "makeSearchYield",
      "positionsFromTiles", "chooseScoringAnchor", "lazyRouteField", "buildRoutePath", "chooseDisplayDwellPoint",
      "minimumPrimaryExtraLayover", "secondAnchorFor", "scheduledDepartureTime", "dispatchTimes", "layoverAtStop",
      "sameBusRoundTripForEvent", "normalTailProbability", "eventRideTime", "departureTime", "walkingMinutesBetweenStops", "exactExp",
      "transferActionOf", "cellAt", "isLaneChangeHop", "cellCenter", "buildTurnSamples", "withLaneShifts", "laneShiftGroups", "laneShiftTurn", "buildJunctionMovements",
      "giveWayMainRoadCheckCells", "sameTile", "sameBusRoundTripMinutes", "roundedDispatchMinutes", "rideTime", "routeRootStop",
      "directionBitForDelta", "movementBitFor", "project", "routeConnectionAt", "approachSideFromPosition", "tileKey", "connectionTurn",
      "scheduledArrivalTime", "fastTransferStart", "balancedLegalLayoverFraction", "fastStartPaths", "fastStartCompile",
      "fastStartObjective", "fastStartAvgTransferPenalty", "fastStartNeutralRide"],
    "constants": ["LADDER_START_SHARES", "SEARCH_CANCELLED", "BUS_CAPACITY", "OFFSET_COARSE_THRESHOLD", "BASE_DWELL", "DWELL_MARGIN",
      "TRANSFER_PENALTY", "SEARCH_YIELD_BUDGET_MS", "LAYOVER_RATIO", "PLATFORM_ARRIVAL_UNCERTAINTY", "PLATFORM_REVERSAL_MIN_PROB",
      "TRANSFER_COMFORT", "TRANSFER_MISS_A", "TRANSFER_MISS_B", "CITY_STOP_DEPARTURE_DELAY", "TILES_PER_SIM_MINUTE", "CONTROL_GIVE_WAY",
      "CITY_GIVE_WAY_DELAY", "CONTROL_SIGNAL_1", "CONTROL_SIGNAL_2", "CITY_SIGNAL_DELAY", "CITY_ROAD_TURN_DELAY",
      "CITY_STOP_APPROACH_DELAY", "TILE", "CONTROL_LINE_FORWARD_TILES", "TRAFFIC_LIGHT_LINE_FORWARD_TILES", "WALK_TILES_PER_MINUTE",
      "MAX_SPEED", "PAD_SECONDS_PER_MIN", "TURN_TANGENT_DIST", "LANE_SHIFT_TILES", "CONTROL_NONE", "CONTROL_MAIN", "DIR_DELTA", "MOVEMENT_BITS",
      "DIR_NORTH", "DIR_EAST", "DIR_SOUTH", "DIR_WEST", "FAST_START_PLATFORM_WEIGHT", "FAST_START_MAX_SWEEPS"],
    "caches": ["PARSED_DEMAND_CACHE", "ROUTE_ROOT_STOP_CACHE", "F_MAX_CACHE", "FAST_START_PENALTY_CACHE"],
    "derived": {"SEARCH_YIELD": "makeSearchYield"},
    "data": ["ALL_STOPS", "DEMAND", "GRAPH", "STOP_TILE_TO_NAME", "GRID_NODES", "CITY_TILES", "LANE_CHANGE_NEIGHBORS",
      "LANE_CHANGE_SOURCES", "TRAFFIC_LIGHT_TILE_PHASE", "GIVE_WAY_RULES", "JUNCTION_CONNECTION_INDEX"],
    "live": ["TRANSFER_COST_T2"],
    "own": {"computeScoreToken": 0, "TIMETABLE_SEARCH_PROGRESS": null, "routeDrawSearchesInProgress": 0, "searchLastYieldAt": 0},
    "seams": ["computeScoreToken", "installPreviewTimetable"],
    "externals": ["window.privateCarTraffic"]
  }/*END MANIFEST*/;

  const ORIGINAL = typeof runTimetableSearchLadder === "function" ? runTimetableSearchLadder : null;
  // Read a page global by name (top-level let/const are not window properties).
  function pageValue(name) { return (0, eval)(name); }
  // A plain object of any realm (the headless harness runs the game in a vm).
  function plainObject(v) {
    const p = Object.getPrototypeOf(v);
    return Object.prototype.toString.call(v) === "[object Object]" && p !== null && Object.getPrototypeOf(p) === null && typeof p.hasOwnProperty === "function";
  }
  // A constant as source text. Throws on anything not plain data.
  function literal(v) {
    if (v === null) return "null";
    if (v === undefined) return "undefined";
    if (typeof v === "number") return Object.is(v, -0) ? "-0" : String(v);
    if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(literal).join(",") + "]";
    if (typeof v === "object" && plainObject(v))
      return "{" + Object.keys(v).map(function(k) { return JSON.stringify(k) + ":" + literal(v[k]); }).join(",") + "}";
    throw new Error("search worker: constant is not plain data");
  }
  // A memo as source text: empty, of the page's kind. The search's memos
  // hold nothing a job could not recompute, so the worker starts its own.
  function emptyMemo(v) {
    const tag = Object.prototype.toString.call(v);
    if (tag === "[object WeakMap]") return "new WeakMap()";
    if (tag === "[object Map]") return "new Map()";
    throw new Error("search worker: cache is neither a WeakMap nor a Map");
  }

  // ---- The worker's source ----------------------------------------------
  // The seams and the message loop are the only worker-own code: no scoring.
  function workerMain() {
    function snap(contexts) {
      return contexts.map(function(rc) { return { anchor1: rc.route.anchor1, offset: rc.offset, layoverFraction: rc.layoverFraction }; });
    }
    self.__installPreview = function(contexts, evaluation, token) {
      if (token !== computeScoreToken) return;
      self.postMessage({ type: "preview", token: token, state: snap(contexts), score: evaluation && evaluation.avgTravelTime });
    };
    // Timetables scored in the worker (tools/score-fingerprint.cjs --worker
    // adds them to the page's own count).
    let scored = 0;
    const score = travelTimeScore;
    travelTimeScore = function() { scored++; return score.apply(this, arguments); };
    function plain(res) {
      const out = {};
      if (res && typeof res === "object") for (const k in res) { const v = res[k]; if (v === null || typeof v !== "object" && typeof v !== "function") out[k] = v; }
      return res ? out : res;
    }
    self.onmessage = async function(e) {
      const m = e.data;
      if (m.type === "data") { self.__setData(m.values); return; }
      if (m.type !== "job") return;
      let timer = null;
      try {
        self.__setData(m.live);
        computeScoreToken = m.token; scored = 0;
        const routes = m.routes;
        const active = m.active.map(function(a) { return { route: routes[a.r], buses: a.buses }; });
        const contexts = m.contexts.map(function(c) {
          return { route: routes[c.r], buses: c.buses, frequency: c.frequency, offset: c.offset, layoverFraction: c.layoverFraction };
        });
        const starts = m.starts.map(function(s) { return s.map(function(i) { return contexts[i]; }); });
        const progress = Object.assign({}, m.progress);
        let last = "", lastAt = 0;
        // Sent when it changed, and at least once a second (the page's watchdog).
        const send = function() {
          const p = { states: progress.states, preview: progress.preview, kept: progress.kept, bound: progress.bound, stage: progress.stage,
            ordersTotal: progress.ordersTotal, ordersDone: progress.ordersDone };
          const s = JSON.stringify(p), now = Date.now();
          if (s !== last || now - lastAt >= 1000) { last = s; lastAt = now; self.postMessage({ type: "progress", token: m.token, progress: p }); }
        };
        timer = setInterval(send, 100);
        const res = await runTimetableSearchLadder(active, contexts, starts, progress, new Map(), m.networkSig, m.token);
        clearInterval(timer); send();
        self.postMessage({ type: "done", token: m.token, result: plain(res), state: snap(contexts), scored: scored });
      } catch (err) {
        if (timer !== null) clearInterval(timer);
        self.postMessage({ type: "error", token: m.token, error: String(err && err.stack || err) });
      }
    };
  }
  let source = null;
  function buildSource() {
    if (source !== null) return source;
    const M = MANIFEST, parts = ["var window = self;"];
    const lets = M.data.concat(M.live);
    parts.push("let " + lets.join(", ") + ";");
    Object.keys(M.own).forEach(function(n) { parts.push("let " + n + " = " + literal(M.own[n]) + ";"); });
    M.constants.forEach(function(n) { parts.push("const " + n + " = " + literal(pageValue(n)) + ";"); });
    M.caches.forEach(function(n) { parts.push("const " + n + " = " + emptyMemo(pageValue(n)) + ";"); });
    M.functions.forEach(function(n) {
      const f = n === "runTimetableSearchLadder" ? ORIGINAL : pageValue(n);
      if (typeof f !== "function") throw new Error("search worker: " + n + " is not a function");
      parts.push(Function.prototype.toString.call(f));
    });
    Object.keys(M.derived).forEach(function(n) { parts.push("const " + n + " = " + M.derived[n] + "();"); });
    parts.push("async function installPreviewTimetable(active, contexts, evaluation, networkSig, token) { self.__installPreview(contexts, evaluation, token); }");
    parts.push("self.__setData = function(d) {\n" + lets.map(function(n) { return "  if (" + JSON.stringify(n) + " in d) " + n + " = d[" + JSON.stringify(n) + "];"; }).join("\n") + "\n};");
    parts.push("(" + workerMain.toString() + ")();");
    return source = parts.join("\n");
  }

  // ---- Workers: the one running a job, and a warm spare -------------------
  let usable = enabled && !!ORIGINAL && typeof Worker === "function" && typeof Blob === "function" &&
    typeof URL !== "undefined" && !!URL.createObjectURL;
  let url = null, spare = null, busy = null, idleTimer = null;
  const IDLE_MS = 60000, SILENT_MS = 15000;
  const stats = { jobs: 0, done: 0, inPlace: 0, cancelled: 0, errors: [], starts: 0, scored: 0 };
  // Off for the rest of the session. A job in flight, whichever worker failed
  // (the spare can fail first), reruns in place.
  function disable(why) {
    if (usable) console.warn("search worker off, searching in place:", why);
    usable = false; stats.errors.push(String(why));
    const job = busy && busy.w.job;
    [spare, busy && busy.w].forEach(function(w) { if (w) try { w.worker.terminate(); } catch (e) {} });
    spare = null;
    if (job) job.fallBack();
  }
  function makeWorker() {
    if (!url) url = URL.createObjectURL(new Blob([buildSource()], { type: "text/javascript" }));
    const w = { worker: new Worker(url), dataFor: null, job: null };
    stats.starts++;
    w.worker.onmessage = function(e) { if (w.job) w.job.onMessage(e.data); };
    // A worker that cannot start (a page that forbids blob workers) or breaks.
    w.worker.onerror = function(e) { if (e && e.preventDefault) e.preventDefault(); disable(e && e.message || "worker error"); };
    return w;
  }
  function sendData(w) {
    const values = {};
    MANIFEST.data.forEach(function(n) { values[n] = pageValue(n); });
    w.worker.postMessage({ type: "data", values: values });
    w.dataFor = GRAPH;
  }
  // The worker for a job. One whose level data cannot be sent is terminated
  // here: nothing else holds it any more (review of #442).
  function take() {
    let w = spare; spare = null;
    if (!w) w = makeWorker();
    try { if (w.dataFor !== GRAPH) sendData(w); }
    catch (e) { try { w.worker.terminate(); } catch (e2) {} throw e; }
    return w;
  }
  function warmSpare() {
    if (!usable || spare) return;
    try { spare = makeWorker(); sendData(spare); } catch (e) { disable(e && e.message || e); }
  }
  function armIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function() { if (!busy && spare) { spare.worker.terminate(); spare = null; } }, IDLE_MS);
  }
  function routeForWorker(route) {
    const out = {};
    for (const k in route) if (k !== "gridPath") out[k] = route[k];
    return out;
  }

  // Drops the running job at once: its computeScore call gets a failed result
  // and, its token being stale by then, reports "superseded".
  function cancelBusy() {
    if (!busy) return;
    const old = busy; busy = null; stats.cancelled++;
    try { old.w.worker.terminate(); } catch (e) {}
    old.cancel();
  }
  // The score token moves on (computeScore starts, even one that returns
  // early: fleet incomplete, places missing), or the network on screen is no
  // longer the job's without a new computeScore (an edit back to a network
  // whose score is cached, a level change): the job's result can no longer be
  // used, so the worker stops. In the second case the token is moved on here,
  // so the job's computeScore ends as superseded, as after any newer edit.
  function jobStillWanted() {
    if (!busy) return true;
    let sig = null;
    try { sig = activeNetworkSignature(routes.filter(function(r) { return r.buses > 0; })); } catch (e) { return true; }
    return sig === busy.networkSig && currentLevelIndex === busy.level;
  }
  function wrapScoreEntries() {
    const compute = computeScore, controls = renderControls;
    computeScore = function() { cancelBusy(); return compute.apply(this, arguments); };
    renderControls = function() {
      if (!jobStillWanted()) { computeScoreToken++; cancelBusy(); }
      return controls.apply(this, arguments);
    };
  }

  function proxy(active, contexts, starts, progress, scoreCache, networkSig, myToken, only, demand) {
    const args = arguments;
    // An unfinished network's search (its own demand) runs in place.
    if (!usable || demand || (only !== undefined && only !== null) || myToken === null) {
      if (usable) stats.inPlace++;
      return ORIGINAL.apply(this, args);
    }
    // A newer edit: the running search is dropped at once.
    cancelBusy();
    let w;
    const orig = contexts.map(function(rc) { return rc.route; });
    const routeList = [], indexOf = new Map();
    const ref = function(route) { if (!indexOf.has(route)) { indexOf.set(route, routeList.length); routeList.push(routeForWorker(route)); } return indexOf.get(route); };
    let job;
    try {
      w = take();
      job = {
        type: "job", token: myToken, networkSig: networkSig,
        live: MANIFEST.live.reduce(function(o, n) { o[n] = pageValue(n); return o; }, {}),
        active: active.map(function(r) { return { r: ref(r.route), buses: r.buses }; }),
        contexts: contexts.map(function(rc) { return { r: ref(rc.route), buses: rc.buses, frequency: rc.frequency, offset: rc.offset, layoverFraction: rc.layoverFraction }; }),
        starts: starts.map(function(s) { return s.map(function(rc) { return contexts.indexOf(rc); }); }),
        progress: { states: progress.states || 0, preview: progress.preview, started: progress.started, signature: progress.signature },
        routes: routeList
      };
    } catch (e) {
      disable(e && e.message || e);
      return ORIGINAL.apply(this, args);
    }
    stats.jobs++;
    const rooted = function(state) {
      return contexts.map(function(rc, i) {
        return { route: rerootRouteForAnchor(orig[i], state[i].anchor1), buses: rc.buses, frequency: rc.frequency,
          offset: state[i].offset, layoverFraction: state[i].layoverFraction };
      });
    };
    return new Promise(function(resolve) {
      const entry = { w: w, resolve: resolve, networkSig: networkSig, level: currentLevelIndex };
      busy = entry;
      let settled = false;
      const finish = function(value) { clearInterval(watchdog); if (settled) return; settled = true; if (busy === entry) busy = null; w.job = null; resolve(value); };
      // A worker that goes silent (it died without an error event) is given up.
      // A late tick means the page itself was blocked or hidden: start counting again.
      let heardAt = Date.now(), tickAt = heardAt;
      const watchdog = setInterval(function() {
        const now = Date.now();
        if (settled) { clearInterval(watchdog); return; }
        if (now - tickAt > 5000) heardAt = now;
        tickAt = now;
        if (now - heardAt > SILENT_MS) disable("search worker silent for " + SILENT_MS / 1000 + " s");
      }, 1000);
      entry.cancel = function() { finish({ ok: false, reason: "cancelled" }); };
      w.job = {
        fallBack: function() { clearInterval(watchdog); if (settled) return; settled = true; if (busy === entry) busy = null; w.job = null; resolve(ORIGINAL(active, contexts, starts, progress, scoreCache, networkSig, myToken)); },
        onMessage: async function(m) {
          if (m.token !== myToken || settled) return;
          heardAt = Date.now();
          if (m.type === "progress") { Object.assign(progress, m.progress); return; }
          if (m.type === "preview") {
            const copy = rooted(m.state);
            const ev = evaluateSolution(ALL_STOPS, copy, DEMAND, GRAPH.places);
            if (ev && ev.ok) await installPreviewTimetable(active, copy, ev, networkSig, myToken);
            return;
          }
          if (m.type === "error") { disable(m.error); return; }
          if (m.type === "done") {
            const back = rooted(m.state);
            contexts.forEach(function(rc, i) { rc.route = back[i].route; rc.offset = back[i].offset; rc.layoverFraction = back[i].layoverFraction; });
            stats.scored += m.scored || 0; stats.done++;
            finish(m.result);
            spare = spare || w; if (spare !== w) w.worker.terminate();
            armIdle();
          }
        }
      };
      // A job that cannot be sent (a DataCloneError, thrown here before the
      // worker sees anything) reruns in place while this promise is pending.
      try { w.worker.postMessage(job); } catch (e) { disable(e && e.message || e); return; }
      // The spare for the next edit, made while this one searches.
      setTimeout(warmSpare, 0);
    });
  }
  if (usable) {
    try { buildSource(); runTimetableSearchLadder = proxy; wrapScoreEntries(); }
    catch (e) { disable(e && e.message || e); }
  }
  window.GoodServiceSearchWorker = {
    active: function() { return usable; },
    busy: function() { return !!busy; },
    stats: stats,
    source: function() { return buildSource(); },
    manifest: MANIFEST
  };
})();
