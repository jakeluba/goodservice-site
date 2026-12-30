/* The simulation is saved too (owner, 2026-12-28: "the map reload shouldn't
   help the player to win, by clearing what's messed up"; "Build the full
   save"; DECISIONS.md 2026-12-29). With the network (maps/network-keep.js),
   a map opened again by a reload, a crash or, in free play, the menu comes
   back as it was: the clock, the buses where they were with their riders,
   the waiting and walking passengers, the cars, and the happiness meter
   with everything it has judged.

   - The page streams the simulation's copy (maps/sim-replica.js) to a worker
     of its own (maps/sim-save-worker.js), which writes it to IndexedDB about
     once a minute and when the page is hidden or closed. A crash loses at
     most the last minute of the city; the network is kept every second.
     The simulation in the page: a copy of what changed each second, made
     here (12 ms on 16501). The simulation in its worker (maps/sim-worker-page.js):
     the copies that worker sends the page anyway, passed on.
   - With each copy, the meta: the map, the network with its route ids, the
     meter's state (GoodServiceHappiness.saveState) and a stamp of the game's
     code. A save of other code (an update) is not put back.
   - When the page starts on a map whose network the keeper put back, and the
     save is of that map with that same network and code, the restore entry
     puts the simulation back (maps/sim-restore.js; in the worker when the
     simulation runs there) and the meter takes its state.
   - Keys are the keeper's (keyFor): one for the course, one each free map.
     Reset progress forgets the course's (the keeper's forget).
   Display and simulation state only: nothing here feeds scoring. */
(function () {
  "use strict";
  const COPY_MS = 1000;
  const S = window.GoodServiceSimRestore, K = window.GoodServiceNetworkKeep;
  if (!S || !K || typeof Worker !== "function" || !window.indexedDB || typeof CompressionStream !== "function") return;

  // The game's code: its scripts' addresses (versioned) and inline text,
  // but no map's data: the course's stand-ins differ from load to load. The
  // map's own data file goes in the stamp of its save (stampFor).
  const MAP_FILE = /(^|\/)map-(\d+)\.js(\?|$)/;
  const STAMP = (function () {
    let h = 2166136261;
    const add = function (s) { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
    try { Array.from(document.scripts).forEach(function (sc) { const src = sc.getAttribute("src"); if (src && MAP_FILE.test(src)) return; add(src || sc.textContent); }); } catch (e) {}
    add(String(S.VERSION));
    return (h >>> 0).toString(16);
  })();
  function stampFor(lv) {
    const file = Array.from(document.scripts).map(function (sc) { return sc.getAttribute("src") || ""; })
      .find(function (src) { const m = MAP_FILE.exec(src); return m && m[2] === String(lv.mapId); });
    return STAMP + "|" + (file || "?");
  }

  function level() { try { return sessionLevelPicks[currentLevelIndex]; } catch (e) { return null; } }
  function keyNow() { const lv = level(); return lv && lv.mapId != null ? K.keyFor(lv) : null; }

  let worker = null;
  try { worker = new Worker("maps/sim-save-worker.js?v=save-20261229a"); } catch (e) { return; }
  const status = window.__simSaveStatus = { restore: null, written: 0, skipped: [], last: null, stream: null };
  worker.onmessage = function (e) {
    const m = e.data;
    if (m.t === "written") { status.written++; status.last = m; }
    else if (m.t === "skipped") { status.skipped.push(m.why); if (status.skipped.length > 20) status.skipped.shift(); }
  };

  let workerResult = null;   // waiting for the worker's restore (maybeRestore)
  let streamKey = null, pageWriter = null, fromWorker = false, stopped = false, ticking = false, lastNetwork = null, editTimer = null;
  function meta() {
    const lv = level();
    return { version: S.VERSION, key: streamKey, mapId: String(lv.mapId), network: S.networkOf(routes), stamp: stampFor(lv),
      meter: window.GoodServiceHappiness && window.GoodServiceHappiness.saveState ? window.GoodServiceHappiness.saveState() : null,
      clock: simulationTimeMs };
  }
  function netSig() { try { return JSON.stringify(S.networkOf(routes)); } catch (e) { return null; } }
  function begin(k, worker_) {
    // The network now: a change from it, even before the first tick, is saved soon.
    streamKey = k; fromWorker = !!worker_; lastNetwork = netSig();
    pageWriter = fromWorker ? null : GoodServiceSimReplica.createWriter(simulationReplicaRoots, simulationSharedRoots, simulationSharedKey);
    status.stream = fromWorker ? "worker" : "page";
    worker.postMessage({ t: "begin", key: k });
  }
  // A copy of what changed, made here (the simulation in the page).
  function pageCopy() {
    if (!pageWriter) return;
    if (typeof flushSimulationStep === "function") flushSimulationStep();   // never half a step
    worker.postMessage({ t: "copy", diff: pageWriter.diff() });
  }
  function tick() {
    if (stopped || !streamKey || !ticking) return;
    const k = keyNow();
    if (k !== streamKey) { if (!k) return; begin(k, false); }   // another map opened in this page
    if (window.SIMULATION_REMOTE && !fromWorker) return;         // the worker's copies take over at their first
    if (!window.SIMULATION_REMOTE && fromWorker) begin(streamKey, false);   // the page took the simulation back
    pageCopy();
    let m = null;
    try { m = meta(); worker.postMessage({ t: "meta", meta: m }); } catch (e) {}
    // A network changed is saved soon, not in up to a minute: else an edit
    // and a reload would bring a fresh city, which a save is to stop. After a
    // second and a half, so that the simulation's worker has it too.
    const sig = m ? JSON.stringify(m.network) : null;
    if (sig !== lastNetwork) {
      if (lastNetwork !== null) { clearTimeout(editTimer); editTimer = setTimeout(flush, 1500); }
      lastNetwork = sig;
    }
  }
  function flush() {
    if (stopped || !streamKey || !ticking) return;
    tick();
    worker.postMessage({ t: "flush" });
  }

  // The simulation in its worker: each copy it sends the page (maps/sim-remote.js),
  // from the first, which is whole, so the stream starts there, before the
  // restore is decided. Nothing is written before the first meta, which
  // comes after it: a fresh city never replaces the save it is to take.
  function copied(diff) {
    if (stopped) return;
    if (!fromWorker || !streamKey) { const k = streamKey || keyNow(); if (!k) return; begin(k, true); }
    worker.postMessage({ t: "copy", diff: diff });
  }

  // On a map just opened with its network put back: the simulation saved
  // with it, if it is that network's.
  function maybeRestore(k) {
    if (!window.__networkKeepRestored) return Promise.resolve("no network put back");
    return S.get(k).then(function (rec) {
      if (!rec || !rec.meta) return "none";
      const m = rec.meta, lv = level();
      if (!lv || m.mapId !== String(lv.mapId)) return "another map";
      if (m.version !== S.VERSION || m.stamp !== stampFor(lv)) return "other code";
      if (!S.sameNetwork(m.network, S.networkOf(routes))) return "another network";
      // The entry: in the page it resolves when done; sent to the
      // simulation's worker it is done there, before its next copy.
      const done = S.restore(k);
      // The meter's records are on the saved clock: taken once this page's
      // clock is that one (the restore done here, or its copy back from the
      // worker), never against the fresh city's earlier clock.
      const meter = function () {
        if (m.meter && window.GoodServiceHappiness && window.GoodServiceHappiness.loadState && window.GoodServiceHappiness.loadState(m.meter))
          status.meter = window.GoodServiceHappiness.saveState();   // as loaded, for the checks
      };
      if (done !== undefined) return Promise.resolve(done).then(function (r) { if (r === "restored") meter(); return r; });
      // Sent to the simulation's worker: done when the page holds the copy
      // with its result, which the worker sends with it (maps/sim-remote.js),
      // not when the page's clock reaches the saved one, which a fresh city
      // near the save's start reaches at once (review of #633). Thirty
      // seconds at most.
      return new Promise(function (resolve) {
        const timer = setTimeout(function () { workerResult = null; resolve("sent to the worker, not back"); }, 30000);
        workerResult = function (r) {
          clearTimeout(timer); workerResult = null;
          if (r === "restored") { meter(); resolve("sent to the worker"); } else resolve(r);
        };
      });
    }).catch(function (err) { return "failed: " + (err && err.message || err); });
  }

  // The resume screen (maps/resume-screen.js): away once there is nothing to wait for.
  function screenAway(why) {
    if (window.GoodServiceResumeScreen) window.GoodServiceResumeScreen.hide(why);
    else window.__resumeScreenAway = why;   // decided before the screen's script ran: it does not show
  }
  // Early, before the page's load: no save of this map (or of other code) to put back.
  (function () {
    const k = keyNow(), lv = level();
    if (!window.__networkKeepPending || !k || !lv) return;
    S.get(k).then(function (rec) {
      const m = rec && rec.meta;
      if (!m || m.mapId !== String(lv.mapId) || m.version !== S.VERSION || m.stamp !== stampFor(lv)) screenAway("no save");
    }, function () { screenAway("no save"); });
  })();

  function start() {
    const k = keyNow();
    if (!k) { screenAway("no map"); return; }
    const go = function () {
      maybeRestore(k).then(function (r) {
        status.restore = r;
        screenAway(r);
        // For what is kept beside the city, as the followed bus (maps/bus-follow.js).
        try { window.dispatchEvent(new CustomEvent("goodservice-simrestored", { detail: r })); } catch (err) {}
        if (stopped) return;
        if (!streamKey) begin(k, !!window.SIMULATION_REMOTE);
        ticking = true;
        setInterval(tick, COPY_MS);
      });
    };
    // The simulation's worker, if it is starting, takes the restore: wait for it.
    const settled = function () { return !/^starting/.test(String(window.simWorkerStatus)); };
    if (settled()) { go(); return; }
    const onStatus = function () { if (!settled()) return; window.removeEventListener("goodservice-simworker", onStatus); go(); };
    window.addEventListener("goodservice-simworker", onStatus);
  }

  // Reset progress (the keeper's forget): the course's save goes.
  function forget(keepSaving) {
    const k = K.key;
    worker.postMessage({ t: "forget", key: k });
    if (!keepSaving) { stopped = true; return; }
    // No reload: the run's first map opens in this page, saved afresh.
    if (streamKey === k) setTimeout(function () { const n = keyNow(); if (n) begin(n, false); }, 0);
  }

  window.GoodServiceSimSave = { copied: copied, flush: flush, forget: forget, stamp: STAMP, status: status,
    restored: function (r) { if (workerResult) workerResult(r); } };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });
  // After the keeper's buses and the choice of the simulation's worker (both
  // on the same promise, earlier: maps/network-keep.js, maps/sim-worker-page.js).
  const loaded = window.__initialLoadPromise;
  if (loaded && typeof loaded.then === "function") loaded.then(function () { setTimeout(start, 0); }, function () {}); else setTimeout(start, 0);
})();
