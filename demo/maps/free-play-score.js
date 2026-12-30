/* Free play's score (docs/FREE_PLAY.md, section 2 and stage 1).

   A free-play map has no PAR, and the course's timetable search is too slow
   for its size, so a network is scored in two steps:

   R0  the static estimate, shown at once (provisional). Each boarding costs
       half the route's headway and each change the walk, half the next
       headway and T2's transfer cost averaged over a wait spread evenly
       across that headway. Its quickest path for each trip (origin place to
       destination place) fixes that trip's legs: which route it boards
       where, where it gets off and where it changes.
   R1  the timetable for those fixed paths (transferSearch, docs/FREE_PLAY.md
       stage 5): each route in turn gets its timing stop and layover split
       and, if trips change to or from it, its offset, scored by following
       every trip's fixed legs (fixedPathScore) with platform conflicts
       weighed in. Waits and changes use exactly the event graph's terms
       (buildEventGraphBasis): ride time with platform service delay, T2's
       cost of the planned wait, the walk and the wait itself, and the
       origin wait of passengers arriving evenly through the hour
       (originEventIntervals). The estimate spreads each route's layover
       over its loop, since its timing stops are not chosen yet.

   Each sweep that improved, and the end, is scored once in full
   (evaluateSolution, freeTimetable), and the best of those is the number
   the player sees and the plans the passengers follow. The course's
   search ladder is not used on free maps.

   Stage 0 measured this on the course maps (docs/FREE_PLAY.md, "stage 0
   results"): 7.8% of network pairs ordered differently from the course's
   score, the course's best network found on all seven maps. No re-solve
   (owner, seventh round).

   Paths are keyed by each route's id, not its index: the search reorders
   and reroots the routes (a rerooted route keeps its id). */
(function () {
  "use strict";

  // T2's cost averaged over a planned wait spread evenly over a headway.
  const penaltyCache = new Map();
  function avgTransferPenalty(h) {
    const key = Math.round(h * 1e6);
    if (penaltyCache.has(key)) return penaltyCache.get(key);
    const n = 400; let s = 0;
    for (let i = 0; i < n; i++) s += transferCost((i + 0.5) * h / n, h);
    penaltyCache.set(key, s / n);
    return s / n;
  }

  // R0 on `contexts` (any timetable: it reads only routes, rides and
  // headways). Returns {ok, avgTravelTime, odCost, paths} where paths[od]
  // is [{rid, board, alight, target}] (target: the stop of the next leg,
  // absent on the last).
  // opts.neutralLayover: price each ride as its in-motion time plus its
  // share of the route's layover (the share of the loop it covers), not the
  // layover at whichever timing stops the routes happen to have: the
  // timetable search moves those, and the paths fixed here should not
  // depend on them (owner's question, 2026-12-13).
  function neutralRide(rc, frm, to) {
    const route = rc.route, cycle = route.baseCycleTime;
    const arr = (to === route.anchor1 ? cycle : departureTime(route, to)) - BASE_DWELL * 0.5;
    const motion = mod(arr - departureTime(route, frm), cycle);
    return motion * (1 + totalLayoverMinutes(rc) / cycle);
  }
  function staticEstimate(contexts, demand, places, opts) {
    const neutral = !!(opts && opts.neutralLayover);
    const graph = buildEventGraphBasis(contexts, places);
    const rid = contexts.map(function (rc) { return rc.route.id; });
    const head = contexts.map(function (rc) { return 60 / rc.frequency; }), pen = head.map(avgTransferPenalty);
    // One event per (route, stop) carries that stop's ride options.
    const first = {};
    graph.events.forEach(function (ev, eid) { const k = ev.ci + "|" + ev.stop; if (first[k] === undefined) first[k] = eid; });
    const nodes = Object.keys(first).sort(), servedAt = {};
    nodes.forEach(function (k) { const ev = graph.events[first[k]]; (servedAt[ev.stop] = servedAt[ev.stop] || []).push(ev.ci); });
    const entries = Object.keys(demand).filter(function (k) { return demand[k] > 0; });
    const dests = Array.from(new Set(entries.map(function (k) { return k.split("|")[1]; }))).sort();
    const odCost = {}, paths = {};
    let tot = 0, sum = 0;
    for (const d of dests) {
      const inD = new Set(places[d] || []);
      // A[node]: minutes from boarding route ci at stop s (after the wait)
      // to arriving in d.
      const A = {}, choice = {};
      nodes.forEach(function (k) { A[k] = Infinity; });
      for (let it = 0, changed = true; changed && it < 200; it++) {
        changed = false;
        for (const k of nodes) {
          const eid = first[k], ev = graph.events[eid];
          let best = A[k], pick = choice[k];
          for (const leg of graph.legs[eid]) {
            const ride = neutral ? neutralRide(contexts[ev.ci], ev.stop, leg.alight) : leg.nominalRide;
            if (inD.has(leg.alight)) { if (ride < best - 1e-12) { best = ride; pick = { alight: leg.alight }; } continue; }
            if (leg.site === undefined) continue;
            for (const t of places[leg.site] || []) {
              const walk = walkingMinutesBetweenStops(leg.alight, t);
              for (const ci2 of servedAt[t] || []) {
                if (ci2 === ev.ci && t === ev.stop) continue;
                const c = ride + walk + head[ci2] / 2 + pen[ci2] + A[ci2 + "|" + t];
                if (c < best - 1e-12) { best = c; pick = { alight: leg.alight, target: t, ci2: ci2 }; }
              }
            }
          }
          if (best < A[k] - 1e-12) { A[k] = best; choice[k] = pick; changed = true; }
        }
      }
      for (const key of entries) {
        const parts = key.split("|"), o = parts[0];
        if (parts[1] !== d) continue;
        let best = Infinity, start = null;
        for (const s of places[o] || []) for (const ci of servedAt[s] || []) {
          const c = head[ci] / 2 + A[ci + "|" + s];
          if (c < best - 1e-12) { best = c; start = ci + "|" + s; }
        }
        if (!Number.isFinite(best)) return { ok: false, reason: "unreachable", od: key };
        const follow = function (startKey) {
          const path = [];
          for (let k = startKey, guard = 0; k && guard < 20; guard++) {
            const p = choice[k], sep = k.indexOf("|"), ci = Number(k.slice(0, sep)), s = k.slice(sep + 1);
            if (!p) return null;
            if (!p.target) { path.push({ rid: rid[ci], board: s, alight: p.alight }); break; }
            path.push({ rid: rid[ci], board: s, alight: p.alight, target: p.target });
            k = p.ci2 + "|" + p.target;
          }
          return path;
        };
        const path = follow(start);
        if (!path) return { ok: false, reason: "no_path", od: key };
        odCost[key] = best; paths[key] = path;
        tot += demand[key]; sum += demand[key] * best;
      }
    }
    if (!(tot > 0)) return { ok: false, reason: "no_demand" };
    return { ok: true, avgTravelTime: sum / tot, odCost: odCost, paths: paths };
  }

  // Ride times do not depend on the offsets: kept per route object (a
  // rerooted route is another object) across trial timetables.
  const RIDES = new WeakMap();
  function cachedRide(rc, trip, board, alight) {
    let m = RIDES.get(rc.route);
    if (!m) { m = new Map(); RIDES.set(rc.route, m); }
    const key = rc.buses + "|" + rc.frequency + "|" + rc.layoverFraction + "|" + trip + "|" + board + "|" + alight;
    let r = m.get(key);
    if (r === undefined) {
      r = { ride: eventRideTime(rc, trip, board, alight),
            wraps: departureTime(rc.route, alight) < departureTime(rc.route, board) - 1e-12 };
      m.set(key, r);
    }
    return r;
  }

  // The fixed paths compiled once per network: each distinct suffix of legs
  // is one node {rid, board, alight, next} (next: the node of the rest, or
  // -1), and trips with the same legs share one root, their demand summed.
  const COMPILED = new WeakMap();
  function compile(paths, demand) {
    let c = COMPILED.get(paths);
    if (c && c.demand === demand) return c;
    const nodes = [], index = new Map(), roots = new Map();
    function node(legs, j) {
      if (j >= legs.length) return -1;
      const next = node(legs, j + 1), leg = legs[j];
      const key = leg.rid + ">" + leg.board + ">" + leg.alight + ">" + next;
      let i = index.get(key);
      if (i === undefined) { i = nodes.length; index.set(key, i); nodes.push({ rid: leg.rid, board: leg.board, alight: leg.alight, next: next }); }
      return i;
    }
    for (const key of Object.keys(paths)) {
      const dem = demand[key];
      if (!(dem > 0)) continue;
      const root = node(paths[key], 0);
      roots.set(root, (roots.get(root) || 0) + dem);
    }
    // Children before parents, so one pass computes every node.
    const order = []; const seen = new Uint8Array(nodes.length);
    function visit(i) { if (i < 0 || seen[i]) return; seen[i] = 1; visit(nodes[i].next); order.push(i); }
    for (let i = 0; i < nodes.length; i++) visit(i);
    c = { demand: demand, nodes: nodes, order: order, roots: Array.from(roots.entries()) };
    COMPILED.set(paths, c);
    return c;
  }

  // transferCost(wait, h) by exact arguments. Waits repeat across trial
  // timetables (fixed rides, offsets on a minute grid), and its exp was a
  // fifth of a 128-tile map's full score.
  const TRANSFER_COSTS = new Map();
  function memoTransferCost(wait, h) {
    let m = TRANSFER_COSTS.get(h);
    if (!m) { m = new Map(); TRANSFER_COSTS.set(h, m); }
    let c = m.get(wait);
    if (c === undefined) {
      if (m.size > 200000) m.clear();
      c = transferCost(wait, h); m.set(wait, c);
    }
    return c;
  }

  // R1's score of one timetable: every trip along its fixed legs.
  // Same checks and return shape as travelTimeScore.
  function fixedPathScore(contexts, demand, places, paths, platform, rideCache) {
    for (const rc of contexts) {
      if (rc.frequency < 1 || !frequencyFeasible(rc.route, rc.buses, rc.frequency)) return { ok: false };
      if (rc.route.anchor2) {
        const legal = legalLayoverFractions(rc);
        if (!legal.some(function (f) { return Math.abs(f - rc.layoverFraction) <= 1e-9; })) return { ok: false };
      }
    }
    platform = platform || platformSchedulePenalty(contexts);
    const cp = compile(paths, demand), nodes = cp.nodes;
    const built = buildDepartureEvents(contexts), events = built.events;
    const serviceDelays = platformServiceDelays(contexts), anyDelay = Object.keys(serviceDelays).length > 0;
    const t2 = TRANSFER_COST_T2;
    const ciOf = new Map(); contexts.forEach(function (rc, ci) { ciOf.set(rc.route.id, ci); });
    const at = new Map();  // "ci|stop" -> event ids
    events.forEach(function (ev, eid) { const k = ev.ci + "|" + ev.stop; let l = at.get(k); if (!l) at.set(k, l = []); l.push(eid); });
    const md = function (x) { x = x % 60; return x < 0 ? x + 60 : x; };   // mod(x, 60)
    const nodeIds = new Array(nodes.length), nodeVals = new Array(nodes.length);
    for (const i of cp.order) {
      const nd = nodes[i], ci = ciOf.get(nd.rid);
      const ids = ci === undefined ? null : at.get(ci + "|" + nd.board);
      if (!ids || !ids.length) return { ok: false };
      const rc = contexts[ci], vals = new Float64Array(ids.length);
      // This node's rides by trip, for this route state (rerooted route
      // object, buses, frequency, layover split): offsets do not change them.
      const stateRoute = rc.route, stateKey = rc.buses + "|" + rc.frequency + "|" + rc.layoverFraction;
      let byState = nd.rides && nd.rides.get(stateRoute);
      if (!byState) { if (!nd.rides) nd.rides = new Map(); byState = new Map(); nd.rides.set(stateRoute, byState); }
      let tripRides = byState.get(stateKey);
      if (!tripRides) { tripRides = []; byState.set(stateKey, tripRides); }
      const nextIds = nd.next >= 0 ? nodeIds[nd.next] : null, nextVals = nd.next >= 0 ? nodeVals[nd.next] : null;
      let walk = 0, h = 0;
      if (nextIds) {
        walk = walkingMinutesBetweenStops(nd.alight, nodes[nd.next].board);
        const nf = contexts[ciOf.get(nodes[nd.next].rid)].frequency; h = nf ? 60.0 / nf : 0;
      }
      for (let q = 0; q < ids.length; q++) {
        // Ride to the alighting stop on this trip, with the platform service
        // delay there, as buildEventGraphBasis's legs.
        const ev = events[ids[q]];
        let cr = tripRides[ev.trip];
        if (!cr) cr = tripRides[ev.trip] = cachedRide(rc, ev.trip, ev.stop, nd.alight);
        let r = cr.ride;
        if (anyDelay) {
          const alightTrip = cr.wraps ? mod(ev.trip + rc.buses, rc.frequency) : ev.trip;
          const delay = Math.max(0, Number(serviceDelays[ci + "|" + nd.alight + "|" + alightTrip] || 0));
          if (delay > 0) r += delay;
        }
        if (!nextIds) { vals[q] = r; continue; }
        const ready = md(ev.phase + r + walk);
        let best = Infinity;
        for (let u = 0; u < nextIds.length; u++) {
          const wait = md(events[nextIds[u]].phase - ready);
          const c = r + (t2 ? memoTransferCost(wait, h) : TRANSFER_PENALTY) + walk + wait + nextVals[u];
          if (c < best) best = c;
        }
        vals[q] = best;
      }
      nodeIds[i] = ids; nodeVals[i] = vals;
    }
    // Passengers reach the first stop evenly through the hour: the same
    // integral as originEventIntervals (costOnly), over the first leg's events.
    const phaseKey = function (x) { return mod(Math.round(mod(x, 60) * 1e12) / 1e12, 60); };
    let totalWeighted = 0, totalDemand = 0;
    for (const [root, dem] of cp.roots) {
      const ids = nodeIds[root], vals = nodeVals[root], nc = ids.length, ph = new Array(nc);
      for (let j = 0; j < nc; j++) ph[j] = events[ids[j]].phase;
      const phases = Array.from(new Set(ph.map(phaseKey))).sort(function (a, b) { return a - b; });
      let integral = 0;
      for (let k = 0; k < phases.length; k++) {
        const start = phases[k], next = phases[(k + 1) % phases.length];
        let gap = md(next - start); if (phases.length === 1) gap = 60;
        let best = Infinity;
        for (let j = 0; j < nc; j++) { let delta = md(ph[j] - start); if (delta <= 1e-12) delta = 60; const v = delta + vals[j]; if (v < best) best = v; }
        integral += gap * best - 0.5 * gap * gap;
      }
      const cost = integral / 60;
      if (!Number.isFinite(cost)) return { ok: false };
      totalWeighted += dem * cost; totalDemand += dem;
    }
    if (!(totalDemand > 0)) return { ok: false };
    return { ok: true, avgTravelTime: totalWeighted / totalDemand, platformPenalty: platform.totalShortfall };
  }

  // Transfer-aware timetable search (docs/FREE_PLAY.md, stage 5; owner,
  // 2026-12-13: "we don't need to check every anchors and phases
  // combination"). Coordinate descent on the fixed-path score: each route
  // in turn gets the timing stop (anchor) and layover split that minimise
  // it with the others held -- where buses lay over changes the ride of
  // everyone riding through, on every route -- and, if any trip transfers
  // to or from it, the offset too: offsets matter only where trips change
  // bus (and at shared platforms). Routes are visited by transferring
  // demand, the busiest first (its offset stays 0: it sets the clock).
  // Sweeps repeat until none improves. Leaves contexts in the best state.
  async function transferSearch(contexts, demand, places, paths, opts) {
    opts = opts || {};
    const maxSweeps = opts.maxSweeps || 3, yieldEvery = opts.yieldEvery || 50;
    const platformWeight = opts.platformWeight == null ? 0.06 : opts.platformWeight;
    const stale = opts.stale || function () { return false; };
    const deadline = opts.deadline || Infinity;  // Date.now() ms: stop there, keep the best so far
    let evaluations = 0, n = 0;
    function objective() {
      evaluations++;
      const r = fixedPathScore(contexts, demand, places, paths);
      // The full score charges the passengers a platform conflict delays
      // (platformPassengerDelayMinutes), which the fixed paths do not see:
      // weigh the conflicts' shortfall instead (map 4002: 19.9 shortfall
      // minutes cost 1.17 minutes a passenger).
      return r && r.ok ? r.avgTravelTime + platformWeight * Number(r.platformPenalty || 0) : Infinity;
    }
    // Candidate anchors per route (reciprocal pairs once, as
    // optimizeOffsetsFromSeed), seeded at the first in sorted order with
    // the balanced legal split and offset 0.
    const anchorsOf = contexts.map(function (rc) {
      if (rc.frequency < 1 || !frequencyFeasible(rc.route, rc.buses, rc.frequency)) return null;
      const supplied = rc.route, variants = new Map();
      for (const stop of stopsOn(supplied).slice().sort()) {
        const rooted = rerootRouteForAnchor(supplied, stop); if (!rooted) continue;
        rc.route = rooted;
        if (legalLayoverFractions(rc).length) variants.set(stop, rooted);
      }
      // Platforms where no route may lay over (the map's noLayoverStops,
      // owner 2026-12-13): no timing stop there, first or second. A route
      // with no other choice keeps them all.
      const noLayover = opts.noLayover;
      if (noLayover && noLayover.size) {
        const allowed = Array.from(variants).filter(function (e) {
          return !noLayover.has(e[1].anchor1) && !(e[1].anchor2 && noLayover.has(e[1].anchor2));
        });
        if (allowed.length) { variants.clear(); allowed.forEach(function (e) { variants.set(e[0], e[1]); }); }
      }
      const reps = [], skip = new Set();
      for (const [stop, rooted] of variants) {
        if (skip.has(stop)) continue;
        reps.push(rooted);
        const partner = rooted.anchor2;
        if (partner && partner !== stop && variants.has(partner) && variants.get(partner).anchor2 === stop) skip.add(partner);
      }
      if (!reps.length) return null;
      rc.route = reps[0]; rc.layoverFraction = balancedLegalLayoverFraction(rc); rc.offset = 0;
      return reps;
    });
    if (anchorsOf.some(function (x) { return !x; })) return { ok: false };
    const flow = contexts.map(function () { return 0; });
    const ridToCi = new Map(); contexts.forEach(function (rc, ci) { ridToCi.set(rc.route.id, ci); });
    for (const key of Object.keys(paths)) {
      const legs = paths[key], dem = demand[key];
      if (!(dem > 0) || !legs || legs.length < 2) continue;
      for (const leg of legs) { const ci = ridToCi.get(leg.rid); if (ci !== undefined) flow[ci] += dem; }
    }
    const order = contexts.map(function (rc, i) { return i; })
      .sort(function (a, b) { return flow[b] - flow[a] || a - b; });
    const clock = flow[order[0]] > 0 ? order[0] : -1;
    let best = objective();
    if (!Number.isFinite(best)) return { ok: false, evaluations: evaluations };
    for (let sweep = 0; sweep < maxSweeps; sweep++) {
      let improved = false;
      for (const ci of order) {
        const rc = contexts[ci], period = phasePeriodForFrequency(rc.frequency);
        const offsets = (flow[ci] > 0 && ci !== clock) ? Array.from({ length: period }, function (_, j) { return j; }) : [rc.offset];
        let bestRoute = rc.route, bestOffset = rc.offset, bestFraction = rc.layoverFraction;
        // Two passes, a sum instead of a product: timing stop and split with
        // the offset held, then offset and split with the timing stop held.
        const passes = [[anchorsOf[ci], null], [null, offsets]];
        for (const [anchorList, offsetList] of passes) {
          for (const rooted of anchorList || [bestRoute]) {
            rc.route = rooted;
            for (const f of legalLayoverFractions(rc)) for (const o of offsetList || [bestOffset]) {
              rc.layoverFraction = f; rc.offset = o;
              const v = objective();
              if (v < best - 1e-9) { best = v; bestRoute = rooted; bestOffset = o; bestFraction = f; improved = true; }
              if (++n % yieldEvery === 0) {
                await new Promise(function (r) { setTimeout(r, 0); });
                if (stale()) { rc.route = bestRoute; rc.offset = bestOffset; rc.layoverFraction = bestFraction; return { ok: false, stale: true, evaluations: evaluations }; }
                if (Date.now() > deadline) {
                  rc.route = bestRoute; rc.offset = bestOffset; rc.layoverFraction = bestFraction;
                  return { ok: true, timedOut: true, evaluations: evaluations, fixedScore: best };
                }
              }
            }
          }
          rc.route = bestRoute; rc.offset = bestOffset; rc.layoverFraction = bestFraction;
        }
      }
      if (!improved) break;
      if (opts.onSweep) { await opts.onSweep(); if (stale()) return { ok: false, stale: true, evaluations: evaluations }; }
    }
    return { ok: true, evaluations: evaluations, fixedScore: best, routesWithTransfers: flow.filter(function (x) { return x > 0; }).length };
  }

  // Free play's timetable search (docs/FREE_PLAY.md, stage 5): the static
  // estimate with each route's layover spread over its loop (its timing
  // stops are not chosen yet) fixes every trip's path; transferSearch times
  // the routes for them; each sweep that improved, and the end, is scored
  // in full (evaluateSolution), and the best full score is kept.
  // opts: stale() (an edit superseded it), deadline (Date.now() ms),
  // noLayover (a Set of stops no route may lay over at),
  // onEstimate(minutes), onImproved(evaluation) (awaited; contexts are in
  // that timetable). Leaves contexts in the best timetable.
  async function freeTimetable(contexts, demand, places, opts) {
    opts = opts || {};
    const r0 = staticEstimate(contexts, demand, places, { neutralLayover: true });
    if (!r0 || !r0.ok) return { ok: false, reason: (r0 && r0.reason) || "estimate" };
    if (opts.onEstimate) opts.onEstimate(r0.avgTravelTime);
    let best = null, bestState = null;
    const snap = function () { return contexts.map(function (rc) { return { route: rc.route, offset: rc.offset, layoverFraction: rc.layoverFraction }; }); };
    async function consider() {
      const ev = evaluateSolution(ALL_STOPS, contexts, demand, places);
      if (!(ev && ev.ok) || (best && !(ev.avgTravelTime < best.avgTravelTime - 1e-9))) return;
      best = ev; bestState = snap();
      if (opts.onImproved) await opts.onImproved(ev);
    }
    const res = await transferSearch(contexts, demand, places, r0.paths,
      { stale: opts.stale, deadline: opts.deadline, onSweep: consider, platformWeight: opts.platformWeight, noLayover: opts.noLayover });
    if (!res.ok) return { ok: false, stale: !!res.stale, evaluations: res.evaluations };
    await consider();
    if (bestState) contexts.forEach(function (rc, i) { rc.route = bestState[i].route; rc.offset = bestState[i].offset; rc.layoverFraction = bestState[i].layoverFraction; });
    return best ? { ok: true, avgTravelTime: best.avgTravelTime, result: best, estimate: r0.avgTravelTime,
                    evaluations: res.evaluations, timedOut: !!res.timedOut }
                : { ok: false, reason: "schedule", evaluations: res.evaluations };
  }

  window.GoodServiceFreeScore = { staticEstimate: staticEstimate, fixedPathScore: fixedPathScore, avgTransferPenalty: avgTransferPenalty,
                                  transferSearch: transferSearch, freeTimetable: freeTimetable };
})();
