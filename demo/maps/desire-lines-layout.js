// The desire-line map's layout (owner, 2026-12-29; DECISIONS.md 2026-12-29):
// who travels where, one strand per pair of places, as wide as its passengers,
// drawn on an eight-direction grid like a metro map.
//
// It depends on the map alone (its roads, stops and demand), never on the
// player's network, so tools/desire-lines.cjs runs it once per map and saves
// the drawing (maps/desire-lines/map-<id>.js); the game only colours it
// (maps/desire-lines.js). Pure: no game globals, runs in Node as in a page.
//
// 1. Routes. Each pair's quickest drive between its places' stops, no U-turn
//    anywhere (a bus never turns straight back on the road it came along).
//    A drive passes a place when it calls at one of the place's stops or goes
//    through a copy of one: each stop is copied onto every other lane of its
//    road at its cross-section. Passing places costs a little (PASS), so of
//    two nearly equal drives the one past fewer places wins; several stops of
//    one place passed one after another count once. A pair is drawn along its
//    quicker direction: on one-way streets the two can differ.
// 2. Graph. A pair whose drive passes other places runs through them: its
//    line is split into place-to-place edges there, shared with the pairs
//    that run between those places. Nothing else goes through a place.
// 3. Layout. Places on a grid (at least two cells apart, off the border),
//    each edge a grid path that pays for length, bends (more for sharper; no
//    180), touching or crossing other lines, and runs cheaper beside an
//    existing line, which makes the bundles. A local search moves each place
//    within two cells and swaps pairs of places, scoring bends, length, sharp
//    turns of a pair at a place it passes, crossings between bundles and the
//    distance from the real positions (weight 2: owner, 2026-12-29); six
//    starts, the best kept.
// 4. Strands. In every bundle the strands are ordered so two strands keep one
//    order along everything they share, then searched for the fewest
//    crossings; each strand is offset to its lane and its corners rounded with
//    one radius. A strand passing a place is redrawn over its disc.
(function (root) {
  "use strict";
  const W = 340;              // drawing width, px
  const PASS = 0.75;          // minutes a drive pays for passing another place
  // grid cell, share of W: finer the more places, smoothly (1/sqrt of
  // the places: 0.1 at twelve places, as every map had before; 0.14 at six,
  // 0.084 at seventeen); lengths and distances are measured in a fixed
  // unit (that cell), so a finer grid does not weigh them differently
  const GRID_K = 0.1 * Math.sqrt(12), UNIT = 0.1 * W;
  const BEND = [0, 1, 2.5, 6, Infinity];   // 0, 45, 90, 135, 180 degrees
  const SHARE = 0.7, TOUCH = 3, DIAG_CROSS = 4;
  const LEN_W = 0.1, DEMAND_W = 0.05, TURN_W = 0.3, TURN = [0, 0.3, 1.5, 6, 18];
  const CROSS_W = 1, CROSS_BUNDLE = 0.2, NEAR_W = 2;
  const ROUNDS = 5, REACH = 2, STARTS = 6, JITTER = 2;
  const WIDEST = 0.7, THINNEST = 0.7, RADIUS = 0.04;   // WIDEST: share of a cell
  const MIN_DISC = 7.5;

  const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];
  const hyp = Math.hypot;
  const pairKey = (a, b) => (a < b ? a + "|" + b : b + "|" + a);

  /* ---- 1. Routes ---------------------------------------------------------- */
  // input: places {id: [stop node ids]}, nodes {id: [col,row]} (the road graph's), edges [[u,v,minutes]],
  // edgePaths {"u>v": [[col,row] corners]}, copies {"col,row": place id}
  function routes(input) {
    const places = Object.keys(input.places).sort();
    const stopPlace = {};
    places.forEach(p => input.places[p].forEach(n => { stopPlace[n] = p; }));
    // a road node (a junction, a bend) on a stop's copy passes the stop too,
    // as the tiles inside an edge do: the same road split there or not
    // passes the same places
    const placeAt = {};
    Object.keys(input.nodes || {}).forEach(n => {
      const t = input.nodes[n], p = input.copies[t[0] + "," + t[1]];
      if (p) placeAt[n] = p;
    });
    Object.assign(placeAt, stopPlace);
    const adj = {};
    input.edges.forEach(e => { (adj[e[0]] = adj[e[0]] || []).push([String(e[1]), Number(e[2])]); });
    // the places an edge's tiles go through a copy of, in order
    const fill = pts => {
      const t = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        let [x, y] = t[t.length - 1];
        const [X, Y] = pts[i];
        while (x !== X || y !== Y) { x += Math.sign(X - x); y += Math.sign(Y - y); t.push([x, y]); }
      }
      return t;
    };
    const edgePass = {};
    input.edges.forEach(e => {
      const pts = input.edgePaths[e[0] + ">" + e[1]];
      if (!pts) return;
      const path = fill(pts), out = [];
      for (let i = 1; i + 1 < path.length; i++) {
        const p = input.copies[path[i][0] + "," + path[i][1]];
        if (p && out[out.length - 1] !== p) out.push(p);
      }
      if (out.length) edgePass[e[0] + ">" + e[1]] = out;
    });
    const drive = {}, time = {};
    places.forEach(o => places.forEach(d => {
      if (o === d) return;
      const goal = new Set(input.places[d]);
      // states: a node and the node it was reached from
      const dist = new Map(), prev = new Map(), todo = new Set();
      input.places[o].forEach(n => { const k = n + ">"; dist.set(k, 0); todo.add(k); });
      let end = null;
      while (todo.size) {
        let ks = null;
        todo.forEach(x => { if (ks === null || dist.get(x) < dist.get(ks)) ks = x; });
        todo.delete(ks);
        const cut = ks.indexOf(">"), u = ks.slice(0, cut), from = ks.slice(cut + 1);
        if (goal.has(u)) { end = ks; break; }
        (adj[u] || []).forEach(([v, w]) => {
          if (v === from) return;
          const pv = placeAt[v], pu = placeAt[u];
          const passed = (edgePass[u + ">" + v] || []).filter(p => p !== o && p !== d && p !== pu && p !== pv).length;
          const c = w + (pv && pv !== o && pv !== d && pv !== pu ? PASS : 0) + passed * PASS, kv = v + ">" + u;
          if (dist.get(ks) + c < (dist.has(kv) ? dist.get(kv) : Infinity)) { dist.set(kv, dist.get(ks) + c); prev.set(kv, ks); todo.add(kv); }
        });
      }
      if (end === null) return;
      const ks = [end];
      while (prev.has(ks[0])) ks.unshift(prev.get(ks[0]));
      const path = ks.map(x => x.slice(0, x.indexOf(">")));
      const seq = [];
      path.forEach((n, i) => {
        // between its ends a drive passes other places only: its own two
        // (a copy of them on a road node, another of their stops) are not
        // passed, as inside an edge
        const p = placeAt[n], mid = i > 0 && i < path.length - 1;
        if (p && !(mid && (p === o || p === d)) && seq[seq.length - 1] !== p) seq.push(p);
        if (i + 1 < path.length) (edgePass[n + ">" + path[i + 1]] || []).forEach(q => {
          if (q !== o && q !== d && seq[seq.length - 1] !== q) seq.push(q);
        });
      });
      if (seq[0] !== o) seq.unshift(o);
      if (seq[seq.length - 1] !== d) seq.push(d);
      let t = 0;
      for (let i = 0; i + 1 < path.length; i++) {
        const ws = (adj[path[i]] || []).filter(x => x[0] === path[i + 1]).map(x => x[1]);
        t += ws.length ? Math.min.apply(null, ws) : 0;
      }
      drive[o + "|" + d] = seq; time[o + "|" + d] = t;
    }));
    // each pair along its quicker direction
    const out = {};
    places.forEach(o => places.forEach(d => {
      if (d <= o) return;
      const f = o + "|" + d, b = d + "|" + o;
      if (drive[b] && (!drive[f] || time[b] < time[f])) out[f] = drive[b].slice().reverse();
      else if (drive[f]) out[f] = drive[f];
    }));
    return out;
  }

  /* ---- 2.-3. Graph and grid layout --------------------------------------- */
  function layout(places, pos, pairs, via) {
    // pos: place id -> [x, y] in px; pairs: key -> passengers an hour (both ways)
    const NP = places.length, idx = Object.fromEntries(places.map((p, i) => [p, i]));
    const keys = Object.keys(pairs).sort();
    const dem = F => { let d = 0; F.forEach(k => { d += pairs[k]; }); return d; };
    const g = W * GRID_K / Math.sqrt(NP), H0 = Math.max.apply(null, places.map(p => pos[p][1])) + 20;
    const cols = Math.round(W / g) + 1;
    let rows = Math.round(H0 / g) + 1, NC = cols * rows;
    const cx = c => [(c % cols) * g, Math.floor(c / cols) * g];
    const nb = (c, d) => { const x = c % cols + DX[d], y = Math.floor(c / cols) + DY[d]; return x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x; };
    const inner = c => { const x = c % cols, y = Math.floor(c / cols); return x >= 1 && y >= 1 && x <= cols - 2 && y <= rows - 2; };
    const ekey = (a, b) => (a < b ? a + "_" + b : b + "_" + a);
    const E = new Map();
    keys.forEach(k => {
      const [u, v] = k.split("|"), r = via[k] || [u, v];
      for (let i = 0; i + 1 < r.length; i++) {
        const a = idx[r[i]], b = idx[r[i + 1]], key = Math.min(a, b) + "|" + Math.max(a, b);
        if (!E.has(key)) E.set(key, { a: Math.min(a, b), b: Math.max(a, b), F: new Set() });
        E.get(key).F.add(k);
      }
    });
    const edges = [...E.values()];
    edges.forEach(e => { e.d = dem(e.F); });
    edges.sort((x, y) => y.d - x.d);
    const orig = places.map(p => pos[p].slice());
    const cellOf = new Array(NP), taken = new Map();
    const free = (c, i) => {
      if (!inner(c)) return false;
      for (const [o, j] of taken) {
        if (j === i) continue;
        if (Math.max(Math.abs(o % cols - c % cols), Math.abs(Math.floor(o / cols) - Math.floor(c / cols))) < 2) return false;
      }
      return true;
    };
    const placeDem = i => dem(new Set(keys.filter(k => k.split("|").some(p => idx[p] === i))));
    // a short map may have no room for every place two cells apart: a row
    // more until it has
    for (;;) {
      taken.clear();
      orig.map((p, i) => i).sort((a, b) => placeDem(b) - placeDem(a)).forEach(i => {
        let best = -1, bd = Infinity;
        for (let c = 0; c < NC; c++) {
          if (!free(c, i)) continue;
          const q = cx(c), d = hyp(q[0] - orig[i][0], q[1] - orig[i][1]);
          if (d < bd) { bd = d; best = c; }
        }
        cellOf[i] = best; taken.set(best, i);
      });
      if (cellOf.every(c => c >= 0)) break;
      rows++; NC = cols * rows;
    }
    let cellUse = new Set();
    const route = (e, use, pcell) => {
      const s = cellOf[e.a], t = cellOf[e.b], dist = new Float64Array(NC * 9).fill(Infinity), prev = new Int32Array(NC * 9).fill(-1);
      const heap = [];
      const push = (v, k) => { heap.push([v, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) {
          heap[0] = last; let i = 0;
          for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
        }
        return top;
      };
      const k0 = s * 9 + 8;
      dist[k0] = 0; push(0, k0);
      let end = -1;
      while (heap.length) {
        const [dv, k] = pop();
        if (dv > dist[k]) continue;
        const c = (k / 9) | 0, di = k % 9;
        if (c === t) { end = k; break; }
        for (let d = 0; d < 8; d++) {
          const n = nb(c, d);
          if (n < 0 || (pcell.has(n) && n !== t) || !inner(n)) continue;
          const bd = di === 8 ? 0 : BEND[Math.min(Math.abs(d - di), 8 - Math.abs(d - di))];
          if (bd === Infinity) continue;
          const L = (d & 1) ? 1.414 : 1, u = use.get(ekey(c, n));
          let w = L * (u ? SHARE : 1) + bd;
          if (!u && cellUse.has(n) && n !== t) w += TOUCH;
          if (d & 1) { const a = nb(c, (d + 7) % 8), b = nb(c, (d + 1) % 8); if (a >= 0 && b >= 0 && use.has(ekey(a, b))) w += DIAG_CROSS; }
          const nk = n * 9 + d;
          if (dv + w < dist[nk]) { dist[nk] = dv + w; prev[nk] = k; push(dist[nk], nk); }
        }
      }
      if (end < 0) return null;
      const cells = [];
      for (let k = end; k >= 0; k = prev[k]) cells.unshift((k / 9) | 0);
      return cells;
    };
    const addUse = (use, cells, F) => { for (let i = 0; i + 1 < cells.length; i++) { const kk = ekey(cells[i], cells[i + 1]); if (!use.has(kk)) use.set(kk, []); use.get(kk).push(...F); } };
    const routeAll = () => {
      const use = new Map(), pcell = new Set(cellOf), R = [];
      cellUse = new Set();
      for (const e of edges) {
        const r = route(e, use, pcell);
        R.push(r);
        if (!r) continue;
        addUse(use, r, e.F);
        r.forEach(c => cellUse.add(c));
      }
      // once more, each edge rerouted with all the others in place
      edges.forEach((e, ei) => {
        if (!R[ei]) return;
        for (let i = 0; i + 1 < R[ei].length; i++) {
          const kk = ekey(R[ei][i], R[ei][i + 1]), s = use.get(kk);
          if (!s) continue;
          e.F.forEach(f => { const j = s.indexOf(f); if (j >= 0) s.splice(j, 1); });
          if (!s.length) use.delete(kk);
        }
        cellUse = new Set();
        for (const v of use.keys()) v.split("_").forEach(x => cellUse.add(+x));
        const r = route(e, use, pcell);
        if (r) R[ei] = r;
        addUse(use, R[ei], e.F);
      });
      return { use, R };
    };
    const eIdx = new Map(edges.map((e, i) => [e.a + "|" + e.b, i]));
    const vias = keys.map(k => ({ d: pairs[k], r: (via[k] || []).map(p => idx[p]) })).filter(v => v.r.length > 2);
    const dirOf = (u, v) => { const dx = Math.sign(v % cols - u % cols), dy = Math.sign(Math.floor(v / cols) - Math.floor(u / cols)); return DX.findIndex((x, j) => x === dx && DY[j] === dy); };
    const dirAt = (res, a, b, atEnd) => {
      const c = res.R[eIdx.get(Math.min(a, b) + "|" + Math.max(a, b))];
      if (!c || c.length < 2) return -1;
      const p = a < b ? c : c.slice().reverse();
      return atEnd ? dirOf(p[p.length - 2], p[p.length - 1]) : dirOf(p[0], p[1]);
    };
    const turnCost = res => {
      let t = 0;
      vias.forEach(v => {
        for (let i = 1; i + 1 < v.r.length; i++) {
          const din = dirAt(res, v.r[i - 1], v.r[i], true), dout = dirAt(res, v.r[i], v.r[i + 1], false);
          if (din < 0 || dout < 0) continue;
          t += TURN[Math.min(Math.abs(din - dout), 8 - Math.abs(din - dout))] * Math.sqrt(v.d);
        }
      });
      return t;
    };
    // crossings between bundles: two paths meeting at a cell whose arms
    // interleave; two paths sharing a run that leave it on swapped sides; the
    // two diagonals of one square
    const xyOf = c => [c % cols, Math.floor(c / cols)];
    const vec = (a, b) => { const A = xyOf(a), B = xyOf(b); return [B[0] - A[0], B[1] - A[1]]; };
    const crs = (u, v) => u[0] * v[1] - u[1] * v[0], dot = (u, v) => u[0] * v[0] + u[1] * v[1];
    const nm = a => { a %= 2 * Math.PI; return a < 0 ? a + 2 * Math.PI : a; };
    const crossings = res => {
      let n = 0, w = 0;
      const at = new Map(), sgs = new Map();
      res.R.forEach((c, ei) => {
        if (!c) return;
        c.forEach((cell, i) => {
          if (!at.has(cell)) at.set(cell, []);
          at.get(cell).push([ei, i]);
          if (i + 1 < c.length) { const k = ekey(cell, c[i + 1]); if (!sgs.has(k)) sgs.set(k, new Set()); sgs.get(k).add(ei); }
        });
      });
      const add = (ea, eb) => { n++; w += CROSS_W * (1 + CROSS_BUNDLE * Math.min(edges[ea].F.size, edges[eb].F.size)); };
      const at2 = (P, q) => (q >= 0 && q < P.length ? P[q] : -1);
      at.forEach(list => {
        for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
          const [ea, i] = list[x], [eb, j] = list[y];
          if (ea === eb) continue;
          const A = res.R[ea], B = res.R[eb];
          const dB = (at2(A, i + 1) >= 0 && at2(A, i + 1) === at2(B, j + 1)) || (at2(A, i - 1) >= 0 && at2(A, i - 1) === at2(B, j - 1)) ? 1
            : (at2(A, i + 1) >= 0 && at2(A, i + 1) === at2(B, j - 1)) || (at2(A, i - 1) >= 0 && at2(A, i - 1) === at2(B, j + 1)) ? -1 : 0;
          if (dB === 0) {
            if (i === 0 || i === A.length - 1 || j === 0 || j === B.length - 1) continue;
            const c = A[i], ang = v => Math.atan2(v[1], v[0]);
            const a1 = ang(vec(c, A[i - 1])), a2 = ang(vec(c, A[i + 1])), b1 = ang(vec(c, B[j - 1])), b2 = ang(vec(c, B[j + 1]));
            const bt = q => { const d = nm(a2 - a1), e = nm(q - a1); return e > 1e-9 && e < d - 1e-9; };
            if (bt(b1) !== bt(b2)) add(ea, eb);
            continue;
          }
          if (at2(A, i - 1) >= 0 && at2(A, i - 1) === at2(B, j - dB)) continue;   // a shared run is judged once, at its start
          let k = 0;
          while (at2(A, i + k + 1) >= 0 && at2(A, i + k + 1) === at2(B, j + dB * (k + 1))) k++;
          if (k === 0) continue;
          const d = vec(A[i], A[i + 1]), de = vec(A[i + k - 1], A[i + k]);
          const ps = (arm, c0) => (arm < 0 ? null : (v => Math.atan2(crs(d, v), -dot(d, v)))(vec(c0, arm)));
          const pe = (arm, c1) => (arm < 0 ? null : (v => Math.atan2(crs(de, v), dot(de, v)))(vec(c1, arm)));
          const sa = ps(at2(A, i - 1), A[i]), sb = ps(at2(B, j - dB), A[i]), ea2 = pe(at2(A, i + k + 1), A[i + k]), eb2 = pe(at2(B, j + dB * (k + 1)), A[i + k]);
          if (sa === null || sb === null || ea2 === null || eb2 === null) continue;
          if ((sa - sb) * (ea2 - eb2) < -1e-9) add(ea, eb);
        }
      });
      sgs.forEach((Es, k) => {
        const [a, b] = k.split("_").map(Number), [ax, ay] = xyOf(a), [bx, by] = xyOf(b);
        if (ax === bx || ay === by) return;
        const o = ekey(ay * cols + bx, by * cols + ax);
        if (!sgs.has(o) || o < k) return;
        Es.forEach(ea => sgs.get(o).forEach(eb => { if (ea !== eb) add(ea, eb); }));
      });
      return { n, w };
    };
    const score = res => {
      let t = 0;
      edges.forEach((e, ei) => {
        const c = res.R[ei];
        if (!c) { t += 1e6; return; }
        let L = 0, b = 0, pd = -1;
        for (let i = 0; i + 1 < c.length; i++) {
          const d = dirOf(c[i], c[i + 1]);
          L += (d & 1) ? 1.414 : 1;
          if (pd >= 0) b += BEND[Math.min(Math.abs(d - pd), 8 - Math.abs(d - pd))];
          pd = d;
        }
        t += (LEN_W * L * g / UNIT + b) * (1 + DEMAND_W * Math.sqrt(e.d));
      });
      t += TURN_W * turnCost(res) + crossings(res).w;
      cellOf.forEach((c, i) => { const q = cx(c); t += NEAR_W * hyp(q[0] - orig[i][0], q[1] - orig[i][1]) / UNIT; });
      return t;
    };
    let rnd = 1;
    const rand = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
    const start0 = cellOf.slice();
    let bestAll = null, bestCells = null;
    for (let rs = 0; rs < STARTS; rs++) {
      cellOf.splice(0, NP, ...start0); taken.clear(); cellOf.forEach((c, i) => taken.set(c, i));
      if (rs > 0) for (let i = 0; i < NP; i++) {
        const c0 = cellOf[i];
        for (let tr = 0; tr < 10; tr++) {
          const dx = Math.round((rand() * 2 - 1) * JITTER), dy = Math.round((rand() * 2 - 1) * JITTER), x = c0 % cols + dx, y = Math.floor(c0 / cols) + dy;
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          const c = y * cols + x;
          taken.delete(c0);
          if (free(c, i)) { cellOf[i] = c; taken.set(c, i); break; }
          taken.set(c0, i);
        }
      }
      let best = score(routeAll());
      for (let round = 0; round < ROUNDS; round++) {
        let improved = false;
        for (let i = 0; i < NP; i++) {
          const c0 = cellOf[i];
          let bc = c0;
          for (let dy = -REACH; dy <= REACH; dy++) for (let dx = -REACH; dx <= REACH; dx++) {
            if (!dx && !dy) continue;
            const x = c0 % cols + dx, y = Math.floor(c0 / cols) + dy;
            if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
            const c = y * cols + x;
            taken.delete(c0);
            if (!free(c, i)) { taken.set(c0, i); continue; }
            cellOf[i] = c; taken.set(c, i);
            const sc = score(routeAll());
            if (sc < best - 1e-6) { best = sc; bc = c; improved = true; }
            taken.delete(c); cellOf[i] = c0; taken.set(c0, i);
          }
          if (bc !== c0) { taken.delete(c0); cellOf[i] = bc; taken.set(bc, i); }
        }
        for (let i = 0; i < NP; i++) for (let j = i + 1; j < NP; j++) {
          const ci = cellOf[i], cj = cellOf[j];
          cellOf[i] = cj; cellOf[j] = ci; taken.set(cj, i); taken.set(ci, j);
          const sc = score(routeAll());
          if (sc < best - 1e-6) { best = sc; improved = true; }
          else { cellOf[i] = ci; cellOf[j] = cj; taken.set(ci, i); taken.set(cj, j); }
        }
        if (!improved) break;
      }
      if (bestAll === null || best < bestAll) { bestAll = best; bestCells = cellOf.slice(); }
    }
    cellOf.splice(0, NP, ...bestCells);
    const res = routeAll();
    // the routed grid becomes the network: places at their cells, a node at every other cell used
    const nodes = places.map((p, i) => ({ p: cx(cellOf[i]), place: true }));
    const cn = new Map(cellOf.map((c, i) => [c, i]));
    let segs = [];
    res.use.forEach((F, kk) => {
      const [a, b] = kk.split("_").map(Number);
      [a, b].forEach(c => { if (!cn.has(c)) { nodes.push({ p: cx(c), place: false }); cn.set(c, nodes.length - 1); } });
      segs.push({ a: cn.get(a), b: cn.get(b), F: new Set(F) });
    });
    const other = (sg, n) => (sg.a === n ? sg.b : sg.a);
    // straight runs through cells that carry the same pairs become one line
    for (let guard = 0; guard < 20000; guard++) {
      let done = true;
      for (let n = NP; n < nodes.length; n++) {
        if (nodes[n].gone) continue;
        const inc = segs.filter(q => q.a === n || q.b === n);
        if (inc.length === 0) { nodes[n].gone = true; continue; }
        if (inc.length !== 2) continue;
        const [x, y] = inc;
        if (x.F.size !== y.F.size || [...x.F].some(k => !y.F.has(k))) continue;
        const a = other(x, n), b = other(y, n), pa = nodes[a].p, pb = nodes[b].p, pn = nodes[n].p;
        if (Math.abs((pn[0] - pa[0]) * (pb[1] - pn[1]) - (pn[1] - pa[1]) * (pb[0] - pn[0])) > 1e-6) continue;
        segs = segs.filter(q => q !== x && q !== y);
        segs.push({ a, b, F: x.F });
        nodes[n].gone = true; done = false;
      }
      if (done) break;
    }
    const H = Math.round((rows - 1) * g);
    return { nodes, segs, H, g, stats: { cells: [cols, rows], crossings: crossings(res).n, turns: +turnCost(res).toFixed(1), failed: res.R.filter(x => !x).length } };
  }

  /* ---- 4. Strands --------------------------------------------------------- */
  function strands(places, pairs, net, scale) {
    const { nodes } = net;
    let segs = net.segs;
    const idx = Object.fromEntries(places.map((p, i) => [p, i]));
    const keys = Object.keys(pairs).sort();
    const dem = F => { let d = 0; F.forEach(k => { d += pairs[k]; }); return d; };
    const other = (sg, n) => (sg.a === n ? sg.b : sg.a);
    // each pair keeps just one path between its places
    keys.forEach(k => {
      const [u, v] = k.split("|"), st = idx[u], gl = idx[v], mine = segs.filter(x => x.F.has(k)), prv = new Map([[st, null]]), qq = [st];
      while (qq.length) { const c = qq.shift(); if (c === gl) break; mine.forEach(x => { if (x.a !== c && x.b !== c) return; const o = other(x, c); if (!prv.has(o)) { prv.set(o, x); qq.push(o); } }); }
      if (!prv.has(gl)) return;
      const keep = new Set();
      for (let c = gl; c !== st;) { const x = prv.get(c); keep.add(x); c = other(x, c); }
      mine.forEach(x => { if (!keep.has(x)) x.F.delete(k); });
    });
    segs = segs.filter(x => x.F.size > 0);
    const maxSeg = Math.max.apply(null, segs.map(sg => dem(sg.F)));
    const width = k => scale * Math.max(THINNEST, WIDEST * net.g * pairs[k] / maxSeg);
    const order = segs.slice().sort((p, q) => dem(p.F) - dem(q.F)).map(sg => {
      let A = nodes[sg.a].p, B = nodes[sg.b].p, na = sg.a, nb = sg.b;
      if (A[0] > B[0] + 1e-6 || (Math.abs(A[0] - B[0]) <= 1e-6 && A[1] > B[1])) { [A, B] = [B, A]; [na, nb] = [nb, na]; }
      return { sg, F: sg.F, na, nb, pl: [A, B], w: [...sg.F].reduce((t, k) => t + width(k), 0) };
    });
    const R0 = Math.max(RADIUS * W, Math.max.apply(null, order.map(o => o.w)) / 2 + 3);
    const bySeg = new Map(order.map(o => [o.sg, o]));
    const walks = {};
    keys.forEach(k => {
      const [u, v] = k.split("|");
      let cur = idx[u];
      const goal = idx[v], used = new Set(), w = [];
      for (let g = 0; g < 200 && cur !== goal; g++) {
        const sg = segs.find(x => !used.has(x) && x.F.has(k) && (x.a === cur || x.b === cur));
        if (!sg) break;
        used.add(sg); w.push({ sg, from: cur }); cur = other(sg, cur);
      }
      walks[k] = cur === goal ? w : [];
    });
    const leave = (sg, n) => { const o = bySeg.get(sg), [a, b] = o.na === n ? [o.pl[0], o.pl[1]] : [o.pl[1], o.pl[0]], L = hyp(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
    const crs = (u, v) => u[0] * v[1] - u[1] * v[0];
    const ang = (u, v) => Math.atan2(crs(u, v), u[0] * v[0] + u[1] * v[1]);
    // two strands keep one order along everything they share: the order that
    // lets them part without crossing at one end of the shared run; when the
    // two ends disagree, the end that is not a place, so the crossing is under a disc
    let atPlace = false;
    const runEnd = (o, k1, k2, fwd) => {
      const w1 = walks[k1], w2 = walks[k2], j1 = w1.findIndex(x => x.sg === o.sg), j2 = w2.findIndex(x => x.sg === o.sg);
      if (j1 < 0 || j2 < 0) return 0;
      const along = (w, j) => (((w[j].from === o.na) === fwd) ? 1 : -1);
      const d1 = along(w1, j1), d2 = along(w2, j2);
      for (let t = 1; t < 200; t++) {
        const a = w1[j1 + t * d1], b = w2[j2 + t * d2];
        if (a && b && a.sg === b.sg) continue;
        const li = j1 + (t - 1) * d1;
        if (!w1[li]) return 0;
        const last = w1[li].sg, n = d1 > 0 ? other(last, w1[li].from) : w1[li].from, dIn = leave(last, n).map(v => -v);
        atPlace = !!nodes[n].place;
        return (a ? ang(dIn, leave(a.sg, n)) : 0) - (b ? ang(dIn, leave(b.sg, n)) : 0);
      }
      atPlace = true;
      return 0;
    };
    const cmpRun = (o, k1, k2) => {
      const f = runEnd(o, k1, k2, true), fp = atPlace, b = runEnd(o, k1, k2, false), bp = atPlace;
      if (Math.abs(f) > 1e-6 && Math.abs(b) > 1e-6 && Math.sign(f) !== Math.sign(-b) && fp && !bp) return -b;
      if (Math.abs(f) > 1e-6) return f;
      if (Math.abs(b) > 1e-6) return -b;
      return k1 < k2 ? -1 : k1 > k2 ? 1 : 0;
    };
    const ordOf = new Map(order.map(o => [o, [...o.F].sort((a, b) => cmpRun(o, a, b))]));
    // then the order searched for the fewest crossings: at each node a strand
    // passing through is a chord between its two lines' ends, its place on
    // each end its lane; a strand ending at a place runs straight on to the
    // centre; two chords whose ends interleave cross (two ending strands never)
    const passes = new Map();
    const addPass = (n, p) => { if (!passes.has(n)) passes.set(n, []); passes.get(n).push(p); };
    keys.forEach(k => {
      const w = walks[k];
      for (let j = 0; j + 1 < w.length; j++) addPass(other(w[j].sg, w[j].from), { k, A: bySeg.get(w[j].sg), B: bySeg.get(w[j + 1].sg) });
      if (w.length) { addPass(w[0].from, { k, A: bySeg.get(w[0].sg), B: null }); const L = w[w.length - 1]; addPass(other(L.sg, L.from), { k, A: bySeg.get(L.sg), B: null }); }
    });
    const TH = new Map();
    const th = (o, n) => {
      const key = o.na === n ? 0 : 1;
      let t = TH.get(o);
      if (!t) { t = [null, null]; TH.set(o, t); }
      if (t[key] === null) { const d = leave(o.sg, n); t[key] = Math.atan2(d[1], d[0]); }
      return t[key];
    };
    const pos = (o, k, n) => { const ord = ordOf.get(o), c = (ord.indexOf(k) - (ord.length - 1) / 2) * 1e-4; return th(o, n) + (o.na === n ? c : -c); };
    const nm = a => { a %= 2 * Math.PI; return a < 0 ? a + 2 * Math.PI : a; };
    const between = (x, a, b) => { const d = nm(b - a), e = nm(x - a); return e > 0 && e < d; };
    const wK = k => Math.sqrt(pairs[k]);
    const crossAt = n => {
      const P = passes.get(n);
      if (!P) return 0;
      const ch = P.map(p => { const a = pos(p.A, p.k, n); return [a, p.B ? pos(p.B, p.k, n) : a + Math.PI + (p.A.na === n ? -1 : 1) * (a - th(p.A, n)), p.k, !p.B]; });
      let c = 0;
      for (let i = 0; i < ch.length; i++) for (let j = i + 1; j < ch.length; j++) {
        if (ch[i][3] && ch[j][3]) continue;
        if (between(ch[j][0], ch[i][0], ch[i][1]) !== between(ch[j][1], ch[i][0], ch[i][1])) c += Math.min(wK(ch[i][2]), wK(ch[j][2]));
      }
      return c;
    };
    for (let it = 0; it < 30; it++) {
      let better = false;
      order.forEach(o => {
        const ord = ordOf.get(o);
        if (ord.length < 3) return;
        for (let i = 0; i < ord.length; i++) {
          const c0 = crossAt(o.na) + crossAt(o.nb), k = ord[i];
          let bj = i, bc = c0;
          for (let j = 0; j < ord.length; j++) {
            if (j === i) continue;
            ord.splice(ord.indexOf(k), 1); ord.splice(j, 0, k);
            const c = crossAt(o.na) + crossAt(o.nb);
            if (c < bc - 1e-9) { bc = c; bj = j; }
          }
          ord.splice(ord.indexOf(k), 1); ord.splice(bj, 0, k);
          if (bj !== i) better = true;
        }
      });
      order.forEach(o => {
        const ord = ordOf.get(o);
        for (let i = 0; i + 1 < ord.length; i++) {
          const c0 = crossAt(o.na) + crossAt(o.nb);
          [ord[i], ord[i + 1]] = [ord[i + 1], ord[i]];
          if (crossAt(o.na) + crossAt(o.nb) < c0 - 1e-9) better = true;
          else [ord[i], ord[i + 1]] = [ord[i + 1], ord[i]];
        }
      });
      if (!better) break;
    }
    const lane = new Map();
    order.forEach(o => { let off = -o.w / 2; const L = {}; ordOf.get(o).forEach(k => { const w = width(k); L[k] = { m: off + w / 2, w }; off += w; }); lane.set(o, L); });
    // a bundle that goes straight on into another is shifted so its strands line up (at most 0.6 of its width)
    const shift = new Map(order.map(o => [o, 0])), cons = [];
    keys.forEach(k => {
      const w = walks[k];
      for (let j = 0; j + 1 < w.length; j++) {
        const A = w[j].sg, B = w[j + 1].sg, n = other(A, w[j].from), oA = bySeg.get(A), oB = bySeg.get(B), u = leave(A, n), v = leave(B, n);
        if (u[0] * v[0] + u[1] * v[1] > -0.999) continue;
        cons.push({ oA, oB, sA: oA.nb === n ? 1 : -1, sB: oB.na === n ? 1 : -1, lA: lane.get(oA)[k].m, lB: lane.get(oB)[k].m, w: lane.get(oA)[k].w + lane.get(oB)[k].w });
      }
    });
    for (let it = 0; it < 200; it++) order.forEach(o => {
      let sw = 0.02, sx = 0;
      cons.forEach(c => {
        if (c.oA === o) { sx += c.w * (c.sA * c.sB * (shift.get(c.oB) + c.lB) - c.lA); sw += c.w; }
        else if (c.oB === o) { sx += c.w * (c.sB * c.sA * (shift.get(c.oA) + c.lA) - c.lB); sw += c.w; }
      });
      shift.set(o, Math.max(-o.w * 0.6, Math.min(o.w * 0.6, sx / sw)));
    });
    order.forEach(o => { const d = shift.get(o); Object.values(lane.get(o)).forEach(q => { q.m += d; }); });

    // each strand: its legs offset to their lanes, a lane change straight on a
    // short S, every corner an arc of radius R0 -/+ its lane
    const out = [];
    keys.forEach(k => {
      const w = walks[k];
      if (!w.length) return;
      const pieces = w.map(x => {
        const o = bySeg.get(x.sg), L = lane.get(o)[k], fwd = o.na === x.from;
        const pl = o.pl.map(v => v.slice());
        if (!fwd) pl.reverse();
        return { pl, m: fwd ? L.m : -L.m, w: L.w };
      });
      const legs = [];
      pieces.forEach(pc => {
        const [a, b] = pc.pl, L = hyp(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
        const prev = legs[legs.length - 1];
        // a piece straight on from the last with the same lane extends it
        if (prev && Math.abs(crs(prev.d, d)) < 0.02 && prev.d[0] * d[0] + prev.d[1] * d[1] > 0 && Math.abs(prev.m - pc.m) < 0.5) { prev.b = b; return; }
        legs.push({ a, b, d, n: [-d[1], d[0]], m: pc.m, w: pc.w });
      });
      const pts = [], ws = [], passAt = [];
      const put = (q, wd) => { pts.push(q); ws.push(wd); };
      const off = (lg, p) => [p[0] + lg.n[0] * lg.m, p[1] + lg.n[1] * lg.m];
      put(off(legs[0], legs[0].a), legs[0].w);
      for (let i = 0; i < legs.length - 1; i++) {
        const A = legs[i], B = legs[i + 1];
        const pn = places.findIndex((p, ii) => hyp(nodes[ii].p[0] - A.b[0], nodes[ii].p[1] - A.b[1]) < 0.5);
        if (pn >= 0) passAt.push(places[pn]);
        const c = crs(A.d, B.d), dt = A.d[0] * B.d[0] + A.d[1] * B.d[1], pA = off(A, A.b), pB = off(B, B.a);
        const lA = hyp(A.b[0] - A.a[0], A.b[1] - A.a[1]), lB = hyp(B.b[0] - B.a[0], B.b[1] - B.a[1]);
        if (Math.abs(c) < 0.17) {
          const s = Math.min(Math.max(6, Math.abs(A.m - B.m) * 2.5), 0.45 * Math.min(lA, lB));
          const P0 = [pA[0] - A.d[0] * s, pA[1] - A.d[1] * s], P3 = [pB[0] + B.d[0] * s, pB[1] + B.d[1] * s];
          for (let j = 0; j <= 10; j++) {
            const t = j / 10, u = 1 - t;
            put([u * u * u * P0[0] + 3 * u * u * t * pA[0] + 3 * u * t * t * pB[0] + t * t * t * P3[0], u * u * u * P0[1] + 3 * u * u * t * pA[1] + 3 * u * t * t * pB[1] + t * t * t * P3[1]], A.w + (B.w - A.w) * t);
          }
          continue;
        }
        const t = ((pB[0] - pA[0]) * B.d[1] - (pB[1] - pA[1]) * B.d[0]) / c, X = [pA[0] + A.d[0] * t, pA[1] + A.d[1] * t];
        const thA = Math.acos(Math.max(-1, Math.min(1, dt))), inr = Math.sign(B.d[0] * A.n[0] + B.d[1] * A.n[1]);
        let r = Math.max(2, R0 - inr * (A.m + B.m) / 2), cut = r * Math.tan(thA / 2);
        const cmax = 0.5 * Math.min(lA, lB);
        if (cut > cmax) { cut = cmax; r = cut / Math.tan(thA / 2); }
        const s0 = [X[0] - A.d[0] * cut, X[1] - A.d[1] * cut], s1 = [X[0] + B.d[0] * cut, X[1] + B.d[1] * cut];
        const C0 = [s0[0] + A.n[0] * inr * r, s0[1] + A.n[1] * inr * r], a0 = Math.atan2(s0[1] - C0[1], s0[0] - C0[0]);
        let da = Math.atan2(s1[1] - C0[1], s1[0] - C0[0]) - a0;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        put(s0, A.w);
        const nS = Math.max(3, Math.ceil(Math.abs(da) / (Math.PI / 24)));
        for (let j = 1; j < nS; j++) { const a = a0 + da * j / nS; put([C0[0] + Math.cos(a) * r, C0[1] + Math.sin(a) * r], A.w + (B.w - A.w) * j / nS); }
        put(s1, B.w);
      }
      const last = legs[legs.length - 1];
      put(off(last, last.b), last.w);
      // a strand also passes a place it goes straight through
      w.slice(1).forEach(x => { const n = x.from; if (nodes[n].place && !passAt.includes(places[n])) passAt.push(places[n]); });
      out.push({ k, pts, ws, w: Math.max.apply(null, pieces.map(pc => pc.w)), dem: pairs[k], pass: passAt });
    });

    // Colour groups (owner, 2026-12-29): the thinnest strands that run side
    // by side from a place they share, where one is the other ending earlier
    // (its whole way from that place is the start of the other's), are one
    // group, drawn together in one blended colour for their whole lengths:
    // side by side they read as one line. Strands that part in different
    // directions are not grouped, and a strand is in one group at most.
    const thin = k => width(k) <= scale * THINNEST + 1e-9;
    const wayFrom = (k, X) => (idx[k.split("|")[0]] === X ? walks[k].map(x => x.sg) : walks[k].map(x => x.sg).reverse());
    const nested = (k1, k2, X) => {
      const a = wayFrom(k1, X), b = wayFrom(k2, X), n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
      return true;
    };
    const cands = [];
    order.forEach(o => {
      const ord = ordOf.get(o);
      for (let i = 0; i < ord.length;) {
        if (!thin(ord[i])) { i++; continue; }
        const g = [ord[i]];
        let ends = ord[i].split("|").map(p => idx[p]), j = i + 1;
        for (; j < ord.length; j++) {
          const k = ord[j], ok = thin(k) ? ends.filter(X => k.split("|").map(p => idx[p]).includes(X) && g.every(m => nested(m, k, X))) : [];
          if (!ok.length) break;
          ends = ok; g.push(k);
        }
        if (g.length > 1) cands.push(g);
        i = j;
      }
    });
    // the biggest first; a side by side run joins strands of no group yet,
    // or adds to one group only those of it
    const groupOf = {};
    let groups = 0;
    cands.sort((a, b) => b.length - a.length || (a.join() < b.join() ? -1 : 1)).forEach(g => {
      const had = [...new Set(g.map(k => groupOf[k]).filter(x => x !== undefined))];
      if (had.length > 1 || (had.length === 1 && g.some(k => groupOf[k] === undefined))) return;
      const id = had.length ? had[0] : groups++;
      g.forEach(k => { groupOf[k] = id; });
    });
    out.forEach(st => { st.g = groupOf[st.k] === undefined ? groups++ : groupOf[st.k]; });
    // discs: big enough to take in every strand that ends there
    const discs = places.map((p, i) => {
      let a = 0;
      order.forEach(o => {
        if (o.na !== i && o.nb !== i) return;
        Object.values(lane.get(o)).forEach(q => { a = Math.max(a, Math.abs(q.m) + q.w / 2); });
      });
      return { p, x: nodes[i].p[0], y: nodes[i].p[1], r: Math.max(MIN_DISC, a + 2.5), a: a / scale };
    });
    return { strands: out, discs };
  }

  // The whole drawing. input as routes(); pos: place id -> [col,row] (the mean
  // of its stops); demand: "o|d" -> passengers an hour; order: the places in
  // the order of their letters (ties in the search fall the same way each time).
  function compute(input) {
    const places = input.order || Object.keys(input.places).sort();
    const pairs = {};
    Object.keys(input.demand).forEach(k => {
      const [o, d] = k.split("|"), v = Number(input.demand[k]);
      if (!(v > 0) || o === d || !input.places[o] || !input.places[d]) return;
      const key = pairKey(o, d);
      pairs[key] = (pairs[key] || 0) + v;
    });
    const via = routes(input);
    const xs = places.map(p => input.pos[p][0]), ys = places.map(p => input.pos[p][1]);
    const x0 = Math.min.apply(null, xs) - 2, y0 = Math.min.apply(null, ys) - 2;
    const k = W / (Math.max.apply(null, xs) - x0 + 2);
    const pos = Object.fromEntries(places.map(p => [p, [(input.pos[p][0] - x0) * k, (input.pos[p][1] - y0) * k]]));
    const net = layout(places, pos, pairs, via);
    // All the lines' widths, the thinnest too, scaled down until the discs
    // keep apart by at least the bigger one's radius (owner, 2026-12-29). A
    // disc takes in the strands that end at it, and their lanes scale with
    // the widths, so the scale is found on the discs alone, then drawn once.
    let dr = strands(places, pairs, net, 1), scale = 1;
    const fits = sc => {
      const D = dr.discs, r = D.map(c => Math.max(MIN_DISC, sc * c.a + 2.5));
      for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) {
        if (hyp(D[i].x - D[j].x, D[i].y - D[j].y) < r[i] + r[j] + Math.max(r[i], r[j]) - 1e-9) return false;
      }
      return true;
    };
    if (!fits(1)) {
      let lo = 0, hi = 1;
      for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
      scale = Math.max(0.2, Math.floor(lo * 1000) / 1000);   // no thinner than a fifth
      dr = strands(places, pairs, net, scale);
    }
    net.stats.scale = Math.round(scale * 1000) / 1000;
    return { w: W, h: net.H, via, stats: net.stats, strands: dr.strands, discs: dr.discs };
  }

  const api = { compute, routes, W };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GoodServiceDesireLayout = api;
})(typeof window !== "undefined" ? window : this);
