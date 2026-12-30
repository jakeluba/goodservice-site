/* The save of the simulation, written apart from the page (DECISIONS.md
   2026-12-29, "The simulation is saved too"). Started by maps/sim-save.js.

   It keeps a mirror of the simulation: the copies the page sends, as the
   simulation's copy is made for the page (maps/sim-replica.js), applied in
   order from the first, which is whole. References into shared data stay
   markers ({$shared: path}): there is no level data here. Every WRITE_MS,
   and when the page asks (hidden, closed), the mirror is written whole to
   IndexedDB under the map's key with the page's last meta (the network, the
   meter): one message of a fresh copy, JSON with tags for the numbers JSON
   cannot carry, gzipped (3 MB on 16501, a minute's work for the disk at
   about 180 MB an hour). The making (a second or so there) is all here,
   off the page.

   A state the page could not find again is not written, the last one is
   kept: one naming shared data other than the level's and the network's
   routes (a reshaped route's old shape, a timetable), which lasts while a
   bus drives over to a reshaped route; one whose buses do not agree with the
   network in the meta (an edit on its way to the simulation's worker, a bus
   between routes), tried again two seconds later.

   Messages: {t: "begin", key} a new stream (its first copy is whole),
   {t: "copy", diff}, {t: "meta", meta}, {t: "flush"}, {t: "forget", key}.
   Answers {t: "written", key, bytes, ms} or {t: "skipped", key, why}. */
"use strict";
importScripts("sim-replica.js?v=marker-20261229a", "sim-restore.js?v=save-20261229a");
const R = self.GoodServiceSimReplica, S = self.GoodServiceSimRestore;
const WRITE_MS = 60000;
const LEVEL_ROOTS = new Set(["GRAPH", "ALL_STOPS", "DEMAND", "GRID_NODES", "EDGE_PATHS", "GIVE_WAY_RULES", "TRAFFIC_LIGHTS", "PLACE_COLORS", "STOP_TO_PLACE"]);

let key = null, reader = null, mirror = {}, meta = null, fresh = false, writing = null, forgotten = new Set(), retry = null;
const markers = new Map();
function marker(at) { const k = at.join("\u0001"); let m = markers.get(k); if (!m) { m = { $shared: at.slice() }; markers.set(k, m); } return m; }

function begin(k) {
  key = k; mirror = {}; meta = null; fresh = false; markers.clear(); forgotten.delete(k);
  reader = R.createReader(function () { return {}; }, function (name, v) { mirror[name] = v; }, { marker: marker });
}
function copy(diff) {
  if (!reader) return;
  reader.apply(diff);
  // Every copy names all the roots there are: one it no longer names is gone.
  Object.keys(mirror).forEach(function (name) { if (!(name in diff.roots)) delete mirror[name]; });
  fresh = true;
}

function write() {
  if (writing) return writing;
  if (!key || !meta || !fresh || meta.key !== key || forgotten.has(key)) return Promise.resolve();
  const t0 = performance.now(), k = key, m = meta;
  // The copy and the network must agree, each route's buses with its count:
  // with the simulation in its worker an edit reaches the copy a step after
  // the page's network. Not yet: again shortly.
  const names = Object.keys(mirror).filter(function (n) { return n.indexOf("buses:") === 0; });
  const agree = names.length === m.network.length && m.network.every(function (r) {
    const b = mirror["buses:" + r.ui]; return Array.isArray(b) && b.length === r.buses; });
  if (!agree) {
    self.postMessage({ t: "skipped", key: k, why: "settling" });
    if (!retry) retry = setTimeout(function () { retry = null; write(); }, 2000);
    return Promise.resolve();
  }
  const writer = R.createWriter(function () { return mirror; }, function () { return {}; }, function () { return "save"; });
  const msg = writer.diff();
  // Only shared data the page can find again: the level's, and the routes of the network saved with it.
  const routesHere = new Set(m.network.map(function (r) { return "route:" + r.ui; }));
  // A marker's path is an array, sent as an object of its own: its first item names the root.
  const byId = new Map(msg.objs.map(function (rec) { return [rec[0], rec]; }));
  let bad = null;
  for (const rec of msg.objs) {
    for (let i = 2; i < rec.length && !bad; i++) {
      if (rec[i][0] !== "$shared") continue;
      const path = rec[i][1] && byId.get(rec[i][1].r), first = path && path.find(function (f) { return f[0] === "0"; });
      const name = first ? String(first[1]) : "?";
      if (!LEVEL_ROOTS.has(name) && !routesHere.has(name)) bad = name;
    }
    if (bad) break;
  }
  if (bad) { self.postMessage({ t: "skipped", key: k, why: "shared " + bad }); return Promise.resolve(); }
  fresh = false;
  const text = JSON.stringify(msg, S.replacer);
  writing = S.gzip(text).then(function (blob) {
    if (forgotten.has(k)) return;
    return S.put(k, { meta: m, blob: blob, at: Date.now() }).then(function () {
      self.postMessage({ t: "written", key: k, bytes: blob.size, json: text.length, ms: Math.round(performance.now() - t0), clock: m.clock });
    });
  }).catch(function (err) { self.postMessage({ t: "skipped", key: k, why: String(err && err.message || err) }); })
    .then(function () { writing = null; });
  return writing;
}

setInterval(write, WRITE_MS);
self.onmessage = function (e) {
  const m = e.data;
  if (!m) return;
  if (m.t === "begin") begin(m.key);
  else if (m.t === "copy") copy(m.diff);
  else if (m.t === "meta") meta = m.meta;
  else if (m.t === "flush") { const w = writing || Promise.resolve(); w.then(write); }
  else if (m.t === "forget") {
    forgotten.add(m.key);
    (writing || Promise.resolve()).then(function () { return S.remove(m.key); }).then(function () { self.postMessage({ t: "forgot", key: m.key }); });
  }
};
