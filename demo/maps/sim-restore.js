/* The simulation put back from its save (DECISIONS.md 2026-12-29, "The
   simulation is saved too"). The save is written by maps/sim-save-worker.js
   and the decision to put it back is maps/sim-save.js's; this is the entry
   that does it, GoodServiceSimRestore.restore(key), one of the simulation's
   entries (SIMULATION_ENTRIES), so that with the simulation in its worker it
   runs there (maps/sim-remote.js), and loaded there too (maps/sim-worker.js).

   The save is the simulation's copy (maps/sim-replica.js) as one message,
   JSON with the numbers JSON cannot carry as tags ({$n: "Infinity"}),
   gzipped. Its references into shared data are markers ({$shared: path}),
   found here in this page's level data and network. The network was put back
   first under the same route ids (maps/network-keep.js); a save whose
   network is not the one on the map, or a marker found nowhere, puts nothing
   back.

   What the copy does not carry, measured by diagnostics/sim_save_probe.cjs
   (docs/measurements/sim-save/README.md):
   - The car module and the passenger arrivals take a new waiting object for a
     new level and start again. The page's object is kept, with the save's
     passengers in it.
   - The arrivals' schedule is the module's own: it starts again from the
     restored clock, a fresh wait for each place, as at a level load
     (arrivals are memoryless). Doing so resets the cars, which are given back
     the save's afterwards.
   - The car module's driveway owners and gridlock recovery start empty.
   Display and simulation state only: nothing here feeds scoring. */
(function (root) {
  "use strict";
  const DB = "goodService.sim", STORE = "saves", VERSION = 1;

  function open() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error("no IndexedDB")); return; }
      const req = root.indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function request(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
        let out;
        if (req) req.onsuccess = function () { out = req.result; };
        tx.oncomplete = function () { db.close(); resolve(out); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      });
    });
  }
  const get = function (key) { return request("readonly", function (s) { return s.get(key); }); };
  const put = function (key, value) { return request("readwrite", function (s) { s.put(value, key); }); };
  const remove = function (key) { return request("readwrite", function (s) { s.delete(key); }); };
  const keys = function () { return request("readonly", function (s) { return s.getAllKeys(); }); };

  // The numbers JSON cannot carry, as tags and back.
  function replacer(k, v) { return typeof v === "number" && (!Number.isFinite(v) || Object.is(v, -0)) ? { $n: Object.is(v, -0) ? "-0" : String(v) } : v; }
  function reviver(k, v) { return v && typeof v === "object" && typeof v.$n === "string" && Object.keys(v).length === 1 ? Number(v.$n) : v; }
  function gzip(text) { return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob(); }
  function gunzip(blob) { return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text(); }

  // The network as the save names it: each route's ids, tiles and buses, in order.
  function networkOf(list) {
    return list.map(function (r) {
      return { ui: r.id, route: r.route.id, buses: r.buses, tiles: r.route.tileSeq.map(function (t) { return t[0] + "," + t[1]; }).join(";") };
    });
  }
  function sameNetwork(a, b) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every(function (x, i) {
      const y = b[i]; return x.ui === y.ui && x.route === y.route && x.buses === y.buses && x.tiles === y.tiles;
    });
  }

  // Every marker in the graph replaced by what its path names here; false if one names nothing.
  function resolveMarkers(rootsByName) {
    const R = root.GoodServiceSimReplica, shared = root.simulationSharedRoots();
    const seen = new Set(), stack = [];
    let ok = true;
    const isMarker = function (v) { return v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.$shared) && Object.keys(v).length === 1; };
    const find = function (m) { const v = R.resolvePath(shared, m.$shared); if (v === undefined) ok = false; return v; };
    const fix = function (v) { if (isMarker(v)) return find(v); if (v && typeof v === "object") stack.push(v); return v; };
    Object.keys(rootsByName).forEach(function (k) { rootsByName[k] = fix(rootsByName[k]); });
    while (stack.length) {
      const o = stack.pop();
      if (seen.has(o)) continue;
      seen.add(o);
      if (o instanceof Map) { Array.from(o.entries()).forEach(function (e) { o.set(e[0], fix(e[1])); }); continue; }
      if (o instanceof Set) { Array.from(o).forEach(function (v) { if (isMarker(v)) { o.delete(v); o.add(find(v)); } else fix(v); }); continue; }
      Object.keys(o).forEach(function (k) { o[k] = fix(o[k]); });
    }
    return ok;
  }

  // The state put in place, as the worker's hand-back puts its copy
  // (maps/sim-remote.js detach), with the two module fixes above.
  function install(got) {
    if (typeof root.flushSimulationStep === "function") root.flushSimulationStep();
    const cars = root.privateCarTraffic;
    // The game's lets (one global scope for classic scripts, one eval in the worker).
    const ownWaiting = WAITING_TRAVELERS;
    Object.keys(got).forEach(function (name) {
      if (name === "waiting" || name === "cars" || name === "trafficTime") return;
      root.setSimulationReplicaRoot(name, got[name]);
    });
    Object.keys(ownWaiting).forEach(function (k) { delete ownWaiting[k]; });
    Object.assign(ownWaiting, got.waiting || {});
    root.setSimulationReplicaRoot("waiting", ownWaiting);
    // The arrivals start again on the restored clock (shown another waiting
    // object once), which resets the cars too; then they get the save's.
    WAITING_TRAVELERS = {};
    spawnTravelers(0);
    WAITING_TRAVELERS = ownWaiting;
    if (cars) {
      cars.syncPopulation();
      cars.adoptCars(got.cars || []);
      cars.setTrafficTime(got.trafficTime || 0);
    }
    // The cars' reset made starting traffic, which takes passenger ids: the
    // counters as saved, last.
    if (got.counters) root.setSimulationReplicaRoot("counters", got.counters);
    if (typeof root.markTravelersDirty === "function") root.markTravelersDirty();
    // Checks only (tools/check-sim-save.cjs): the state just put back, before a step.
    if (typeof root.__afterSimRestore === "function") root.__afterSimRestore();
  }

  // Puts the save of `key` back if it is this map's, with this network.
  // Resolves to what happened: "restored", or why not.
  function restore(key) {
    // In the simulation's worker the page hears what happened, with the copy
    // that holds it (maps/sim-remote.js).
    const told = function (r) { if (typeof root.__simRestoreDone === "function") root.__simRestoreDone(r); return r; };
    return get(key).then(function (rec) {
      if (!rec || !rec.meta || !rec.blob) return "none";
      const m = rec.meta, c = root.simulationRemoteContext();
      if (m.version !== VERSION) return "another version";
      const lv = c.sessionLevelPicks[c.currentLevelIndex];
      if (!lv || m.mapId !== String(lv.mapId)) return "another map";
      if (!sameNetwork(m.network, networkOf(c.routes))) return "another network";
      // The visit: the level, and its waiting object, made afresh at each
      // load. Checked again after the unzip, which the player can outlast by
      // opening another map or editing a route (review of #624).
      const visit = WAITING_TRAVELERS;
      const same = function () {
        const d = root.simulationRemoteContext();
        return d.sessionLevelPicks[d.currentLevelIndex] === lv && WAITING_TRAVELERS === visit && sameNetwork(m.network, networkOf(d.routes));
      };
      return gunzip(rec.blob).then(function (text) {
        if (!same()) return "changed meanwhile";
        const msg = JSON.parse(text, reviver), got = {};
        const reader = root.GoodServiceSimReplica.createReader(root.simulationSharedRoots, function (name, v) { got[name] = v; });
        reader.apply(msg);
        if (!resolveMarkers(got)) return "shared data not found";
        if (!same()) return "changed meanwhile";
        install(got);
        return "restored";
      });
    }).catch(function (err) {
      if (root.console) root.console.warn("Good Service: the saved simulation could not be put back; the city starts again.", err);
      return "failed";
    }).then(told);
  }

  root.GoodServiceSimRestore = { restore: restore, get: get, put: put, remove: remove, keys: keys, gzip: gzip, gunzip: gunzip,
    replacer: replacer, reviver: reviver, networkOf: networkOf, sameNetwork: sameNetwork, VERSION: VERSION };
})(typeof window !== "undefined" ? window : globalThis);
