/* A copy of the simulation's state, step by step (docs/FREE_PLAY.md, "Plan:
   the simulation in a worker", stage 2). The writer runs where the
   simulation runs and, after each step, diffs every object the simulation
   owns against what it sent last. The reader applies the changes to objects
   of the same shape where the copy is read (the page, in stage 3), so that
   the drawing, the sound and the interface read them under the usual names.
   Neither side runs the simulation's code: the writer only reads, the
   reader only writes its own copies.

   - Shared objects (level data, the page's network) are not copied. Both
     sides hold the same ones; a reference to one is sent as its path from a
     shared root, the same on both sides (sharedRoots).
   - A path the car module built is only read afterwards (ONCE): it is copied
     once, when first seen, and dropped when nothing refers to it any more.
   - Lazy caches on an object (DERIVED) are never sent: each side fills its own.
   - Visual fields (VISUAL) and DOM nodes are never sent; on the reader's
     side they stay on its copies, where the drawing keeps them.

   Message: { objs: [[id, kind, [key, value]...]], gone: [id...], roots:
   {name: value} }. kind: "o" object, "a" array, "m" Map, "s" Set (a Map or
   Set is sent whole when it changes). A value is a primitive, {u:1} for
   undefined, {r:id} for a copied object, {p:[...]} for a shared one.
   Keys a record no longer has are sent as [key] alone. */
(function (root) {
  "use strict";
  const VISUAL = new Set(["svgGroup", "lastRenderedSig", "seatShown", "bodyLean", "viewTrack", "element", "shownOpacity", "drawnAt",
    "debugLastRebuildAt", "debugPrevSig", "debugRebuildCount"]);
  const ONCE = new Set(["path", "stillPath", "departureLinePath", "departureSweep", "departureApproach", "mergeSweep"]);
  // Caches a function fills on the object when it needs them: a path's
  // collision boxes as a car reaches them, a light's stand-back for the
  // network's bus swings (lightStopPoint, read by the step only). Derived,
  // so never sent; the reader's side fills its own if it needs them.
  const DERIVED = new Set(["collisionBoxes", "standBackBuses", "standBack"]);
  // A car's coming turn caches its swept reservation as sweep (an object; a
  // route turn's sweep is its arc flag, a number, and stays).
  const derived = function (k, v) { return DERIVED.has(k) || (k === "sweep" && !!v && typeof v === "object"); };
  const isNode = function (v) { return !!v && typeof v === "object" && (v.nodeType !== undefined || v._children !== undefined); };
  const isPrim = function (v) { return v === null || (typeof v !== "object" && typeof v !== "function"); };
  const kindOf = function (o) { return Array.isArray(o) ? "a" : o instanceof Map ? "m" : o instanceof Set ? "s" : "o"; };

  // Every shared object by its first path from the shared roots, in one
  // fixed walk order, so both sides name it alike. paths: object -> path.
  function sharedIndex(roots) {
    const paths = new Map();
    const queue = [];
    Object.keys(roots).forEach(function (name) { queue.push([roots[name], [name]]); });
    // Read with a moving index, not shift(): shifting 80,000 items one by one
    // took 3 s on 16501 at every timetable change. The same order, the same paths.
    for (let qi = 0; qi < queue.length; qi++) {
      const item = queue[qi], v = item[0], at = item[1];
      queue[qi] = null;
      if (!v || typeof v !== "object" || isNode(v) || paths.has(v)) continue;
      paths.set(v, at);
      if (ArrayBuffer.isView(v)) continue;
      if (v instanceof Map) { let i = 0; v.forEach(function (x) { queue.push([x, at.concat(["#m", i++])]); }); continue; }
      if (v instanceof Set) { let i = 0; v.forEach(function (x) { queue.push([x, at.concat(["#s", i++])]); }); continue; }
      Object.keys(v).forEach(function (k) { if (typeof v[k] === "object") queue.push([v[k], at.concat([k])]); });
    }
    return paths;
  }
  function resolvePath(roots, at) {
    let v = roots[at[0]];
    for (let i = 1; i < at.length && v != null; i++) {
      if (at[i] === "#m" || at[i] === "#s") { v = Array.from(at[i] === "#m" ? v.values() : v)[at[++i]]; continue; }
      v = v[at[i]];
    }
    return v;
  }

  // simRoots(): {name: value} of the simulation's own state, read each step.
  // sharedRoots(): {name: value} of what both sides hold; read again when
  // sharedKey() changes (a new level, an edited network).
  // options.once: more keys whose objects are copied once (the page's built
  // routes, on the way from the page to the simulation).
  function createWriter(simRoots, sharedRoots, sharedKey, options) {
    const once = options && options.once ? new Set(Array.from(ONCE).concat(options.once)) : ONCE;
    const ids = new WeakMap();
    let nextId = 1, shared = null, sharedAt = null;
    const last = new Map();        // id -> Map(key -> encoded, as a string)
    // Paths copied once, as groups: a group is the objects first sent with
    // one path. groupOf: object -> its group's id; groups: id -> {objs, uses}
    // (uses: the other groups its objects refer to). A group is dropped when
    // no copied object refers to it, directly or through other groups.
    const groupOf = new WeakMap(), groups = new Map();
    const objectById = new Map();   // the copied objects alive now, by id
    function idOf(o) { let i = ids.get(o); if (!i) { i = nextId++; ids.set(o, i); } objectById.set(i, o); return i; }
    function refreshShared() {
      const key = sharedKey();
      if (shared && key === sharedAt) return;
      shared = sharedIndex(sharedRoots()); sharedAt = key;
    }
    function diff() {
      refreshShared();
      const objs = [], gone = [], seen = new Set(), queue = [], frozenSeen = new Set();
      function enc(v, viaKey) {
        if (v === undefined) return { u: 1 };
        if (isPrim(v)) return v;
        const at = shared.get(v);
        if (at) return { p: at };
        const id = idOf(v);
        if (groupOf.has(v) || (once.has(viaKey) && !last.has(id))) {
          if (!groupOf.has(v)) freeze(v, id);
          frozenSeen.add(groupOf.get(v));
          return { r: id };
        }
        queue.push(v);
        return { r: id };
      }
      // A path seen for the first time: all of it now, never diffed again.
      function freeze(top, topId) {
        const group = { objs: [], uses: new Set() }, q = [top];
        groups.set(topId, group);
        groupOf.set(top, topId);
        while (q.length) {
          const o = q.pop();
          group.objs.push(o);
          last.delete(idOf(o));   // diffed until now: from here on part of the path
          objs.push(record(o, idOf(o), null, function (v) {
            if (isPrim(v) || v === undefined) return v === undefined ? { u: 1 } : v;
            const at = shared.get(v); if (at) return { p: at };
            const g = groupOf.get(v);
            if (g === undefined) { groupOf.set(v, topId); q.push(v); }
            else if (g !== topId) group.uses.add(g);
            return { r: idOf(v) };
          }));
        }
      }
      // One object's fields, all of them (prev null) or those that changed.
      function record(o, id, prev, encode) {
        const kind = kindOf(o), rec = [id, kind];
        if (kind === "m" || kind === "s") {
          const items = [];
          o.forEach(function (v, k) { items.push(kind === "m" ? [encode(k), encode(v)] : encode(v)); });
          const s = JSON.stringify(items);
          if (!prev || prev.get("#all") !== s) { rec.push(["#all", items]); if (prev) prev.set("#all", s); }
          return rec;
        }
        const keys = Object.keys(o);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i], v = o[k];
          if (VISUAL.has(k) || derived(k, v) || typeof v === "function" || isNode(v)) continue;
          const e = encode(v, k), s = typeof e === "object" ? JSON.stringify(e) : typeof e + ":" + (Object.is(e, -0) ? "-0" : String(e));
          if (!prev) { rec.push([k, e]); continue; }
          if (prev.get(k) !== s) { prev.set(k, s); rec.push([k, e]); }
        }
        if (prev) prev.forEach(function (_, k) { if (k[0] !== "#" && !(k in o)) { prev.delete(k); rec.push([k]); } });
        if (kind === "a" && (!prev || prev.get("#len") !== o.length)) { rec.push(["#len", o.length]); if (prev) prev.set("#len", o.length); }
        return rec;
      }
      const roots = simRoots(), rootMsg = {};
      Object.keys(roots).forEach(function (name) { rootMsg[name] = enc(roots[name], name); });
      while (queue.length) {
        const o = queue.pop(), id = idOf(o);
        if (seen.has(id)) continue;
        seen.add(id);
        let prev = last.get(id), fresh = false;
        if (!prev) { prev = new Map(); last.set(id, prev); fresh = true; }
        const rec = record(o, id, prev, enc);
        if (fresh) { rec.push(["#new"]); }
        if (rec.length > 2) objs.push(rec);
      }
      last.forEach(function (_, id) { if (!seen.has(id)) { last.delete(id); gone.push(id); objectById.delete(id); } });
      const live = new Set(), stack = Array.from(frozenSeen);
      while (stack.length) { const g = stack.pop(); if (live.has(g) || !groups.has(g)) continue; live.add(g); groups.get(g).uses.forEach(function (u) { stack.push(u); }); }
      groups.forEach(function (group, g) {
        if (live.has(g)) return;
        groups.delete(g);
        group.objs.forEach(function (o) { groupOf.delete(o); const id = idOf(o); gone.push(id); objectById.delete(id); });
      });
      return { objs: objs, gone: gone, roots: rootMsg };
    }
    // An object the reader knows by id (an entry's argument); a shared
    // object's path, or null (an event's argument).
    function objectOf(id) { return objectById.get(id); }
    return { diff: diff, objectOf: objectOf, idFor: idOf };
  }

  // sharedRoots(): as the writer's. setRoot(name, value): puts a root where
  // the readers look for it (the game's lets, the car module).
  // options.marker(path): what a shared object becomes where there is no
  // level data to find it in (the save's copy, maps/sim-save-worker.js).
  function createReader(sharedRoots, setRoot, options) {
    const marker = options && options.marker;
    const byId = new Map(), idByObject = new WeakMap();
    let sharedCache = null, sharedFor = null;
    function sharedValue(at) {
      const roots = sharedRoots();
      if (sharedFor !== roots) { sharedCache = new Map(); sharedFor = roots; }
      const key = at.join("\u0001");
      if (!sharedCache.has(key)) sharedCache.set(key, resolvePath(roots, at));
      return sharedCache.get(key);
    }
    function dec(e) {
      if (isPrim(e)) return e;
      if (e.u) return undefined;
      if (e.p) return marker ? marker(e.p) : sharedValue(e.p);
      return byId.get(e.r);
    }
    function apply(msg) {
      sharedFor = null;
      // First every new object, so that a reference to one later in the message resolves.
      msg.objs.forEach(function (rec) {
        const id = rec[0], kind = rec[1];
        const isNew = !byId.has(id);
        if (isNew) { const o = kind === "a" ? [] : kind === "m" ? new Map() : kind === "s" ? new Set() : {}; byId.set(id, o); idByObject.set(o, id); }
      });
      msg.objs.forEach(function (rec) {
        const o = byId.get(rec[0]), kind = rec[1];
        for (let i = 2; i < rec.length; i++) {
          const f = rec[i], k = f[0];
          if (k === "#new") continue;
          if (k === "#all") {
            o.clear();
            f[1].forEach(function (item) { if (kind === "m") o.set(dec(item[0]), dec(item[1])); else o.add(dec(item)); });
            continue;
          }
          if (k === "#len") { o.length = f[1]; continue; }
          if (f.length === 1) { delete o[k]; continue; }
          o[k] = dec(f[1]);
        }
      });
      msg.gone.forEach(function (id) { byId.delete(id); });
      Object.keys(msg.roots).forEach(function (name) { setRoot(name, dec(msg.roots[name])); });
    }
    return { apply: apply, size: function () { return byId.size; }, idOf: function (o) { return idByObject.get(o); },
      sharedValue: sharedValue, decode: dec };
  }

  root.GoodServiceSimReplica = { createWriter: createWriter, createReader: createReader, sharedIndex: sharedIndex,
    resolvePath: resolvePath, VISUAL: VISUAL, ONCE: ONCE, DERIVED: DERIVED, derived: derived };
})(typeof window !== "undefined" ? window : globalThis);
