/* The rival planner, page side (docs/FREE_PLAY.md, section 3; free play
   stage 2). On a free-play map it runs the search in a worker
   (maps/free-play-rival-worker.js), gives it effort only while the game is
   visible, tells it about every network the player scores, shows its best
   as "planner 32.15" beside the player's minutes, and says when the player
   is ahead. Its network is never shown (owner).

   Its progress is saved every few seconds per map (localStorage,
   goodService.freeRival.<mapId>), so a reload resumes it.

   Ahead of the planner is a pass (owner, 2026-12-25: "Make beating the
   planner count as a pass, but when planner overtakes again, pass is
   reverted"): the player's best this visit under the planner's best, the
   pass's sting, light and settled band (maps/game-audio.js,
   maps/gold-pulse.js) and "· Pass" beside the minutes. It is taken back
   only when the planner gets ahead of that best; level with it (it takes
   the player's networks into its own pool) keeps the pass. */
(function () {
  "use strict";
  const SAVE_EVERY_MS = 5000, AHEAD = "Ahead of the planner by ";
  let worker = null, mapId = null, rivalBest = null, lastPlayer = null, saveTimer = null, tickTimer = null, lastTick = 0;
  // The pass: the player's best this visit, whether it is ahead, whether a
  // pass was taken back (for the status line).
  const LEAD = 0.005;
  let visitBest = Infinity, passed = false, passLost = false, heldBest = null;
  function judgePass() {
    if (!Number.isFinite(rivalBest) || !Number.isFinite(visitBest)) return;
    if (!passed && visitBest < rivalBest - LEAD) {
      passed = true; passLost = false;
      if (window.GoodServiceAudio) window.GoodServiceAudio.tier("pass");
      if (window.GoodServiceGoldPulse) window.GoodServiceGoldPulse.tier("pass", mapId);
    } else if (passed && rivalBest < visitBest - LEAD) {
      passed = false; passLost = true;
      if (window.GoodServiceAudio && window.GoodServiceAudio.untier) window.GoodServiceAudio.untier();
      if (window.GoodServiceGoldPulse) window.GoodServiceGoldPulse.visit();
    }
  }
  const key = () => "goodService.freeRival." + mapId;
  // The map's data, for saved progress: its demand and reference network
  // (FNV-1a). A map regenerated gets a new stamp, and the planner's progress
  // and the player's best saved for the old data are set aside. Saves from
  // before stamps count as this map's, except on the maps regenerated since
  // (16501, 2026-12-26: the junction lanes; DECISIONS.md).
  const REGENERATED = { "16501": true };
  let stamp = null;
  function mapStamp(lv) {
    const text = JSON.stringify([lv.demand, lv.referenceNetwork]);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(key()) || "null"); } catch (e) { return null; }
    if (!saved) return null;
    return saved.stamp === stamp || (saved.stamp === undefined && !REGENERATED[mapId]) ? saved : null;
  }
  function save(state) { state.stamp = stamp; try { localStorage.setItem(key(), JSON.stringify(state)); } catch (e) {} }

  // The small text beside the minutes, and the status line when ahead.
  // quiet: record and update the planner figure only, leaving the status
  // line to the running search ("Refining timetable…").
  function show(quiet) {
    const best = document.getElementById("scoreBest"), status = document.getElementById("statusLine"), chip = document.getElementById("scoreChip");
    if (!best || typeof isFreePlay !== "function" || !isFreePlay()) return;
    best.textContent = Number.isFinite(rivalBest) ? "· planner " + rivalBest.toFixed(2) : "";
    judgePass();
    if (typeof setScoreTier === "function") setScoreTier(mapId, passed ? "pass" : null, true);
    const ahead = !!(lastPlayer && Number.isFinite(rivalBest) && lastPlayer.network === currentNetworkKey() && lastPlayer.avg < rivalBest - 0.005);
    // Saved progress: the best on this map, and whether the player got ahead
    // of the planner (it opens the next free map: maps/menu.js).
    if (lastPlayer && window.GoodServiceProgress && window.GoodServiceProgress.free) window.GoodServiceProgress.free.record(mapId, lastPlayer.avg, ahead, stamp);
    if (ahead && status && chip && !quiet) {
      status.textContent = AHEAD + (rivalBest - lastPlayer.avg).toFixed(2) + " min.";
      chip.className = "score-chip ok";
    } else if (status && chip) {
      // Not ahead: the chip goes back to free play's own look, as the game
      // draws it (renderControls; owner's phone test, 2026-12-25: "Ahead"
      // stayed, in green). A pass taken back says so; otherwise the "Ahead"
      // line goes, unless the line now says something else.
      if (chip.className === "score-chip ok") chip.className = "score-chip wait";
      if (passLost && !passed && !quiet) status.textContent = "The planner got ahead again, by " + (visitBest - rivalBest).toFixed(2) + " min: the pass is lost until you beat it.";
      else if (status.textContent.indexOf(AHEAD) === 0) status.textContent = "";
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
    stamp = mapStamp(lv);
    // A best saved before stamps belongs to this map unless it was regenerated since.
    if (!REGENERATED[mapId] && window.GoodServiceProgress && window.GoodServiceProgress.free && window.GoodServiceProgress.free.adopt)
      window.GoodServiceProgress.free.adopt(mapId, stamp);
    worker = new Worker("maps/free-play-rival-worker.js?v=stamp-20261226a");
    worker.onmessage = function (e) {
      const d = e.data || {};
      if ((d.type === "best" || d.type === "status") && d.best) { rivalBest = heldBest !== null ? heldBest : d.best.avgTravelTime; show(); }
      if (d.type === "status" || d.type === "best")
        save({ best: d.best, elite: d.elite, evaluated: d.evaluated, sinceBetter: d.sinceBetter, restarts: d.restarts, slow: d.slow, rng: d.rng });
      if (d.type === "error" && typeof console !== "undefined") console.error("Rival planner:", d.message);
    };
    worker.postMessage({ type: "init", mapId: mapId, assetVersion: typeof MAP_ASSET_VERSION !== "undefined" ? MAP_ASSET_VERSION : "", gameUrl: location.pathname.replace(/[^/]*$/, "") + (location.pathname.split("/").pop() || "index.html") });
    worker.postMessage({ type: "start", reference: lv.referenceNetwork.map(function (n) { return { tiles: n.tilePath, buses: n.buses }; }), saved: load(),
      playerBest: (function () { const p = window.GoodServiceProgress, e = p && p.free && p.free.map ? p.free.map(mapId, stamp) : null; return e && Number.isFinite(e.best) ? e.best : null; })() });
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
      visitBest = Math.min(visitBest, avg);
      try { worker.postMessage({ type: "player", network: currentNetwork(), avgTravelTime: avg }); } catch (e) {}
      show();
    },
    // A full score of the player's network while its search still runs
    // (freePlayTimetableSearch): the saved best and "ahead of the planner"
    // follow it at once; the network joins the rival's pool when it ends.
    playerProgress: function (avg) {
      if (!Number.isFinite(avg)) return;
      lastPlayer = { avg: avg, network: currentNetworkKey() };
      visitBest = Math.min(visitBest, avg);
      show(true);
    },
    best: function () { return rivalBest; },
    // The pass (for the checks): passed, taken back, the best this visit.
    pass: function () { return { passed: passed, lost: passLost, best: visitBest }; },
    // For the checks: the planner's best held at v (null lets it go).
    holdBest: function (v) { heldBest = Number.isFinite(v) ? v : null; if (heldBest !== null) rivalBest = heldBest; show(); },
    show: show
  };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function () {
    Promise.resolve(window.__initialLoadPromise).then(start);
  });
})();
