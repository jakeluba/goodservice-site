/* The simulation in a Web Worker (docs/FREE_PLAY.md, "Plan: the simulation
   in a worker", stage 3). Started by maps/sim-worker-page.js:

     new Worker("maps/sim-worker.js")
     post {t: "init", gameUrl, mapFile, mapId, free}

   It fetches the game page and runs its inline scripts against a stub DOM,
   as the rival planner's worker does (maps/free-play-rival-worker.js), with
   the current map and the modules the simulation uses (the car module and
   its data, the passenger arrivals: the list diagnostics/headless_game.js
   loads). Then maps/sim-remote.js's attachSimulation takes over: the page's
   messages are its entries and state, and it steps to real time, 0.05 s at
   a time, posting each step's copy. Until a level has come from the page it
   does not step. {t: "ready"} or {t: "failed", error} answers the init. */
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
const loadListeners = [];
self.addEventListener = function (type, fn) { if (type === "load") loadListeners.push(fn); };
try { Object.defineProperty(self, "localStorage", { value: { getItem: () => null, setItem() {}, removeItem() {} } }); } catch (e) {}

// What maps/index.js provides to the page (it cannot run here: document.write).
let freeMapId = null;
self.LEVEL_POOLS = [[], [], [], [], []];
self.FREE_MAPS = [];
self.registerGameMap = function (i, spec) { if (spec.cityTiles) spec.cityTiles.climate = spec.climate || "temperate"; (self.LEVEL_POOLS[i] = self.LEVEL_POOLS[i] || []).push(spec); };
self.registerFreeMap = function (spec) { if (spec.cityTiles) spec.cityTiles.climate = spec.climate || "temperate"; self.FREE_MAPS.push(spec); };
self.freePlayMapRequested = function () { return freeMapId; };
self.tierModeRequested = function () { return false; };

// Messages before the simulation is attached wait here, in order.
const early = [], handlers = [];
let sim = null;
const link = { send: function (m) { self.postMessage(m); }, onMessage: function (h) { handlers.push(h); } };
self.onmessage = function (e) {
  const m = e.data;
  if (m && m.t === "init") { init(m).catch(function (err) { self.postMessage({ t: "failed", error: String(err && err.stack || err) }); }); return; }
  if (!sim) { early.push(m); return; }
  // For checks only (maps/sim-worker-page.js simWorkerFailForChecks): a
  // failure after the start, of either kind the page must survive.
  if (m && m.t === "failForChecks") {
    if (m.how === "throw") setTimeout(function () { throw new Error("a failure for the checks"); }, 0);
    else if (m.how === "step") sim.step = function () { throw new Error("a failure for the checks in a step"); };
    else handlers.forEach(function (h) { h({ t: "entry", name: "noSuchEntryForChecks", args: [] }); });
    return;
  }
  handlers.forEach(function (h) { h(m); });
};

async function init(m) {
  freeMapId = m.free ? String(m.mapId) : null;
  const here = function (rel) { return new URL(rel, self.location.href).href; };
  // Revalidated, not tagged: the page's tags for these files are not here.
  const text = async function (url) { const r = await fetch(url, { cache: "no-cache" }); if (!r.ok) throw new Error(url + ": " + r.status); return r.text(); };
  const html = await text(new URL(m.gameUrl, self.location.href).href);
  const inline = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi), x => x[1]).join("\n");
  importScripts(here(m.mapFile.replace(/^maps\//, "")));
  // One script, as the rival planner's worker evaluates the game: the lets of
  // an evaluated script are its own, so every module that reads the game's
  // must be in it. The order is the page's: the car module and its data
  // before the game, the free-play scorer and the simulation's link after.
  const before = ["city-scenery.js", "private-car-data.js"], cars = ["private-car-art.js", "kerb-trees.js", "private-car-traffic.js",
    "passenger-arrival-process.js"], after = ["free-play-score.js", "sim-replica.js", "sim-restore.js", "sim-remote.js"];
  const load = function (names) { return Promise.all(names.map(function (n) { return text(here(n)); })); };
  const parts = (await load(before)).concat(["self.cityCarSprites = { data: cityCarSpriteData, load: function () { return Promise.resolve(); } };"],
    await load(cars), [inline], await load(after), [BOOT]);
  (0, eval)(parts.join("\n;\n"));
  sim = await self.__simBoot(link);
  self.postMessage({ t: "ready" });
  early.splice(0).forEach(function (msg) { handlers.forEach(function (h) { h(msg); }); });
  run();
}
// The end of the one script: the game's first load done, the arrivals hooked
// on as the page's load event does, then the simulation's side of the link.
const BOOT = `self.__simBoot = async function (link) {
  await window.__initialLoadPromise;
  privateCarTraffic.draw = function () {};   // nothing is drawn here
  __loadListeners.splice(0).forEach(function (fn) { fn(); });
  return GoodServiceSimRemote.attachSimulation(link);
};`;
self.__loadListeners = loadListeners;

// Real time, as the page's frame driver keeps it (simulationStepBegin and
// slicedSimulationFrame in the game): 0.05 s steps; behind by more than the
// lag window, the time owed is let go and the city runs slower.
const STEP_MS = 50, LAG_WINDOW_MS = 1000, MAX_STEPS_AT_ONCE = 4;
let due = null;
const stats = { ms: 0, steps: 0, maxMs: 0, droppedMs: 0, maxGapMs: 0 };
let lastLoop = null;
// A turn of the loop; one that fails (a step that throws) is reported to the
// page, which takes the simulation back (owner's review of #576): an async
// loop's failure fires no onerror, and the city stood still without a word.
function run() {
  loop().catch(function (err) { self.postMessage({ t: "failed", error: String(err && err.stack || err) }); });
}
async function loop() {
  await sim.idle();
  const now = performance.now();
  if (!sim.hasLevel()) { due = null; setTimeout(run, STEP_MS); return; }
  if (due === null) due = now;
  // The time owed past the lag window is let go: counted, with the longest
  // pause between two turns of this loop, so a lost stretch can be told from
  // slow steps (worker stage 5's soak).
  if (lastLoop !== null) stats.maxGapMs = Math.max(stats.maxGapMs, now - lastLoop);
  lastLoop = now;
  if (now - due > LAG_WINDOW_MS) { stats.droppedMs += now - due - LAG_WINDOW_MS; due = now - LAG_WINDOW_MS; }
  let n = 0;
  while (due <= now && n < MAX_STEPS_AT_ONCE) {
    const t0 = performance.now();
    sim.step(STEP_MS / 1000);
    const ms = performance.now() - t0;
    stats.ms += ms; stats.steps++; if (ms > stats.maxMs) stats.maxMs = ms;
    due += STEP_MS; n++;
    await sim.idle();
  }
  // Every 100 steps: what a step costs here and how far behind real time the city is.
  if (stats.steps >= 100) {
    // Also the slowest step, and the messages and entries over 100 ms.
    self.postMessage({ t: "stats", msPerStep: +(stats.ms / stats.steps).toFixed(2), maxStepMs: Math.round(stats.maxMs),
      behindMs: Math.max(0, Math.round(performance.now() - due)), droppedMs: Math.round(stats.droppedMs), maxGapMs: Math.round(stats.maxGapMs), slow: sim.takeSlow() });
    stats.ms = 0; stats.steps = 0; stats.maxMs = 0; stats.droppedMs = 0; stats.maxGapMs = 0;
  }
  setTimeout(run, Math.max(0, due - performance.now()));
}
