/* Network search (prototype).
 *
 * Does what a player could do by hand, only much faster: take every network
 * that follows the player skills (maps/search/map-<id>.js, generated offline
 * by skill-investigation/diagnostics/export_search_networks.py), give each a
 * quick score with two simple timetables -- all routes leave together, and
 * routes timed to meet at transfers -- and keep the best ones found so far.
 * Networks are checked in order of a static estimate (half a headway per
 * boarding, 3 min per change; skill-investigation static_wait_cost.js), which
 * brings the best ones to the front within the first 1-2% of the list.
 * The quick score ignores timetable tuning, so the player confirms a
 * candidate by drawing it ("Draw") and letting the game score it fully.
 *
 * The quick score must stay identical to the research estimate
 * (skill-investigation/diagnostics/engine_cheap_eval.js + sync_times.js);
 * skill-investigation/diagnostics/test_network_search.js checks this.
 */
(function () {
  "use strict";

  // packed: "i.j:b.b ..." with route indices into the pool the list was made
  // from; sigs: {index: certified route signature}. Indices are remapped by
  // signature to the level's current certifiedCandidateRoutes, so a
  // recertified pool cannot draw the wrong routes; networks using a route
  // that no longer exists are dropped.
  const LISTS = {};
  // band: networks that break exactly one player skill ("i.j:b.b:bit"), the
  // most promising per skill by static estimate, already in checking order.
  window.registerSkillNetworks = function (mapId, packed, sigs, band) {
    LISTS[mapId] = { packed: packed, sigs: sigs || null, band: band || "" };
  };
  // Player skill bits -> maps/skills.js ids, for "breaks <skill>" labels.
  const SKILL_IDS = { 2: "avoid_third_overlap", 5: "shared_trunk_frequency", 6: "shared_link_stops",
    14: "meeting_branch_demand", 22: "pool_fleet_scaled", 23: "load_balance", 24: "static_pareto_changes",
    25: "static_pareto_semitail", 26: "spare_time_refined", 28: "transfer_pairs_sync" };
  function skillTitle(bit) {
    const id = SKILL_IDS[bit], data = typeof MAP_SKILLS_DATA !== "undefined" ? MAP_SKILLS_DATA.skills : null;
    return data && data[id] ? data[id].title : "skill " + bit;
  }

  function currentLevel() { return sessionLevelPicks[currentLevelIndex]; }

  function parseNetworks(packed, sigs, lv) {
    const nets = packed.split(" ").filter(Boolean).map(function (entry) {
      const parts = entry.split(":");
      const net = [parts[0].split(".").map(Number), parts[1].split(".").map(Number)];
      if (parts[2] !== undefined) net.breaks = Number(parts[2]);
      return net;
    });
    if (!sigs || !lv) return nets;
    const current = {};
    (lv.certifiedCandidateRoutes || lv.certifiedRouteSpace || []).forEach(function (sig, i) { current[sig] = i; });
    const out = [];
    nets.forEach(function (net) {
      const pairs = [];
      for (let k = 0; k < net[0].length; k++) {
        const now = current[sigs[net[0][k]]];
        if (now === undefined) return;
        pairs.push([now, net[1][k]]);
      }
      // Keep the list's route order: the "timed to meet" phase search adjusts
      // routes one at a time in this order, so reordering can change its result.
      const mapped = [pairs.map(function (p) { return p[0]; }), pairs.map(function (p) { return p[1]; })];
      if (net.breaks !== undefined) mapped.breaks = net.breaks;
      out.push(mapped);
    });
    return out;
  }

  function loadNetworks(mapId, lv) {
    function parsed() {
      const L = LISTS[mapId];
      return { nets: parseNetworks(L.packed, L.sigs, lv), band: parseNetworks(L.band, L.sigs, lv) };
    }
    if (LISTS[mapId] !== undefined) return Promise.resolve(parsed());
    return new Promise(function (resolve, reject) {
      const s = document.createElement("script");
      s.src = "maps/search/map-" + mapId + ".js";
      s.onload = function () {
        if (LISTS[mapId] === undefined) reject(new Error("no network list"));
        else resolve(parsed());
      };
      s.onerror = function () { reject(new Error("no network list for this map")); };
      document.head.appendChild(s);
    });
  }

  // Closed tile path of certified route `id`, rooted at its first stop tile.
  function certifiedTiles(lv, id) {
    const sigs = lv.certifiedCandidateRoutes || lv.certifiedRouteSpace || [];
    let tiles = sigs[id].split(";").map(function (p) { return p.split(",").map(Number); });
    const si = tiles.findIndex(function (t) { return !!STOP_TILE_TO_NAME[t.join(",")]; });
    tiles = tiles.slice(si).concat(tiles.slice(0, si));
    tiles.push(tiles[0].slice());
    return tiles;
  }

  // ---- quick score ---------------------------------------------------------
  const TRANSFER = 3, WALK = 8;
  function mod(x, h) { return ((x % h) + h) % h; }

  function makeEstimator(lv) {
    const built = [];
    function routeFor(id) { return built[id] || (built[id] = buildRoute(certifiedTiles(lv, id))); }
    const place = {};
    Object.keys(GRAPH.places).forEach(function (P) { GRAPH.places[P].forEach(function (s) { place[s] = P; }); });
    const od = {};
    Object.keys(DEMAND).forEach(function (k) {
      if (DEMAND[k] > 0) { const p = k.split("|"); (od[p[0]] = od[p[0]] || []).push([p[1], DEMAND[k]]); }
    });
    function walk(a, b) { const A = GRID_NODES[a], B = GRID_NODES[b]; return Math.hypot(B[0] - A[0], B[1] - A[1]) / WALK; }

    // "Timed to meet": whole-minute phases that minimise the average
    // connection wait of the transfer flows (load-meter quickest paths).
    function graph(ids, bs) {
      const nodes = [], start = [];
      ids.forEach(function (r, t) {
        start.push(nodes.length);
        routeFor(r).stopPositions.forEach(function (s, k) { nodes.push({ t: t, k: k, s: s[0], pl: place[s[0]], tm: s[1] }); });
      });
      const byPlace = {};
      nodes.forEach(function (n, i) { (byPlace[n.pl] = byPlace[n.pl] || []).push(i); });
      const next = nodes.map(function (n) {
        const route = routeFor(ids[n.t]), sp = route.stopPositions, C = route.baseCycleTime, k2 = (n.k + 1) % sp.length;
        return [start[n.t] + k2, mod(sp[k2][1] - sp[n.k][1], C)];
      });
      const f = ids.map(function (r, t) { return fMax(routeFor(r), bs[t]); });
      return { nodes: nodes, byPlace: byPlace, next: next, f: f, h: f.map(function (x) { return 60 / x; }) };
    }
    function avgWait(G, ph, u, j) {
      const a = G.nodes[u], b = G.nodes[j], ha = G.h[a.t], hb = G.h[b.t];
      const c = ph[a.t] + a.tm + walk(a.s, b.s), D = ph[b.t] + b.tm;
      let s = 0; const n = G.f[a.t];
      for (let i = 0; i < n; i++) s += mod(D - (c + i * ha), hb);
      return s / n;
    }
    function quickest(G, o) {
      const N = G.nodes.length, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1),
        ride = new Uint8Array(N), done = new Uint8Array(N);
      (G.byPlace[o] || []).forEach(function (s) { dist[s] = 0; });
      for (;;) {
        let u = -1, b = Infinity;
        for (let i = 0; i < N; i++) if (!done[i] && dist[i] < b) { b = dist[i]; u = i; }
        if (u < 0) break;
        done[u] = 1;
        const v = G.next[u][0], c = G.next[u][1];
        if (dist[u] + c < dist[v]) { dist[v] = dist[u] + c; prev[v] = u; ride[v] = 1; }
        G.byPlace[G.nodes[u].pl].forEach(function (j) {
          if (j !== u && dist[u] + TRANSFER < dist[j]) { dist[j] = dist[u] + TRANSFER; prev[j] = u; ride[j] = 0; }
        });
      }
      return { dist: dist, prev: prev, ride: ride };
    }
    function meetPhases(net) {
      const ids = net[0], G = graph(ids, net[1]), flows = new Map();
      Object.keys(od).forEach(function (o) {
        const q = quickest(G, o);
        od[o].forEach(function (dv) {
          let best = -1;
          (G.byPlace[dv[0]] || []).forEach(function (j) { if (best < 0 || q.dist[j] < q.dist[best]) best = j; });
          if (best < 0 || !isFinite(q.dist[best])) return;
          const path = [];
          for (let j = best; j >= 0; j = q.prev[j]) path.push(j);
          path.reverse();
          for (let i = 1; i < path.length; i++) {
            if (!q.ride[path[i]] && i + 1 < path.length && q.ride[path[i + 1]]) {
              const key = path[i - 1] + ">" + path[i];
              flows.set(key, (flows.get(key) || 0) + dv[1]);
            }
          }
        });
      });
      const E = Array.from(flows).map(function (e) { const uj = e[0].split(">").map(Number); return [uj[0], uj[1], e[1]]; });
      const ph = ids.map(function () { return 0; });
      function obj() { return E.reduce(function (s, e) { return s + e[2] * avgWait(G, ph, e[0], e[1]); }, 0); }
      if (ids.length > 1) {
        for (let sweep = 0; sweep < 3; sweep++) {
          for (let t = 0; t < ids.length; t++) {
            let bestP = ph[t], bestV = obj();
            for (let x = 0; x < Math.ceil(G.h[t]); x++) { ph[t] = x; const v = obj(); if (v < bestV - 1e-9) { bestV = v; bestP = x; } }
            ph[t] = bestP;
          }
        }
      }
      return ph;
    }
    // One fixed timetable: most balanced legal layover split, given offsets.
    function scoreWith(net, phases) {
      const ctx = net[0].map(function (id, k) {
        const route = routeFor(id), rc = { route: route, buses: net[1][k], frequency: fMax(route, net[1][k]), offset: 0 };
        const fr = legalLayoverFractions(rc).slice().sort(function (a, b) { return Math.abs(a - 0.5) - Math.abs(b - 0.5) || a - b; });
        rc.layoverFraction = fr.length ? fr[0] : 0.5;
        if (phases) { const period = phasePeriodForFrequency(rc.frequency); rc.offset = ((Math.round(phases[k]) % period) + period) % period; }
        return rc;
      });
      const v = travelTimeObjective(ALL_STOPS, ctx, DEMAND, GRAPH.places);
      return v && v.ok ? v.avgTravelTime : null;
    }
    function quickScore(net) {
      const a = scoreWith(net, null), b = scoreWith(net, meetPhases(net));
      const s = Math.min(a == null ? Infinity : a, b == null ? Infinity : b);
      return isFinite(s) ? s : null;
    }
    // Static estimate used only for the checking order.
    function staticScore(net) {
      const ids = net[0], G = graph(ids, net[1]), N = G.nodes.length, board = G.f.map(function (f) { return 30 / f; });
      let sum = 0, tot = 0;
      Object.keys(od).forEach(function (o) {
        const dist = new Float64Array(N).fill(Infinity), done = new Uint8Array(N);
        (G.byPlace[o] || []).forEach(function (s) { dist[s] = board[G.nodes[s].t]; });
        for (;;) {
          let u = -1, b = Infinity;
          for (let i = 0; i < N; i++) if (!done[i] && dist[i] < b) { b = dist[i]; u = i; }
          if (u < 0) break;
          done[u] = 1;
          const v = G.next[u][0], c = G.next[u][1];
          if (dist[u] + c < dist[v]) dist[v] = dist[u] + c;
          G.byPlace[G.nodes[u].pl].forEach(function (j) {
            const c2 = TRANSFER + board[G.nodes[j].t];
            if (j !== u && dist[u] + c2 < dist[j]) dist[j] = dist[u] + c2;
          });
        }
        od[o].forEach(function (dv) {
          let best = Infinity;
          (G.byPlace[dv[0]] || []).forEach(function (j) { best = Math.min(best, dist[j]); });
          sum += dv[1] * best; tot += dv[1];
        });
      });
      return sum / tot;
    }
    return { quickScore: quickScore, scoreWith: scoreWith, meetPhases: meetPhases, staticScore: staticScore };
  }

  // ---- draw a network as the player would ----------------------------------
  // One edit for undo ("apply"); buses are given out as they free up
  // (maps/network-replace.js, shared with the Restore of a tried network).
  function drawNetwork(net) {
    const lv = currentLevel();
    window.GoodServiceReplaceNetwork.replace(net[0].map(function (id, k) {
      return { tiles: certifiedTiles(lv, id), buses: net[1][k] };
    }), "apply");
  }

  // ---- search loop with best-so-far ----------------------------------------
  // At most BUDGET ms of scoring per animation frame, so buses keep moving.
  const KEEP = 8, BUDGET = 8;
  function nextFrame(f) {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(f); else setTimeout(f, 16);
  }
  let run = null;
  function stop() { if (run) run.stopped = true; run = null; }
  function startSearch() {
    stop();
    const lv = currentLevel();
    const mine = { level: currentLevelIndex, nets: null, i: 0, best: [], stopped: false, est: null, error: null, sorting: 0 };
    run = mine;
    renderPanel();
    loadNetworks(lv.mapId, lv).then(function (lists) {
      if (mine.stopped) return;
      mine.est = makeEstimator(lv);
      mine.band = lists.band;
      orderNetworks(mine, lists.nets);
    }).catch(function (e) { mine.error = e.message; renderPanel(); });
  }
  // Static estimate for every network, in slices, then check in that order.
  function orderNetworks(r, nets) {
    const keyed = [];
    let i = 0;
    (function slice() {
      if (r.stopped || r !== run) return;
      const t0 = Date.now();
      while (i < nets.length && Date.now() - t0 < BUDGET) { keyed.push([r.est.staticScore(nets[i]), i, nets[i]]); i++; }
      r.sorting = i / nets.length;
      renderPanel();
      if (i < nets.length) { nextFrame(slice); return; }
      keyed.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      // Second pass: networks that break exactly one skill, after all the others.
      r.main = keyed.length;
      r.nets = keyed.map(function (k) { return k[2]; }).concat(r.band || []);
      step(r);
    })();
  }
  function step(r) {
    r.scheduled = false;
    if (r.stopped || r !== run || r.paused) return;
    if (r.level !== currentLevelIndex) { stop(); renderPanel(); return; }
    const t0 = Date.now();
    while (r.i < r.nets.length && Date.now() - t0 < BUDGET) {
      const net = r.nets[r.i++], s = r.est.quickScore(net);
      if (s == null) continue;
      if (r.best.length < KEEP || s < r.best[r.best.length - 1].score) {
        r.best.push({ net: net, score: s });
        r.best.sort(function (a, b) { return a.score - b.score; });
        if (r.best.length > KEEP) r.best.pop();
      }
    }
    renderPanel();
    if (r.i < r.nets.length) { r.scheduled = true; nextFrame(function () { step(r); }); }
  }

  // ---- panel ---------------------------------------------------------------
  let panel = null, button = null, shown = null;
  function busesLabel(n) { return n + " bus" + (n === 1 ? "" : "es"); }
  function renderPanel() {
    if (!panel || panel.classList.contains("hidden")) return;
    const status = panel.querySelector(".network-search-status");
    const list = panel.querySelector(".network-search-list");
    const toggle = panel.querySelector("#networkSearchToggle");
    if (!run) {
      status.textContent = shown && shown.done ? shown.text : "Press ▶ to start.";
      toggle.textContent = "▶"; toggle.title = toggle.ariaLabel = "Start trying networks";
      if (!shown) list.innerHTML = "";
      return;
    }
    if (run.paused) { toggle.textContent = "▶"; toggle.title = toggle.ariaLabel = "Continue trying networks"; }
    else { toggle.textContent = "■"; toggle.title = toggle.ariaLabel = "Stop"; }
    if (run.error) { status.textContent = "Not available on this map yet."; return; }
    if (!run.nets) {
      status.textContent = run.sorting ? "Putting the most promising first… " + Math.round(100 * run.sorting) + "%" : "Loading networks…";
      return;
    }
    const total = run.nets.length, done = run.i >= total, main = run.main, extra = total - main;
    if (run.i < main) status.textContent = "Tried " + run.i.toLocaleString() + " of " + main.toLocaleString() + " networks";
    else if (!done) status.textContent = "Now trying networks that break one skill: " + (run.i - main).toLocaleString() + " of " + extra.toLocaleString();
    else status.textContent = "Done: tried all " + main.toLocaleString() + " networks" + (extra ? ", and " + extra.toLocaleString() + " that break one skill" : "");
    if (run.paused && !done) status.textContent = "Paused. " + status.textContent;
    list.innerHTML = "";
    run.best.forEach(function (b) {
      const row = document.createElement("div");
      row.className = "network-search-row";
      const buses = b.net[1].reduce(function (s, x) { return s + x; }, 0);
      row.innerHTML = '<span class="network-search-score" title="Rough score">≈ ' + b.score.toFixed(2) + ' min</span>' +
        '<span class="network-search-shape">' + b.net[0].length + " route" + (b.net[0].length === 1 ? "" : "s") + " · " + busesLabel(buses) +
        (b.net.breaks !== undefined ? '<span class="network-search-breaks">breaks ' + skillTitle(b.net.breaks) + '</span>' : "") + '</span>' +
        '<button class="action-btn" type="button" aria-label="Draw this network and get its real score" title="Draw this network and get its real score">→</button>';
      // Drawing pauses the search so the game has the main thread; ▶ continues.
      row.querySelector("button").onclick = function () { if (run) run.paused = true; drawNetwork(b.net); renderPanel(); };
      list.appendChild(row);
    });
    if (done) {
      shown = { done: true, text: status.textContent };
      run = null;
      toggle.textContent = "▶"; toggle.title = toggle.ariaLabel = "Try them all again";
    }
  }
  // Runs when this script loads, before the window "load" handlers, so the
  // button exists when maps/layout-shell.js moves the tool buttons into the
  // desktop rail (it lists "networkSearchBtn").
  function setup() {
    const after = document.getElementById("odBtn");
    if (!after || document.getElementById("networkSearchBtn")) return;
    button = document.createElement("button");
    button.className = "icon-btn";
    button.id = "networkSearchBtn";
    button.setAttribute("aria-label", "Explore networks that follow your skills");
    button.title = "Explore networks that follow your skills";
    button.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">' +
      '<circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
      '<line x1="12.6" y1="12.6" x2="17" y2="17" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/></svg>';
    // Developer only (owner, 2026-11-26): for players it is "too revealing
    // and actually boring to use"; parts of it may come back as hints for a
    // stuck player (DECISIONS.md).
    button.hidden = !(typeof window.developerAccess === "function" && window.developerAccess());
    after.insertAdjacentElement("afterend", button);

    panel = document.createElement("div");
    panel.id = "networkSearchPanel";
    panel.className = "info-panel network-search-panel hidden";
    panel.innerHTML =
      '<p class="card-title">Explore networks<button class="action-btn" id="closeNetworkSearchBtn" aria-label="Close" title="Close">×</button></p>' +
      '<ol class="network-search-help">' +
        '<li>Tries every network that follows your skills, one by one: what you could do by drawing them yourself, only much faster.</li>' +
        '<li>Gives each a <strong>rough score</strong> (≈) from two simple timetables: all routes start together, or routes timed to meet at transfers.</li>' +
        '<li>Keeps the best ones found so far. The real timetable is often better, so press <strong>→</strong> to draw a network and let the game work out its real score. Drawing pauses the search; <strong>▶</strong> continues it.</li>' +
        '<li>Then it also tries the most promising networks that break exactly one of your skills, in case a skill does not hold on this map. Any that make the list are marked.</li>' +
      '</ol>' +
      '<div class="network-search-controls"><button class="action-btn" id="networkSearchToggle" type="button">▶</button><span class="network-search-status">Press ▶ to start.</span></div>' +
      '<div class="network-search-list"></div>';
    document.getElementById("mapWrap").appendChild(panel);

    button.onclick = function () {
      panel.classList.toggle("hidden");
      ["odPanel", "infoPanel", "settingsPanel", "timetablePanel"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("hidden");
      });
      renderPanel();
    };
    panel.querySelector("#closeNetworkSearchBtn").onclick = function (e) { e.stopPropagation(); panel.classList.add("hidden"); };
    panel.querySelector("#networkSearchToggle").onclick = function () {
      // Resume; a step still queued from before the pause carries on by itself.
      if (run && run.paused) { run.paused = false; renderPanel(); if (run.nets && !run.scheduled) step(run); }
      else if (run) { stop(); shown = null; renderPanel(); } else { shown = null; startSearch(); }
    };
    document.addEventListener("click", function (e) {
      if (["odBtn", "infoBtn", "settingsBtn", "timetableBtn"].includes(e.target && e.target.id)) panel.classList.add("hidden");
    });
    // A new level cancels the search and clears old results.
    const originalLoadLevel = loadLevel;
    loadLevel = async function (idx) {
      stop(); shown = null;
      window.GoodServiceReplaceNetwork.cancel();
      if (panel) { panel.querySelector(".network-search-list").innerHTML = ""; }
      const result = await originalLoadLevel.apply(this, arguments);
      renderPanel();
      return result;
    };
  }

  window.NetworkSearch = { makeEstimator: makeEstimator, parseNetworks: parseNetworks, drawNetwork: drawNetwork };
  setup();
})();
