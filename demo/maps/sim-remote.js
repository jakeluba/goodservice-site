/* The simulation apart from the page (docs/FREE_PLAY.md, "Plan: the
   simulation in a worker", stage 3). Two sides, joined by a link
   ({send(message), onMessage(handler)}: a Worker's postMessage, or a direct
   call in the Node tests):

   - attachSimulation(link), where the simulation runs: it takes the page's
     state (network, timetables, flags: simulationPageRoots) as a copy, runs
     the page's entries (SIMULATION_ENTRIES) when they arrive, in order, and
     after each step() sends the copy of its own state (maps/sim-replica.js)
     and the step's events. The page's own logic (drawing, scoring, the
     controls) is switched off there: it runs on the page.
   - attachPage(link), on the page: animate() draws without stepping
     (SIMULATION_REMOTE.frame), each entry is sent instead of run, and the
     simulation's copies and events are applied as they come. The page runs
     no entry itself: the next copy carries only what changed where the
     simulation runs.

   Messages, page to simulation: {t:"level", idx, mapId, variant, free},
   {t:"page", diff}, {t:"entry", name, args}, {t:"sync", n}. Simulation to
   page: {t:"sim", diff, events}, after a sync with synced: n (no step). An entry's argument is a primitive, {u:1}, a
   route of the network {wrapper: id}, its shape {routeOf: id}, its shape
   before the last edit {previousRouteOf: id}, or a copied object {copy: id}. */
(function (root) {
  "use strict";
  const R = root.GoodServiceSimReplica;
  const ctx = function () { return root.simulationRemoteContext(); };
  const isPrim = function (v) { return v === null || (typeof v !== "object" && typeof v !== "function"); };
  function entryHolder(name) {
    const dot = name.indexOf(".");
    return dot > 0 ? { holder: root[name.slice(0, dot)], key: name.slice(dot + 1) } : { holder: root, key: name };
  }

  // ---- where the simulation runs -------------------------------------
  function attachSimulation(link) {
    // The page's logic stays on the page: drawing, scoring, the controls and
    // the level's checks would run the entries a second time here.
    const quiet = function () {};
    ["render", "renderMap", "renderEdit", "renderControls", "refreshLevelLabel", "clearLevelGuiForLoad",
      "showBlockedActionHint", "updateClockBadge", "updateNextDepartureLabels"].forEach(function (n) { if (typeof root[n] === "function") root[n] = quiet; });
    root.computeScore = function () { return Promise.resolve(null); };
    root.verifyParWitness = function () { return Promise.resolve(ctx().PAR || 0); };
    root.freePlayExpectation = function () { return { od: null, avg: null }; };
    if (root.GoodServiceProgress) root.GoodServiceProgress = null;
    // The step's uses of the page come back to it as events.
    let events = [];
    let writer = null;
    const encodeRoute = function (r) {
      if (ctx().routes.indexOf(r) >= 0) return { wrapper: r.id };
      return { copy: writer.idFor(r) };
    };
    root.showReturnedBus = function () { events.push(["showReturnedBus"]); };
    root.updateBusTransitionStatus = function () { events.push(["transitionStatus"]); };
    root.GoodServiceAudio = { stop: function (r, nid) { events.push(["stopServed", encodeRoute(r), nid]); } };
    // The saved simulation's restore, done here: the page hears with the copy
    // that holds its result (maps/sim-save.js; review of #633).
    root.__simRestoreDone = function (result) { events.push(["simRestored", result]); };
    // The meter is the page's; here it only hears of car trips.
    root.GoodServiceHappiness = { reset: quiet, update: quiet, available: function () { return false; }, passed: function () { return false; },
      noteCarTrip: function (o, d, share) { events.push(["carTrip", o, d, share]); } };

    const pageReader = R.createReader(root.simulationLevelRoots, root.setSimulationPageRoot);
    writer = R.createWriter(root.simulationReplicaRoots, root.simulationSharedRoots, root.simulationSharedKey);
    function decodeArg(a) {
      if (isPrim(a)) return a;
      if (a.u) return undefined;
      if (a.wrapper !== undefined) return ctx().routes.find(function (r) { return r.id === a.wrapper; });
      if (a.routeOf !== undefined) { const r = ctx().routes.find(function (x) { return x.id === a.routeOf; }); return r && r.route; }
      if (a.previousRouteOf !== undefined) return ctx().SIMULATION_PREVIOUS_ROUTES.get(a.previousRouteOf);
      if (a.copy !== undefined) return writer.objectOf(a.copy);
      throw new Error("simulation: an entry argument it cannot read: " + JSON.stringify(a));
    }
    let queue = Promise.resolve(), hasLevel = false;
    // Entries handled so far: each copy says how many it includes.
    let handledEntries = 0;
    function handle(m) {
      if (m.t === "page") { pageReader.apply(m.diff); return; }
      if (m.t === "level") {
        const c = ctx(), pool = (m.free ? c.FREE_MAPS : c.LEVEL_POOLS[m.idx]) || [];
        const lv = m.free ? pool.find(function (x) { return String(x.mapId) === String(m.mapId); }) : pool[m.variant];
        if (!lv) throw new Error("simulation: no map " + m.mapId);
        c.sessionLevelPicks[m.idx] = lv;
        return root.loadLevel(m.idx).then(function () { hasLevel = true; });
      }
      // The page waits for this before it reads the simulation's state to
      // decide something (computeScore): a copy as it stands after the
      // entries before it, without a step.
      if (m.t === "sync") { link.send({ t: "sim", diff: writer.diff(), events: outgoing(), synced: m.n, entries: handledEntries }); return; }
      if (m.t === "entry") {
        const e = entryHolder(m.name);
        const out = e.holder[e.key].apply(e.holder, m.args.map(decodeArg));
        handledEntries++;
        return out;
      }
    }
    // The events since the last copy, and whether the waiting passengers changed.
    function outgoing() {
      if (root.takeTravelersDirty()) events.push(["travelersDirty"]);
      return events.splice(0);
    }
    // What took over 100 ms here (a message, an entry), for the worker's stats.
    let slow = [];
    function timed(m) {
      const t0 = root.performance.now(), done = function () {
        const ms = root.performance.now() - t0;
        if (ms > 100) slow.push([m.t === "entry" ? m.name : m.t, Math.round(ms)]);
      };
      const r = handle(m);
      if (r && typeof r.then === "function") return r.then(function (v) { done(); return v; });
      done();
      return r;
    }
    // A batch (the page's messages of one edit) is handled whole, in order,
    // before the next step.
    // A message that throws is reported to the page, which takes the
    // simulation back, not left to reject the queue, after which nothing
    // more was handled and the city stood still without a word.
    link.onMessage(function (m) {
      queue = queue.then(function () {
        if (m.t !== "batch") return timed(m);
        return m.list.reduce(function (p, x) { return p.then(function () { return timed(x); }); }, Promise.resolve());
      }).catch(function (err) {
        if (root.console) root.console.error("Simulation worker: a message failed: " + (err && err.stack || err));
        // The page takes the simulation back (maps/sim-worker-page.js) and
        // ends this worker; meanwhile nothing more is handled or stepped.
        link.send({ t: "failed", error: String(err && err.stack || err) });
        return new Promise(function () {});
      });
    });
    return {
      writer: writer,   // for checks and diagnostics
      // A level has come from the page: the step may run.
      hasLevel: function () { return hasLevel; },
      // The slow work since the last call, and from then on none.
      takeSlow: function () { const s = slow; slow = []; return s; },
      // Everything sent so far has been handled (the Node tests wait on it).
      idle: function () { return queue; },
      // One 0.05 s step, as animate() runs one, then its copy and events.
      step: function (dt) {
        dt = dt || 0.05;
        root.advanceSimulationClock(dt);
        const now = root.gameClockMs();
        root.updateWalkingTravelers(now);
        root.updateWalkingDots(now);
        root.updateBusPhysics(dt);
        root.spawnTravelers(dt);
        root.recordSimulationViews();
        const diff = writer.diff();
        link.send({ t: "sim", diff: diff, events: outgoing(), entries: handledEntries });
      }
    };
  }

  // ---- on the page ----------------------------------------------------
  function attachPage(raw) {
    // What the page sends in one go (one edit: its state, its entries) goes
    // as one message, so the simulation never steps in the middle of an
    // edit. Undo gave a route back with no buses, sent a returning bus to it,
    // then counted the bus: stepping between, the simulation released the bus
    // from a route that had none (ensureBusStates), and the route's bus never
    // came (tools/check-sim-worker-edits.cjs, three runs in nine).
    let outbox = null;
    const link = { onMessage: raw.onMessage, send: function (m) {
      if (!outbox) {
        outbox = [];
        Promise.resolve().then(function () { const list = outbox; outbox = null; raw.send(list.length === 1 ? list[0] : { t: "batch", list: list }); });
      }
      outbox.push(m);
    } };
    const reader = R.createReader(root.simulationSharedRoots, root.setSimulationReplicaRoot);
    const pageWriter = R.createWriter(root.simulationPageRoots, root.simulationLevelRoots,
      function () { return String(ctx().currentLevelIndex); }, { once: ["gridPath", "edges", "tileSeq", "alignment", "lastFeasibleResult"] });
    // Sent once, never diffed again: a built route's grid path, edges and
    // tiles, a timetable's free-phase alignment and the passengers' plans
    // (lastFeasibleResult). Each is replaced, never changed once made.
    // Diffed each frame they were 110 ms of a frame on 16501 (docs/FREE_PLAY.md,
    // worker stage 4); the test's copy of the page checks that they hold.
    // The network's shapes as last sent, to name a reshaped route's old one.
    const sentShape = new Map(), previousShape = new Map();
    function sendPage() {
      ctx().routes.forEach(function (r) {
        const was = sentShape.get(r.id);
        if (was && was !== r.route) previousShape.set(r.id, was);
        sentShape.set(r.id, r.route);
      });
      const diff = pageWriter.diff();
      if (diff.objs.length || diff.gone.length || Object.keys(diff.roots).length) link.send({ t: "page", diff: diff });
    }
    function sendLevel() {
      const c = ctx(), idx = c.currentLevelIndex, lv = c.sessionLevelPicks[idx];
      const free = !!lv && lv.mode === "free";
      link.send({ t: "level", idx: idx, mapId: lv && lv.mapId, free: free,
        variant: free ? null : ((c.LEVEL_POOLS || [])[idx] || []).indexOf(lv) });
      sentShape.clear(); previousShape.clear();
    }
    function encodeArg(v) {
      if (v === undefined) return { u: 1 };
      if (isPrim(v)) return v;
      const routes = ctx().routes;
      for (let i = 0; i < routes.length; i++) {
        if (routes[i] === v) return { wrapper: v.id };
        if (routes[i].route === v) return { routeOf: routes[i].id };
      }
      for (const [id, shape] of previousShape) if (shape === v) return { previousRouteOf: id };
      const copy = reader.idOf(v);
      if (copy !== undefined) return { copy: copy };
      throw new Error("page: an entry argument the simulation cannot know");
    }
    const originals = [];   // [holder, key, the page's own entry]
    // Entries sent that no copy includes yet, oldest first.
    const unconfirmed = [];
    ctx().SIMULATION_ENTRIES.forEach(function (name) {
      const e = entryHolder(name);
      if (!e.holder || typeof e.holder[e.key] !== "function") return;
      const own = e.holder[e.key];
      originals.push([e.holder, e.key, own]);
      e.holder[e.key] = function () {
        const args = Array.prototype.slice.call(arguments);
        // Kept until a copy includes it, with the page's state it was made
        // with (routes and their values, timetables), not just the routes:
        // a bus taken off and given back before a copy replayed the first
        // entry with the second's allocation (owner's review of #576).
        const wrappers = args.filter(function (a) { return a && typeof a === "object" && a.route && a.id !== undefined; });
        unconfirmed.push({ seq: sentEntries + 1, holder: e.holder, own: own, args: args, state: root.captureSimulationPageState(wrappers) });
        // A new map: the simulation loads it too, before anything after it.
        if (name === "resetSimulationForLevel") sendLevel();
        sendPage();
        link.send({ t: "entry", name: name, args: args.map(encodeArg) });
        sentEntries++;
        // The page's answer from its copy (changeBuses asks it), less the
        // returning buses its calls not yet in the copy have claimed: several
        // buses added in one go were each told yes for the same returning bus,
        // and four of sixteen never came. The same choice as the game's own:
        // the route's own returning bus, else the first.
        if (name === "reassignReturningBus") {
          claims = claims.filter(function (c) { return c.seq > copiedEntries; });
          const free = ctx().RETIRING_ROUTES.filter(function (x) { return x.replacesRouteId === null && !claims.some(function (c) { return c.entry === x; }); });
          const e = free.find(function (x) { return x.homeRouteId === args[0]; }) || free[0] || null;
          if (e) claims.push({ entry: e, seq: sentEntries });
          return !!e;
        }
        return undefined;
      };
    });
    let appliedAt = -Infinity;
    const handlers = {
      travelersDirty: function () { root.markTravelersDirty(); },
      showReturnedBus: function () { if (typeof root.showReturnedBus === "function") root.showReturnedBus(); },
      transitionStatus: function () { if (typeof root.updateBusTransitionStatus === "function") root.updateBusTransitionStatus(); },
      stopServed: function (r, nid) {
        const route = r.wrapper !== undefined ? ctx().routes.find(function (x) { return x.id === r.wrapper; }) : reader.decode({ r: r.copy });
        if (root.GoodServiceAudio && route) root.GoodServiceAudio.stop(route, nid);
      },
      simRestored: function (result) { if (root.GoodServiceSimSave && root.GoodServiceSimSave.restored) root.GoodServiceSimSave.restored(result); },
      carTrip: function (o, d, share) {
        const h = root.GoodServiceHappiness;
        if (h && h.noteCarTrip && root.privateCarTraffic) h.noteCarTrip(o, d, share, root.privateCarTraffic.carTripShareAt(o, d));
      }
    };
    const waiting = new Map();
    // A copy a scoring waits for is drawn first, then the scoring goes on:
    // after the next frame, which shows it (an edit's effect on screen before
    // the search; at 4x it waited 1.2 s behind the search), or after 250 ms
    // with no frame (a hidden page, the Node tests).
    let shown = [];
    function afterFrame(done) {
      let called = false;
      const go = function () { if (!called) { called = true; done(); } };
      shown.push(go);
      setTimeout(go, 250);
    }
    let syncs = 0;
    link.onMessage(function (m) {
      if (m.t !== "sim") return;
      reader.apply(m.diff);
      // The save of the simulation follows the same copies (maps/sim-save.js).
      if (root.GoodServiceSimSave) root.GoodServiceSimSave.copied(m.diff);
      if (m.entries !== undefined) {
        copiedEntries = m.entries;
        while (unconfirmed.length && unconfirmed[0].seq <= copiedEntries) unconfirmed.shift();
      }
      if (m.synced === undefined) {
        root.recordSimulationViews();     // drawn between this step and the last (visual only)
        appliedAt = root.performance.now();
      }
      m.events.forEach(function (ev) { const h = handlers[ev[0]]; if (h) h.apply(null, ev.slice(1)); });
      if (m.synced !== undefined && waiting.has(m.synced)) { const done = waiting.get(m.synced); waiting.delete(m.synced); afterFrame(done); }
    });
    // The simulation's state after every entry sent so far, here. Only when
    // the copy does not yet include every entry sent and there are buses to
    // have changed (a level's first scoring has none: it waits for nothing,
    // and its scoring runs in the same order as in the page alone). Counted,
    // not flagged: a copy the simulation made before an entry reached it
    // could arrive after the entry went and clear a flag, and the page then
    // read a fleet without the bus it had just retired (Undo of a removed
    // route gave the route a bus that was not there to give).
    let sentEntries = 0, copiedEntries = 0;
    // Returning buses claimed by reassignReturningBus calls the copy does
    // not yet include: [{entry, seq}].
    let claims = [];
    function sync() {
      sendPage();
      const c = ctx(), buses = c.RETIRING_ROUTES.length > 0 || c.routes.some(function (r) { return (r.busStates || []).length > 0; });
      if (copiedEntries >= sentEntries || !buses) return null;
      const n = ++syncs;
      return new Promise(function (resolve) { waiting.set(n, resolve); link.send({ t: "sync", n: n }); });
    }
    const remote = root.SIMULATION_REMOTE = {
      // A frame: the page's state goes first if it changed, then the visual time.
      frame: function (now) {
        sendPage();
        if (shown.length) { const list = shown; shown = []; setTimeout(function () { list.forEach(function (go) { go(); }); }, 0); }
        const step = ctx().SIM_STEP_MS, a = Math.max(0, Math.min(1, (now - appliedAt) / step));
        root.simViewAlpha = a;
        return root.simShownClockMs - (1 - a) * step;
      },
      sendPage: sendPage,
      sync: sync,
      // The worker failed after it started (owner's review of #576): the page
      // takes the simulation back from its copy, which holds the whole state
      // the step reads (the traffic clock too), and steps it itself from the
      // next frame. Its own entries come back; nothing more is sent or read.
      detach: function () {
        originals.forEach(function (o) { o[0][o[1]] = o[2]; });
        originals.length = 0;
        // Entries the copy does not include yet (the worker failed with an
        // edit on its way): done again here, in order, with the page's own
        // entries and the page's state each was made with, so the state is
        // the one the worker would have reached. A route removed just before
        // a failure lost its buses and riders (owner's review of #576).
        unconfirmed.splice(0).forEach(function (u) {
          const was = root.swapSimulationPageState(u.state);
          try { u.own.apply(u.holder, u.args); }
          catch (err) { if (root.console) root.console.warn("Simulation worker: an edit could not be done again in the page.", err); }
          finally { root.swapSimulationPageState(was); }
        });
        raw.send = function () {};
        if (root.SIMULATION_REMOTE === remote) root.SIMULATION_REMOTE = undefined;
        root.simViewAlpha = 1;
        if (typeof root.markTravelersDirty === "function") root.markTravelersDirty();
        waiting.forEach(function (done) { done(); });
        waiting.clear();
      },
      // Attached after the level loaded (maps/sim-worker-page.js): the
      // simulation loads the same level and takes the page's state from here.
      start: function () { sendLevel(); sendPage(); },
      reader: reader   // for checks and diagnostics
    };
    return root.SIMULATION_REMOTE;
  }

  root.GoodServiceSimRemote = { attachSimulation: attachSimulation, attachPage: attachPage };
})(typeof window !== "undefined" ? window : globalThis);
