/* The rival planner, page side (docs/FREE_PLAY.md, section 3; free play
   stage 2). On a free-play map it runs the search in a worker
   (maps/free-play-rival-worker.js), gives it effort only while the game is
   visible, tells it about every network the player scores, shows its best
   as "planner 32.15" beside the player's minutes, and says when the player
   is ahead. Its network is never shown (owner).

   Its progress is saved every few seconds per map (localStorage,
   goodService.freeRival.<mapId>), so a reload resumes it. */
(function () {
  "use strict";
  const SAVE_EVERY_MS = 5000;
  let worker = null, mapId = null, rivalBest = null, lastPlayer = null, saveTimer = null, tickTimer = null, lastTick = 0;
  const key = () => "goodService.freeRival." + mapId;
  function load() { try { return JSON.parse(localStorage.getItem(key()) || "null"); } catch (e) { return null; } }
  function save(state) { try { localStorage.setItem(key(), JSON.stringify(state)); } catch (e) {} }

  // The small text beside the minutes, and the status line when ahead.
  // quiet: record and update the planner figure only, leaving the status
  // line to the running search ("Refining timetable…").
  function show(quiet) {
    const best = document.getElementById("scoreBest"), status = document.getElementById("statusLine"), chip = document.getElementById("scoreChip");
    if (!best || typeof isFreePlay !== "function" || !isFreePlay()) return;
    best.textContent = Number.isFinite(rivalBest) ? "· planner " + rivalBest.toFixed(2) : "";
    const ahead = !!(lastPlayer && Number.isFinite(rivalBest) && lastPlayer.network === currentNetworkKey() && lastPlayer.avg < rivalBest - 0.005);
    // Saved progress: the best on this map, and whether the player got ahead
    // of the planner (it opens the next free map: maps/menu.js).
    if (lastPlayer && window.GoodServiceProgress && window.GoodServiceProgress.free) window.GoodServiceProgress.free.record(mapId, lastPlayer.avg, ahead);
    if (ahead && status && chip && !quiet) {
      status.textContent = "Ahead of the planner by " + (rivalBest - lastPlayer.avg).toFixed(2) + " min.";
      chip.className = "score-chip ok";
    }
  }
  function currentNetwork() {
    return routes.filter(function (r) { return r.buses > 0; }).map(function (r) {
      return { tiles: r.route.tileSeq, buses: r.buses };
    });
  }
  function currentNetworkKey() { return typeof activeNetworkSignature === "function" ? activeNetworkSignature(routes.filter(function (r) { return r.buses > 0; })) : ""; }

  function start() {
    const lv = sessionLevelPicks[currentLevelIndex];
    if (!lv || lv.mode !== "free" || typeof Worker !== "function") return;
    mapId = String(lv.mapId);
    worker = new Worker("maps/free-play-rival-worker.js?v=rival-20261213a");
    worker.onmessage = function (e) {
      const d = e.data || {};
      if ((d.type === "best" || d.type === "status") && d.best) { rivalBest = d.best.avgTravelTime; show(); }
      if (d.type === "status" || d.type === "best")
        save({ best: d.best, elite: d.elite, evaluated: d.evaluated, sinceBetter: d.sinceBetter, restarts: d.restarts, slow: d.slow, rng: d.rng });
      if (d.type === "error" && typeof console !== "undefined") console.error("Rival planner:", d.message);
    };
    worker.postMessage({ type: "init", mapId: mapId, gameUrl: location.pathname.replace(/[^/]*$/, "") + (location.pathname.split("/").pop() || "index.html") });
    worker.postMessage({ type: "start", reference: lv.referenceNetwork.map(function (n) { return { tiles: n.tilePath, buses: n.buses }; }), saved: load() });
    // Effort per second of visible play only: a hidden or closed game gives none.
    lastTick = Date.now();
    tickTimer = setInterval(function () {
      const now = Date.now(), seconds = Math.min(5, (now - lastTick) / 1000);
      lastTick = now;
      if (document.hidden) return;
      worker.postMessage({ type: "tick", seconds: seconds });
    }, 1000);
    saveTimer = setInterval(function () { worker.postMessage({ type: "status" }); }, SAVE_EVERY_MS);
  }

  window.GoodServiceFreeRival = {
    // The game scored the player's network (render, free play): it joins the
    // rival's pool and is a fresh place for it to search from.
    playerScored: function (avg) {
      if (!worker || !Number.isFinite(avg)) return;
      lastPlayer = { avg: avg, network: currentNetworkKey() };
      try { worker.postMessage({ type: "player", network: currentNetwork(), avgTravelTime: avg }); } catch (e) {}
      show();
    },
    // A full score of the player's network while its search still runs
    // (freePlayTimetableSearch): the saved best and "ahead of the planner"
    // follow it at once; the network joins the rival's pool when it ends.
    playerProgress: function (avg) {
      if (!Number.isFinite(avg)) return;
      lastPlayer = { avg: avg, network: currentNetworkKey() };
      show(true);
    },
    best: function () { return rivalBest; },
    show: show
  };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function () {
    Promise.resolve(window.__initialLoadPromise).then(start);
  });
})();
