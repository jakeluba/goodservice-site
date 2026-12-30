/* The page's side of the simulation worker (docs/FREE_PLAY.md, "Plan: the
   simulation in a worker", stages 3 to 6, "When the worker runs"). Free
   play only (owner, 2026-12-25: free play first; course maps keep the
   simulation in the page). Chosen by itself (owner, 2026-12-25: maps of
   other sizes and other devices will come): the map's cost
   (maps/free-sim-cost.js, in units of maps/sim-device-bench.js) times this
   device's benchmark predicts the page's step with a full fleet, and the
   worker runs when that is over THRESHOLD_MS. ?simworker=1 turns it on
   everywhere in free play and ?simworker=0 off everywhere, both remembered
   (goodService.simWorker "1" or "0"); the test build's "Sim worker" switch
   sets the same (src-tauri/perf-overlay.js). window.simWorkerChoice says
   what was chosen and why.

   After the level's first load it starts maps/sim-worker.js. When that is
   ready, the step in flight is finished and the page is attached
   (maps/sim-remote.js): from then on the simulation runs in the worker,
   which loads the same level and takes the page's network and timetables.
   If the worker cannot start (no Worker, an error while it loads), the page
   keeps its own simulation and says so in the console.
   window.simWorkerStatus: "off", "starting", "running", "failed: ..." (at
   load; the page keeps its simulation) or "fell back: ..." (after the start;
   the page took the simulation back from its copy);
   window.simWorkerStats: the worker's milliseconds a step and how far it
   is behind real time, every 100 steps. */
(function () {
  "use strict";
  // 15 ms a step. At 4x CPU throttling (the floor, a Galaxy A06-class phone)
  // 16501 needed the worker (0.71 game speed and 19 frames a second without
  // it, full speed and 50 with it), and 5501 ran well either way (45 to 49
  // frames without, 49 to 55 with). On a floor phone (a benchmark of about
  // 13 ms, 4.5 times this machine's) 16501 predicts about 80 ms and 5501
  // about 17; here they predict about 19 and 4. docs/FREE_PLAY.md, "When
  // the worker runs".
  const KEY = "goodService.simWorker", THRESHOLD_MS = 15;
  // "1" on, "0" off, null: chosen by the predicted step.
  let chosen = null;
  try {
    const asked = new URLSearchParams(location.search).get("simworker");
    try { if (asked === "1" || asked === "0") localStorage.setItem(KEY, asked); } catch (e) {}
    let stored = null; try { stored = localStorage.getItem(KEY); } catch (e) {}
    chosen = asked === "1" || asked === "0" ? asked : stored === "1" || stored === "0" ? stored : null;
  } catch (e) { chosen = null; }
  window.simWorkerStatus = "off";
  // Each change of simulationWorkerStatus after "starting", for what waits on
  // it (the save's restore goes where the simulation runs: maps/sim-save.js).
  function announce() { try { window.dispatchEvent(new Event("goodservice-simworker")); } catch (e) {} }
  // ?simstats=1: a line of figures at the top of the screen, once a second,
  // for a phone test (no console there): frames a second, the city's game
  // seconds a second, and the worker's state and its step (mean and slowest
  // over its last 100 steps). Shown with the worker and without it.
  try {
    if (new URLSearchParams(location.search).get("simstats") === "1") {
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;left:0;top:0;z-index:99999;padding:2px 6px;background:rgba(0,0,0,0.7);" +
        "color:#fff;font:11px/1.3 monospace;pointer-events:none;white-space:pre";
      document.body.appendChild(box);
      let frames = 0, wall = performance.now(), clock = null;
      (function count() { frames++; requestAnimationFrame(count); })();
      setInterval(function () {
        const now = performance.now(), game = typeof simulationTimeMs === "number" ? simulationTimeMs : 0;
        const speed = clock === null ? 0 : (game - clock) / (now - wall);
        const s = window.simWorkerStats;
        const ch = window.simWorkerChoice;
        box.textContent = (1000 * frames / (now - wall)).toFixed(0) + " fps  speed " + speed.toFixed(2) +
          "  worker " + String(window.simWorkerStatus).slice(0, 40) + (s ? "  step " + s.msPerStep + " ms, max " + s.maxStepMs : "") +
          (ch ? "  (" + ch.by + (ch.predictedMs !== undefined ? " " + ch.predictedMs + " ms" : "") + ")" : "");
        frames = 0; wall = now; clock = game;
      }, 1000);
    }
  } catch (e) {}
  if (chosen === "0" || typeof Worker !== "function" || !window.__initialLoadPromise) return;
  window.__initialLoadPromise.then(function () {
    if (typeof isFreePlay !== "function" || !isFreePlay()) return;
    const c = simulationRemoteContext(), lv = c.sessionLevelPicks[c.currentLevelIndex];
    if (!lv || lv.mapId === undefined) return;
    const id = String(lv.mapId), units = window.FREE_SIM_COST ? window.FREE_SIM_COST[id] : undefined;
    const choice = window.simWorkerChoice = { map: id, by: chosen ? "chosen" : units > 0 ? "cost" : "no cost", on: chosen === "1" };
    if (!chosen && units > 0 && typeof window.simDeviceBench === "function") {
      choice.units = units; choice.benchMs = +window.simDeviceBench().toFixed(3);
      choice.predictedMs = +(units * choice.benchMs).toFixed(1); choice.thresholdMs = THRESHOLD_MS;
      choice.on = choice.predictedMs > THRESHOLD_MS;
    }
    if (!choice.on) return;
    window.simWorkerStatus = "starting";
    let worker;
    try { worker = new Worker("maps/sim-worker.js?v=save-20261229a"); }
    catch (err) { window.simWorkerStatus = "failed: " + err; announce(); console.error("Simulation worker: cannot start; the simulation stays in the page.", err); return; }
    const handlers = [];
    const link = { send: function (m) { worker.postMessage(m); }, onMessage: function (h) { handlers.push(h); } };
    worker.onmessage = function (e) {
      const m = e.data;
      if (m && m.t === "ready") {
        if (typeof flushSimulationStep === "function") flushSimulationStep();
        GoodServiceSimRemote.attachPage(link).start();
        window.simWorkerStatus = "running";
        announce();
        return;
      }
      if (m && m.t === "stats") {
        window.simWorkerStats = { msPerStep: m.msPerStep, maxStepMs: m.maxStepMs, behindMs: m.behindMs, droppedMs: m.droppedMs, maxGapMs: m.maxGapMs };
        window.simWorkerDroppedMs = (window.simWorkerDroppedMs || 0) + (m.droppedMs || 0);
        // The worker's slow work, kept (the last 50) for checks and diagnostics.
        const slow = window.simWorkerSlow = window.simWorkerSlow || [];
        (m.slow || []).forEach(function (x) { slow.push([Math.round(simulationTimeMs / 1000)].concat(x)); });
        if (slow.length > 50) slow.splice(0, slow.length - 50);
        return;
      }
      if (m && m.t === "failed") {
        if (window.simWorkerStatus === "running") { fallBack(m.error); return; }
        window.simWorkerStatus = "failed: " + m.error;
        announce();
        console.error("Simulation worker: failed while loading; the simulation stays in the page.\n" + m.error);
        worker.terminate();
        return;
      }
      handlers.forEach(function (h) { h(m); });
    };
    // A failure after the start (an uncaught error, or a message the worker
    // could not handle): the worker goes and the page takes the simulation
    // back from its copy, so the city goes on (owner's review of #576: a
    // stopped city on the map that picks the worker by itself).
    function fallBack(reason) {
      try { worker.terminate(); } catch (e) {}
      if (window.SIMULATION_REMOTE && typeof window.SIMULATION_REMOTE.detach === "function") window.SIMULATION_REMOTE.detach();
      window.simWorkerStatus = "fell back: " + String(reason).split("\n")[0].slice(0, 200);
      announce();
      console.warn("Simulation worker: it failed while running; the simulation went back to the page.\n" + reason);
    }
    worker.onerror = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      if (window.simWorkerStatus === "running") { fallBack(e && e.message); return; }
      window.simWorkerStatus = "failed: " + (e && e.message);
      announce();
      console.error("Simulation worker: an error; the simulation stays in the page.", e);
    };
    // For checks only: make the running worker fail ("throw": an uncaught
    // error; "message": a message it cannot handle; "step": a step that
    // throws). tools/check-sim-worker.cjs.
    window.simWorkerFailForChecks = function (how) { worker.postMessage({ t: "failForChecks", how: how }); };
    const gameUrl = location.pathname.replace(/[^/]*$/, "") + (location.pathname.split("/").pop() || "index.html");
    worker.postMessage({ t: "init", gameUrl: gameUrl, mapId: lv.mapId, free: true, mapFile: "maps/free/map-" + lv.mapId + ".js" + (typeof MAP_ASSET_VERSION !== "undefined" ? "?v=" + encodeURIComponent(MAP_ASSET_VERSION) : "") });
  });
})();
