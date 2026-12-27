/* The rival planner's worker (docs/FREE_PLAY.md, section 3; free play
   stage 2). It runs the game's own code off the main thread, so the rival
   scores a network exactly as the player's is scored and checks routes with
   the game's own rules, without a second copy of either.

   Start:   new Worker("maps/free-play-rival-worker.js")
            post {type: "init", mapId, gameUrl}
   It fetches the game page, runs its inline scripts against a stub DOM (as
   diagnostics/headless_game.js does in Node), with the free map, its route
   pool (maps/free/map-<id>-routes.js) and the free-play scorer, then answers:
            {type: "score", id, network: [{tiles, buses}], full}
              -> {type: "scored", id, estimate, status, avgTravelTime, seconds}
   estimate is the static estimate (milliseconds); with full, the network is
   also scored as the player's is (maps/free-play-score.js).
            {type: "start", reference: [{tiles, buses}], saved, playerBest}   the search
            {type: "tick", seconds}     effort for that much visible play
            {type: "player", network, avgTravelTime}   a network the player scored
            {type: "status"}            -> {type: "status", best, elite, ...}
              (also sent as {type: "best", ...} on each better best) */
"use strict";
self.window = self;
class StubClassList { add() {} remove() {} contains() { return false; } toggle() {} }
class StubElement {
  constructor() { this.style = {}; this.classList = new StubClassList(); this._children = []; this._innerHTML = ""; this.disabled = false; this.value = ""; this.checked = false; this.nodeName = "g"; this.textContent = ""; }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(v) { this._innerHTML = v; if (v === "") this._children = []; }
  setAttribute() {} setAttributeNS() {} getAttribute() { return null; } removeAttribute() {} toggleAttribute() { return false; } hasAttribute() { return false; }
  appendChild(c) { this._children.push(c); return c; } insertBefore(c) { this._children.push(c); return c; }
  insertAdjacentElement(p, c) { return c; } removeChild(c) { return c; } replaceChildren() { this._children = []; } addEventListener() {} removeEventListener() {}
  get firstChild() { return this._children[0] || null; } get childNodes() { return this._children; } get children() { return this._children; }
  querySelector() { return null; } querySelectorAll() { return []; } remove() {} getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
  closest() { return null; } contains() { return false; } focus() {} blur() {}
}
const stubEls = {};
self.document = {
  getElementById: id => stubEls[id] || (stubEls[id] = new StubElement()), querySelector: () => null, querySelectorAll: () => [],
  createElement: () => new StubElement(), createElementNS: () => new StubElement(), createTextNode: () => new StubElement(),
  addEventListener() {}, removeEventListener() {}, body: new StubElement(), head: new StubElement(), documentElement: new StubElement(), hidden: false
};
self.requestAnimationFrame = () => 0;
self.cancelAnimationFrame = () => {};
self.addEventListener = self.addEventListener || (() => {});
try { Object.defineProperty(self, "localStorage", { value: { getItem: () => null, setItem() {}, removeItem() {} } }); } catch (e) {}

// What maps/index.js provides to the page (it cannot run here: document.write).
let freeMapId = null;
self.LEVEL_POOLS = [[], [], [], [], []];
self.FREE_MAPS = [];
self.FREE_ROUTES = {};
self.registerGameMap = function (i, spec) { (self.LEVEL_POOLS[i] = self.LEVEL_POOLS[i] || []).push(spec); };
self.registerFreeMap = function (spec) { if (spec.cityTiles) spec.cityTiles.climate = spec.climate || "temperate"; self.FREE_MAPS.push(spec); };
self.registerFreeRoutes = function (id, routes) { self.FREE_ROUTES[String(id)] = routes; };
self.freePlayMapRequested = function () { return freeMapId; };
self.tierModeRequested = function () { return false; };

// Runs with the game's own top-level bindings in scope (it is evaluated in the
// same script as the game), so it can set `routes` and call computeScore.
const DRIVER = `
self.__rival = {
  // A pool route: its tile loop rooted at its first stop tile and closed, as
  // maps/network-search.js builds certified candidate routes.
  tilesOf: function(sig){
    let t = sig.split(";").map(function(p){ return p.split(",").map(Number); });
    const si = t.findIndex(function(q){ return !!STOP_TILE_TO_NAME[q.join(",")]; });
    if (si < 0) return null;
    t = t.slice(si).concat(t.slice(0, si)); t.push(t[0].slice());
    return t;
  },
  install: function(network){
    routes = network.map(function(n, i){
      const r = buildRoute(n.tiles.map(function(t){ return [Number(t[0]), Number(t[1])]; }));
      if (!r) throw new Error("route " + i + " cannot be built");
      chooseDisplayDwellPoint(r);
      return {id: nextRouteUiId++, color: ROUTE_COLORS[i % ROUTE_COLORS.length], route: r, buses: n.buses, visible: true};
    });
  },
  score: async function(network, full){
    const t0 = performance.now();
    this.install(network);
    const active = routes.filter(function(r){ return r.buses > 0; });
    const contexts = active.map(function(r){ return makeContext(r.route, r.buses); });
    // A legal network: the whole fleet, each route at a feasible frequency,
    // every place on a route (the static estimate fails otherwise).
    const used = active.reduce(function(n, r){ return n + r.buses; }, 0);
    if (used !== budget || active.length > MAX_ROUTES || contexts.some(function(rc){ return !(rc.frequency >= 1) || !frequencyFeasible(rc.route, rc.buses, rc.frequency); }))
      return {estimate: null, seconds: (performance.now() - t0) / 1000};
    const r0 = window.GoodServiceFreeScore.staticEstimate(contexts, DEMAND, GRAPH.places);
    const out = {estimate: r0 && r0.ok ? r0.avgTravelTime : null};
    if (full && out.estimate !== null) {
      // The rival's time limit per network: its effort budget prices a full
      // score at FULL_SCORE_UNITS (5 s at its rate). The search keeps the
      // best timetable it reached by then (freePlayTimetableSearch).
      FREE_PLAY_SEARCH_DEADLINE_MS = 5000;
      const s = await computeScore();
      FREE_PLAY_SEARCH_DEADLINE_MS = null;
      out.status = s.status; out.avgTravelTime = s.status === "ok" ? s.avgTravelTime : null;
    }
    out.seconds = (performance.now() - t0) / 1000;
    return out;
  },
  maxRoutes: function(){ return MAX_ROUTES; },
  // A route through these stops in this order, drawn as the player draws
  // one (onTileClick): start at the first stop, extend to each next stop by
  // the drawing's own path search, close at the start; then the closing
  // checks of a drawn route. Returns the closed tile loop, or null.
  drawThrough: function(stopNames){
    const saved = drawing, savedBudget = PATH_SEARCH_STATE_BUDGET;
    PATH_SEARCH_STATE_BUDGET = 20000;
    try {
      const t0 = GRID_NODES[stopNames[0]]; if (!t0) return null;
      const start = [t0[0], t0[1]];
      drawing = {tileSeq: [start.slice()], usedDirectedTileEdges: new Set(), stopsVisited: new Set([stopNames[0]]), connectionState: []};
      for (let i = 1; i < stopNames.length; i++) {
        const t = GRID_NODES[stopNames[i]]; if (!t) return null;
        if (drawing.tileSeq.some(function(q){ return q[0] === t[0] && q[1] === t[1]; })) continue;   // passed on the way
        const path = findFastestFeasibleTilePathTo(t[0], t[1], false);
        if (!path) return null;
        for (const q of path) appendTileToDrawing(q);
      }
      if (drawing.stopsVisited.size < 2) return null;
      const back = findFastestFeasibleTilePathTo(start[0], start[1], true);
      if (!back) return null;
      for (const q of back.slice(0, -1)) appendTileToDrawing(q);
      const finalSeq = drawing.tileSeq.concat([start.slice()]);
      if (!routeTrafficLegal(finalSeq) || routeHasTightTurn(finalSeq)) return null;
      const built = buildRoute(finalSeq);
      if (!built) return null;
      const st = stopsOn(built);
      if (new Set(st).size !== st.length) return null;
      return finalSeq.map(function(q){ return [q[0], q[1]]; });
    } catch (err) { return null; } finally { drawing = saved; PATH_SEARCH_STATE_BUDGET = savedBudget; }
  },
  // A route's stops in order, and the map's stops by place.
  stopsOf: function(tiles){ const r = buildRoute(tiles.map(function(t){ return [Number(t[0]), Number(t[1])]; })); return r ? stopsOn(r) : []; },
  placesStops: function(){ return GRAPH.places; },
  // The places a tile loop serves, as a bit mask in GRAPH.places order
  // (a BigInt: a large city has more than 32 places).
  placeMask: function(tiles){
    const names = Object.keys(GRAPH.places), stopsAt = new Set();
    tiles.forEach(function(t){ const s = STOP_TILE_TO_NAME[t[0] + "," + t[1]]; if (s) stopsAt.add(s); });
    let m = 0n; names.forEach(function(p, i){ if (GRAPH.places[p].some(function(s){ return stopsAt.has(s); })) m |= 1n << BigInt(i); });
    return m;
  },
  info: function(){ return {mapId: String(sessionLevelPicks[currentLevelIndex].mapId), buses: budget, places: Object.keys(GRAPH.places).length,
    pool: (self.FREE_ROUTES[String(sessionLevelPicks[currentLevelIndex].mapId)] || []).length}; }
};`;

async function init(msg) {
  freeMapId = String(msg.mapId);
  const base = new URL(msg.gameUrl, self.location.href);
  const html = await (await fetch(base.href)).text();
  const inline = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi), m => m[1]).join("\n");
  // The page's map version, so a regenerated map is not read from the cache.
  const v = msg.assetVersion ? "?v=" + encodeURIComponent(msg.assetVersion) : "";
  importScripts(new URL("free/map-" + freeMapId + ".js" + v, self.location.href).href,
                new URL("free/map-" + freeMapId + "-routes.js" + v, self.location.href).href);
  // The scorer reads the game's top-level constants, which an evaluated
  // script keeps to itself: it runs in the same script as the game.
  const scorer = await (await fetch(new URL("free-play-score.js", self.location.href).href)).text();
  (0, eval)(inline + "\n" + scorer + "\n" + DRIVER);
  await self.__initialLoadPromise;
  return self.__rival.info();
}

// ---- The search (docs/FREE_PLAY.md, section 3) ----
// Local search over networks built from the route pool (the map's candidate
// routes, plus every route of a network the player scored), each a legal
// closed loop. A network is [{r: route index, b: buses}]. Steps are screened
// by the static estimate; a step whose estimate comes within FULL_MARGIN of
// the best's is scored in full, as the player's networks are, and only full
// scores count as the rival's best.
const RATE_UNITS_PER_MIN = 240;      // effort per minute of visible play
const FULL_SCORE_UNITS = 20;         // a full score costs this many estimates
const SLOW_FACTOR = 0.25;            // the rate when stuck
const AHEAD_MARGIN = 0.005;          // minutes: the player is ahead by more (maps/free-play-rival.js)
const STUCK_STEPS = 600;             // estimates without a better best -> restart
const RESTARTS_BEFORE_SLOW = 3;
const FULL_MARGIN = 0.03;
const CPU_CEILING = 0.25;            // share of one core
let T0 = 3, COOL = 0.9995;           // annealing, minutes of estimate
const S = { tiles: [], keyOfTiles: new Map(), elite: [], current: null, currentEst: Infinity, best: null, bestEst: Infinity,
  fullDone: new Map(), evaluated: 0, sinceBetter: 0, restarts: 0, slow: false, playerBest: Infinity, playerBestEst: Infinity, allowance: 0,
  placesOf: [], allPlaces: 0n, rng: 1, running: false, busy: [], buses: 0, maxRoutes: 4, fullScores: 0, minEstimate: Infinity, invalid: 0, drawn: 0, drawMs: 0, timings: [] };
function rand() { let t = (S.rng = (S.rng + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
function pick(n) { return Math.floor(rand() * n); }
function routeIndex(tiles) {
  const k = JSON.stringify(tiles);
  if (S.keyOfTiles.has(k)) return S.keyOfTiles.get(k);
  S.tiles.push(tiles); S.keyOfTiles.set(k, S.tiles.length - 1);
  S.placesOf.push(self.__rival.placeMask(tiles));
  return S.tiles.length - 1;
}
// The places a network serves, as a bit mask over the map's places.
const served = net => net.reduce((m, x) => m | S.placesOf[x.r], 0n);
const netKey = net => net.map(x => x.r + "x" + x.b).sort().join(" ");
const asTiles = net => net.map(x => ({ tiles: S.tiles[x.r], buses: x.b }));
// Route edits, as a player makes them: insert a stop, remove one, or swap
// one for another stop, and draw the route again through the new sequence
// (__rival.drawThrough: the drawing's own path search and closing checks).
// New routes join the pool. Results are cached by stop sequence.
const drawn = new Map(), stopsOfRoute = new Map(), MAX_EDIT_STOPS = 12;
let stopPlace = null, allStops = null;
function routeStops(r) { if (!stopsOfRoute.has(r)) stopsOfRoute.set(r, self.__rival.stopsOf(S.tiles[r])); return stopsOfRoute.get(r); }
function editRoute(r, net) {
  if (!stopPlace) {
    stopPlace = {}; allStops = [];
    const ps = self.__rival.placesStops();
    Object.keys(ps).forEach(p => ps[p].forEach(st => { stopPlace[st] = p; allStops.push(st); }));
    allStops.sort();
  }
  const seq = routeStops(r).slice();
  if (seq.length < 2) return null;
  const kind = pick(3);
  if (kind === 0) {                                          // insert a stop not on the route
    if (seq.length >= MAX_EDIT_STOPS) return null;
    const st = allStops[pick(allStops.length)];
    if (seq.includes(st)) return null;
    seq.splice(1 + pick(seq.length), 0, st);
  } else if (kind === 1) {                                   // remove a stop
    if (seq.length < 3) return null;
    seq.splice(pick(seq.length), 1);
  } else {                                                   // swap a stop for another
    const st = allStops[pick(allStops.length)];
    if (seq.includes(st)) return null;
    seq[pick(seq.length)] = st;
  }
  // The rest of the network must still serve every place.
  const key = seq.join(">");
  let tiles = drawn.get(key);
  if (tiles === undefined) { if (S.trace) console.log("rival draw " + seq.join(">")); const t0 = performance.now(); tiles = self.__rival.drawThrough(seq); S.drawMs += performance.now() - t0; drawn.set(key, tiles); S.drawn++; }
  if (!tiles) return null;
  const idx = routeIndex(tiles);
  if (net.some(x => x.r === idx)) return null;
  return idx;
}
function neighbour(net) {
  const n = net.map(x => ({ r: x.r, b: x.b }));
  const kind = pick(5);
  if (kind === 0 && n.length > 1) {                          // move a bus
    const from = n.filter(x => x.b > 1); if (!from.length) return null;
    const a = from[pick(from.length)], b = n[pick(n.length)]; if (a === b) return null;
    a.b--; b.b++;
  } else if (kind === 1) {                                   // swap a route
    // for one that serves every place only the old route served
    const i = pick(n.length), others = served(n.filter((x, j) => j !== i)), need = S.allPlaces & ~others;
    const fits = [];
    for (let r = 0; r < S.tiles.length; r++) if ((S.placesOf[r] & need) === need && !n.some(x => x.r === r)) fits.push(r);
    if (!fits.length) return null;
    n[i].r = fits[pick(fits.length)];
  } else if (kind === 2 && n.length < S.maxRoutes) {         // add a route
    const from = n.filter(x => x.b > 1); if (!from.length) return null;
    const r = pick(S.tiles.length); if (n.some(x => x.r === r)) return null;
    from[pick(from.length)].b--; n.push({ r, b: 1 });
  } else if (kind === 4) {                                   // edit a route: a stop in, out or swapped
    const i = pick(n.length), r = editRoute(n[i].r, n);
    if (r === null) return null;
    n[i].r = r;
  } else if (kind === 3 && n.length > 1) {                   // drop a route (if the rest serve every place)
    const i = pick(n.length);
    if ((served(n.filter((x, j) => j !== i)) & S.allPlaces) !== S.allPlaces) return null;
    const gone = n.splice(i, 1)[0];
    n[pick(n.length)].b += gone.b;
  } else return null;
  return n;
}
async function estimate(net) { const r = await self.__rival.score(asTiles(net), false); return r.estimate === null ? Infinity : r.estimate; }
function busyShare() { const now = performance.now(); S.busy = S.busy.filter(b => b[1] > now - 10000); return S.busy.reduce((s, b) => s + (b[1] - b[0]), 0) / 10000; }
function report(type) {
  self.postMessage({ type, best: S.best && { avgTravelTime: S.best.avg, network: asTiles(S.best.net) }, evaluated: S.evaluated,
    sinceBetter: S.sinceBetter, restarts: S.restarts, slow: S.slow, rng: S.rng,
    timings: S.timings.slice(-20), fullScores: S.fullScores, drawn: S.drawn,
    editedRoutesInBest: S.best ? S.best.net.filter(x => x.r >= S.poolSize).length : 0, drawMs: Math.round(S.drawMs), minEstimate: S.minEstimate, invalid: S.invalid, currentEstimate: S.currentEst, bestEstimate: S.bestEst,
    elite: S.elite.map(asTiles) });
}
async function step() {
  const t0 = performance.now();
  let cand = null;
  for (let tries = 0; tries < 20 && !cand; tries++) {
    cand = neighbour(S.current);
    if (cand && (served(cand) & S.allPlaces) !== S.allPlaces) cand = null;   // every place stays served
  }
  if (!cand) return;
  const est = await estimate(cand);
  S.evaluated++; S.sinceBetter++; S.allowance -= 1;
  if (!Number.isFinite(est)) S.invalid++; else if (est < S.minEstimate) S.minEstimate = est;
  const T = T0 * Math.pow(COOL, S.evaluated);
  if (Number.isFinite(est) && (est < S.currentEst || rand() < Math.exp(-(est - S.currentEst) / Math.max(T, 1e-9)))) { S.current = cand; S.currentEst = est; }
  const key = netKey(cand);
  // While the player is ahead, the planner's number moves only when it beats
  // the player's best (owner, 2026-12-25): searching from the player's
  // networks, it would otherwise creep up to them and show the player's
  // own work as its score. A full score is then worth it only near the
  // player's network.
  const playerAhead = S.best && S.playerBest < S.best.avg - AHEAD_MARGIN;
  const bar = playerAhead ? Math.min(S.bestEst, S.playerBestEst) : S.bestEst;
  if (Number.isFinite(est) && est < bar * (1 + FULL_MARGIN) && !S.fullDone.has(key)) {
    if (S.trace) console.log("rival full " + key);
    const r = await self.__rival.score(asTiles(cand), true);
    S.allowance -= FULL_SCORE_UNITS; S.fullScores++; S.timings.push(["full", Math.round(r.seconds * 1000), r.status, +est.toFixed(2)]);
    S.fullDone.set(key, r.avgTravelTime);
    if (r.status === "ok" && (!S.best || r.avgTravelTime < S.best.avg - 1e-9) && !(playerAhead && r.avgTravelTime >= S.playerBest - AHEAD_MARGIN)) {
      S.best = { avg: r.avgTravelTime, net: cand }; S.bestEst = est;
      S.sinceBetter = 0; S.restarts = 0; S.slow = false;
      report("best");
    }
  }
  if (S.sinceBetter >= STUCK_STEPS) {                        // stuck: restart, then slow down
    S.sinceBetter = 0; S.restarts++;
    const from = S.elite.concat(S.best ? [S.best.net] : []);
    let net = from.length ? from[pick(from.length)] : S.current;
    for (let k = 0; k < 3; k++) net = neighbour(net) || net;
    S.current = net; S.currentEst = await estimate(net);
    if (S.restarts >= RESTARTS_BEFORE_SLOW && !(S.playerBest < (S.best ? S.best.avg : Infinity))) S.slow = true;
  }
  S.busy.push([t0, performance.now()]);
}
async function loop() {
  if (S.running) return;
  S.running = true;
  try {
    while (S.allowance > 0) {
      // Never above the CPU ceiling: wait instead (a slow device falls behind).
      if (busyShare() > CPU_CEILING) { await new Promise(r => setTimeout(r, 200)); continue; }
      await step();
      await new Promise(r => setTimeout(r, 0));
    }
  } finally { S.running = false; }
}
const WEAK_START_SAMPLE = 60, WEAK_START_PERCENTILE = 0.8;
// A random network that serves every place: routes are added, each serving
// at least one place not yet served, until all are.
function randomCovering() {
  const net = [];
  let m = 0n;
  while ((m & S.allPlaces) !== S.allPlaces) {
    if (net.length >= Math.min(S.maxRoutes, S.buses)) return null;
    const fits = [];
    for (let r = 0; r < S.tiles.length; r++) if ((S.placesOf[r] & ~m & S.allPlaces) !== 0n && !net.some(x => x.r === r)) fits.push(r);
    if (!fits.length) return null;
    const r = fits[pick(fits.length)];
    net.push({ r, b: 1 }); m |= S.placesOf[r];
  }
  for (let b = net.length; b < S.buses; b++) net[pick(net.length)].b++;
  return net;
}
async function weakStart() {
  const found = [];
  for (let tries = 0; found.length < WEAK_START_SAMPLE && tries < 5000; tries++) {
    const net = randomCovering();
    if (!net) continue;
    const est = await estimate(net);
    if (Number.isFinite(est)) found.push({ net, est });
  }
  if (!found.length) throw new Error("no valid network in the route pool");
  found.sort((a, b) => a.est - b.est);
  return found[Math.min(found.length - 1, Math.floor(found.length * WEAK_START_PERCENTILE))].net;
}
async function start(msg) {
  S.buses = self.__rival.info().buses; S.maxRoutes = self.__rival.maxRoutes();
  S.allPlaces = (1n << BigInt(self.__rival.info().places)) - 1n;
  if (msg.tuning && msg.tuning.T0 > 0) T0 = msg.tuning.T0;
  S.trace = !!msg.trace;
  (self.FREE_ROUTES[freeMapId] || []).forEach(sig => { const t = self.__rival.tilesOf(sig); if (t) routeIndex(t); });
  S.poolSize = S.tiles.length;
  const saved = msg.saved || null;
  // The player's best on this map from the saved progress, so the rule above
  // holds after a reload too.
  if (Number.isFinite(msg.playerBest)) S.playerBest = Math.min(S.playerBest, msg.playerBest);
  S.rng = saved && saved.rng || (Number(freeMapId) * 2654435761) >>> 0;
  const toNet = n => n.map(x => ({ r: routeIndex(x.tiles), b: x.buses }));
  // The rival starts from a weak network (owner, 2026-12-12), so its number
  // improves in sight of the player: the one at WEAK_START_PERCENTILE of the
  // static estimate among a seeded sample of valid networks from the pool.
  // The reference network stays the soak network; it is not a restart
  // point, which would hand the rival the pool's best at once.
  const tw = performance.now();
  S.elite = saved && saved.elite && saved.elite.length ? saved.elite.map(toNet) : [await weakStart()];
  S.timings.push(["weakStart", Math.round(performance.now() - tw)]);
  if (saved && saved.best) { S.best = { avg: saved.best.avgTravelTime, net: toNet(saved.best.network) }; S.bestEst = await estimate(S.best.net); }
  if (saved) { S.evaluated = saved.evaluated || 0; S.sinceBetter = saved.sinceBetter || 0; S.restarts = saved.restarts || 0; S.slow = !!saved.slow; }
  S.current = S.best ? S.best.net : S.elite[0]; S.currentEst = await estimate(S.current);
  if (!S.best) {                                             // the reference network is the first best
    const r = await self.__rival.score(asTiles(S.current), true);
    S.timings.push(["firstFull", Math.round(r.seconds * 1000), r.status]);
    if (r.status === "ok") { S.best = { avg: r.avgTravelTime, net: S.current }; S.bestEst = S.currentEst; S.fullDone.set(netKey(S.current), r.avgTravelTime); }
  }
  report("best");
}
// A network the player scored: its routes join the pool, it joins the elite,
// and the search moves there (a fresh place to search from).
async function playerNetwork(msg) {
  const net = msg.network.map(x => ({ r: routeIndex(x.tiles), b: x.buses }));
  if (!S.elite.some(e => netKey(e) === netKey(net))) S.elite.push(net);
  if (S.elite.length > 20) S.elite.splice(1, 1);
  S.current = net; S.currentEst = await estimate(net);
  if (Number.isFinite(msg.avgTravelTime) && msg.avgTravelTime <= S.playerBest) { S.playerBest = msg.avgTravelTime; S.playerBestEst = S.currentEst; } S.sinceBetter = 0; S.restarts = 0; S.slow = false;
}

// Messages are handled one after another (init must finish before start);
// the search loop itself runs alongside, between its own pauses.
let queue = Promise.resolve();
self.onmessage = function (e) { queue = queue.then(() => handle(e)); };
async function handle(e) {
  const msg = e.data || {};
  try {
    if (msg.type === "init") self.postMessage({ type: "ready", info: await init(msg) });
    else if (msg.type === "score") self.postMessage(Object.assign({ type: "scored", id: msg.id }, await self.__rival.score(msg.network, !!msg.full)));
    else if (msg.type === "pool") self.postMessage({ type: "pool", routes: (self.FREE_ROUTES[freeMapId] || []).map(s => self.__rival.tilesOf(s)) });
    else if (msg.type === "start") await start(msg);
    // One second of visible play: that second's effort (slower when stuck,
    // but never while the player is ahead).
    else if (msg.type === "tick") {
      const ahead = S.playerBest < (S.best ? S.best.avg : Infinity);
      if (ahead) S.slow = false;
      S.allowance = Math.min(S.allowance + (msg.seconds || 1) * RATE_UNITS_PER_MIN / 60 * (S.slow ? SLOW_FACTOR : 1), RATE_UNITS_PER_MIN);
      loop();
    }
    else if (msg.type === "player") await playerNetwork(msg);
    else if (msg.type === "status") report("status");
  } catch (err) {
    self.postMessage({ type: "error", id: msg.id, message: String(err && err.stack || err) });
  }
};
