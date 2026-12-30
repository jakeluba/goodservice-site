/* Departure boards (owner, 2026-11-29, 2026-12-27). Nothing here is read by
   scoring, passengers' plans or bus physics, and it keeps its own memory
   (WeakMaps and tables) instead of new fields on the bus states. Its
   forecasts also tell the passengers' happiness when a bus will come
   (expectedDepartures, maps/passenger-happiness.js), a followed bus's notice
   and the detailed timetable's marks how late a bus is (busDelay).

   A place's board shows under its name while the mouse is on the name, and
   stays after a click or a tap on it, until the next one or one on the board
   itself. The schematic view shows no boards. A mouse resting on
   a stop, or a finger held on one, shows it too, for as long. It has as many
   rows as departures are scheduled at the place in half an hour, four at
   most: the next ones expected, soonest first, "1 Madison 5min" -- route
   number, direction (the place of the next anchor on the route) and the
   whole minutes until the bus is expected to leave, live; "due" in the last
   one, and no row without a live time.

   Which trip a bus is on is the simulation's own identity
   (lastScheduledDepartureAbs, carried stop to stop; latched at an anchor).
   A bus on an ordinary stop keeps its delay to the next one; at an anchor it
   holds for its slot, so it leaves no earlier than scheduled. */
(function() {
  "use strict";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const REFRESH_MS = 400, SAME = 0.05;

  function anchorsOf(r) {
    return [r.route.displayAnchor1, r.route.displayAnchor2].filter(function(s, i, a) { return s && a.indexOf(s) === i; });
  }
  function scheduled(r) {
    return r && r.buses > 0 && !r.retiring && r.route && typeof routeTimetableIsCurrent === "function" &&
      routeTimetableIsCurrent(r.route, r.buses);
  }

  // ---- When a bus can next leave a stop ------------------------------
  // The stop a bus serves next (the one it is at, while it serves it), and
  // when it will be ready to leave: the remaining service, the drive, and
  // the stops on the way -- as forecastNextAnchor counts them.
  function nextVisit(r, bs, stop, nowAbs) {
    const gp = r.route.gridPath;
    if (!gp || !gp.stopList || !gp.stopList.length) return null;
    if (bs.dwelling && bs.dwellStopNid && bs.lastDepartureStopNid !== bs.dwellStopNid &&
        (!stop || stop === bs.dwellStopNid)) {
      const ready = forecastNormalReadyAbs(bs);
      return { stop: bs.dwellStopNid, readyAbs: Math.max(nowAbs, Number.isFinite(ready) ? ready : nowAbs), here: true };
    }
    let elapsed = 0;
    if (bs.dwelling) elapsed += Math.max(0, forecastNormalReadyAbs(bs) - nowAbs) + CITY_STOP_DEPARTURE_DELAY;
    const visits = gp.stopList.map(function(st) {
      let delta = mod(st.frontDist - bs.dist, gp.totalLength);
      // The stop it is at, or has just left: a bus leaving a two-bus stop
      // from the rear position is still short of the stop's marker.
      const justHere = bs.dwelling ? st.nid === bs.dwellStopNid : st.nid === bs.lastDepartureStopNid;
      // Heading for a two-bus stop's shifted front berth, the bus may be past
      // the stop's marker yet still owe the stop: physics drives to the live
      // target while it is ahead (review of #391).
      const d1 = !bs.dwelling && bs.d1ServiceTarget;
      if (d1 && d1.nid === st.nid && d1.frontDist > bs.dist - 0.05) return { stop: st.nid, delta: Math.max(0, d1.frontDist - bs.dist) };
      if (delta < 1e-6 || (justHere && delta < VEHICLE_LENGTH + 2 * TILE)) delta += gp.totalLength;
      return { stop: st.nid, delta: delta };
    }).sort(function(x, y) { return x.delta - y.delta; });
    const target = stop ? visits.find(function(v) { return v.stop === stop; }) : visits[0];
    if (!target) return null;
    const readyAt = function(goal) {
      let t = elapsed + forecastDrivingMinutes(gp, bs.dist, bs.dist + goal.delta);
      visits.forEach(function(v) {
        if (v.delta > goal.delta + 1e-6) return;
        t += CITY_STOP_APPROACH_DELAY + BASE_DWELL;
        if (v.delta < goal.delta - 1e-6) t += CITY_STOP_DEPARTURE_DELAY;
      });
      return nowAbs + t;
    };
    // The last anchor on the way, where the bus may hold for its slot. Its
    // own forecast chains through any anchor before it, so a stop beyond
    // both anchors counts both holds (owner, 2026-11-30: the first anchor
    // alone left out the wait at the second).
    const anchors = anchorsOf(r);
    const via = visits.filter(function(v) { return v.delta < target.delta - 1e-6 && anchors.indexOf(v.stop) >= 0; }).pop();
    let from = via ? { stop: via.stop, readyAbs: readyAt(via) } : null;
    // Waiting at a timing stop now: the stops after it come once that wait
    // is over, not once boarding is (owner, 2026-11-30).
    if (!from && bs.dwelling && anchors.indexOf(bs.dwellStopNid) >= 0 && bs.lastDepartureStopNid !== bs.dwellStopNid)
      from = { stop: bs.dwellStopNid, readyAbs: Math.max(nowAbs, forecastNormalReadyAbs(bs)) };
    return { stop: target.stop, readyAbs: readyAt(target), here: false, via: from };
  }

  // The trip a bus serves next at `stop` (its scheduled departure) and when
  // it is expected to leave; `stop` omitted: its next stop. At an anchor the
  // bus holds for its slot, and the slot is the one midpoint-and-snap will
  // pick for its forecast arrival; elsewhere the trip carries on from its
  // last departure and may leave early.
  // Claims are kept for one refresh: a stop beyond an anchor reuses the
  // anchor's claim, and a bus's delay reuses the boards'.
  let claimMemo = new Map();
  function busClaim(r, rc, bs, stop, nowAbs) {
    let byStop = claimMemo.get(bs);
    if (!byStop) claimMemo.set(bs, byStop = new Map());
    const key = (stop || "") + "@" + nowAbs;
    // A guard only: a claim does not lead back to itself
    // (anchorLastDeparture).
    if (byStop.has(key)) return byStop.get(key) === PENDING ? null : byStop.get(key);
    byStop.set(key, PENDING);
    const c = computeClaim(r, rc, bs, stop, nowAbs);
    byStop.set(key, c);
    return c;
  }
  const PENDING = {};
  // The departure midpoint-and-snap will start from at an anchor when this
  // bus gets there: the last departure there so far, or -- if another bus of
  // the route leaves it first -- that bus's expected departure (the
  // regulation takes the last actual departure plus a headway). Using only
  // the departure so far gave a second bus the slot of the bus ahead, a
  // headway off (owner, 2026-12-14: boards unreliable past the second anchor).
  function anchorLastDeparture(r, rc, bs, stop, readyAbs, nowAbs) {
    const st = layoverScheduleState[layoverScheduleKey(r.route, stop)];
    let lrd = st ? st.lrdAbs : null, ahead = null;
    const mine = (r.busStates || []).indexOf(bs);
    (r.busStates || []).forEach(function(o, i) {
      if (o === bs) return;
      // A bus that cannot be ready by then, even holding nowhere, is not
      // ahead, and its claims are not asked for. So a claim asks only for
      // earlier ones and never leads back to itself; asked for, the loop was
      // cut at whichever bus was asked about first, and one bus had two
      // trips at one moment (DECISIONS.md 2026-12-29).
      const v = o.transition ? null : anchorVisit(r, o, stop, nowAbs);
      if (!v || v.readyAbs > readyAbs + 1e-9) return;
      const t = anchorReady(r, rc, o, stop, nowAbs);
      if (!Number.isFinite(t) || t > readyAbs + 1e-9 || (Math.abs(t - readyAbs) <= 1e-9 && i > mine)) return;
      // The bus immediately ahead: latest ready, and on a tie the higher
      // index (each bus of an equal-ready group follows the one before it).
      if (!ahead || t > ahead.t + 1e-9 || (Math.abs(t - ahead.t) <= 1e-9 && i > ahead.i)) ahead = { o: o, t: t, i: i };
    });
    if (ahead) {
      const c = busClaim(r, rc, ahead.o, stop, nowAbs);
      if (c && Number.isFinite(c.expected) && (!Number.isFinite(lrd) || c.expected > lrd)) lrd = c.expected;
    }
    return lrd;
  }
  // When the bus is ready to leave an anchor (before holding for its slot).
  let readyMemo = new Map();
  function readyMemoOf(bs) {
    let byStop = readyMemo.get(bs);
    if (!byStop) readyMemo.set(bs, byStop = new Map());
    return byStop;
  }
  // Its visit there, worked out once: every other bus's claim asks for it,
  // and it goes through all the route's stops (review of #636).
  function anchorVisit(r, bs, stop, nowAbs) {
    const memo = readyMemoOf(bs), key = "visit " + stop + "@" + nowAbs;
    if (!memo.has(key)) memo.set(key, nextVisit(r, bs, stop, nowAbs));
    return memo.get(key);
  }
  function anchorReady(r, rc, bs, stop, nowAbs) {
    const byStop = readyMemoOf(bs);
    const key = stop + "@" + nowAbs;
    if (byStop.has(key)) return byStop.get(key) === PENDING ? NaN : byStop.get(key);
    byStop.set(key, PENDING);
    let t = NaN;
    if (!bs.transition) {
      const visit = anchorVisit(r, bs, stop, nowAbs);
      if (visit && visit.stop === stop) {
        if (!visit.via) t = visit.readyAbs;
        else {
          const at = busClaim(r, rc, bs, visit.via.stop, nowAbs);
          if (at) t = visit.readyAbs + (at.expected - visit.via.readyAbs);
        }
      }
    }
    byStop.set(key, t);
    return t;
  }
  function computeClaim(r, rc, bs, stop, nowAbs) {
    if (bs.transition) return null;
    const visit = nextVisit(r, bs, stop, nowAbs);
    if (!visit) return null;
    const isAnchor = anchorsOf(r).indexOf(visit.stop) >= 0;
    let sched = null;
    if (visit.via) {
      // Beyond an anchor: the trip the bus leaves that anchor on, and the
      // time it holds there.
      const at = busClaim(r, rc, bs, visit.via.stop, nowAbs);
      if (!at) return null;
      const ready = visit.readyAbs + (at.expected - visit.via.readyAbs);
      if (isAnchor) {
        sched = midpointSnappedAnchorDeparture(r.route, r.buses, visit.stop, ready,
          anchorLastDeparture(r, rc, bs, visit.stop, ready, nowAbs));
        return Number.isFinite(sched) ? { stop: visit.stop, sched: sched, expected: Math.max(sched, ready) } : null;
      }
      return { stop: visit.stop, sched: at.sched + scheduledDepartureDelta(rc, visit.via.stop, visit.stop), expected: ready };
    }
    if (isAnchor) {
      if (visit.here && bs.dwellIsPrimary && Number.isFinite(bs.dwellRegulationTargetAbs)) sched = bs.dwellRegulationTargetAbs;
      else sched = midpointSnappedAnchorDeparture(r.route, r.buses, visit.stop, visit.readyAbs,
        anchorLastDeparture(r, rc, bs, visit.stop, visit.readyAbs, nowAbs));
    } else {
      sched = propagatedBusScheduledDeparture(bs, rc, visit.stop);
      // Its last departure was from here: this visit is a lap later.
      if (Number.isFinite(sched) && bs.lastDepartureStopNid === visit.stop) sched += roundTripTime(rc);
      // No trip yet (before its first timing stop, at the start or after an
      // edit): the trip it is about to run (aheadTrip).
      if (!Number.isFinite(sched) && !hasTrip(bs)) {
        const t = aheadTrip(r, rc, bs, nowAbs);
        // The stop it is at, or (on the road) the one behind it, a lap on.
        if (t) sched = t.sched + (t.stop !== visit.stop ? scheduledDepartureDelta(rc, t.stop, visit.stop) : bs.dwelling ? 0 : roundTripTime(rc));
      }
    }
    if (!Number.isFinite(sched)) return null;
    return { stop: visit.stop, sched: sched, expected: isAnchor ? Math.max(sched, visit.readyAbs) : visit.readyAbs };
  }

  // ---- The trip of a bus that has none yet --------------------------------
  // Owner, 2026-12-26: "show the bus's dot as soon as its position can be
  // determined. Also make departure boards use that info as well." A bus
  // gets its trip when it leaves a timing stop; before that (at the start,
  // after an edit, which clears it) it had none, and the marks, the boards
  // and its label left it out. Its position is known all the same: at the
  // first timing stop ahead it will leave on the slot regulation picks for
  // its forecast arrival (its claim there), so it is on the trip that leaves
  // that stop then, and that trip's departure from the stop it last passed
  // (or is at) is that slot less the timetable's time between the two.
  // {stop, sched}: the stop behind it on the road, the one it is at while
  // dwelling. null with no timing stop ahead or no claim there.
  function hasTrip(bs) { return Number.isFinite(bs.lastScheduledDepartureAbs) && !!bs.lastDepartureStopNid; }
  function aheadTrip(r, rc, bs, nowAbs) {
    if (bs.transition) return null;
    const order = stopsOn(r.route), anchors = anchorsOf(r);
    if (!order.length || !anchors.length) return null;
    const next = nextVisit(r, bs, null, nowAbs);
    if (!next) return null;
    const i = order.indexOf(next.stop);
    if (i < 0) return null;
    let a = null;
    for (let k = 0; k < order.length && !a; k++) if (anchors.indexOf(order[(i + k) % order.length]) >= 0) a = order[(i + k) % order.length];
    const from = next.here ? next.stop : order[(i - 1 + order.length) % order.length];
    // At a timing stop it has a claim of its own, nothing to count back.
    if (!a || (next.here && from === a)) return null;
    const at = busClaim(r, rc, bs, a, nowAbs);
    if (!at || !Number.isFinite(at.sched)) return null;
    // Just past the only timing stop: that stop's slot is a lap on.
    return { stop: from, sched: at.sched - (from === a ? roundTripTime(rc) : scheduledDepartureDelta(rc, from, a)) };
  }
  // The trip a bus on the road is on: the one it last left a stop on, else
  // the one it is about to run. null while it is at a stop.
  function busTrip(r, bs, nowAbs) {
    if (!r || !bs || bs.dwelling || bs.transition || !scheduled(r)) return null;
    if (hasTrip(bs)) return { stop: bs.lastDepartureStopNid, sched: bs.lastScheduledDepartureAbs };
    const rc = liveContextForRoute(r.route, r.buses);
    return rc && rc.frequency >= 1 ? aheadTrip(r, rc, bs, nowAbs) : null;
  }

  // ---- A bus's punctuality ----------------------------------------------
  // Minutes late (+) or early (-), or null while it has no timetable trip.
  // Between stops (owner, 2026-11-29): its forecast arrival at the next stop
  // against its trip's scheduled arrival there -- so a bus ahead of time
  // shows "Early" even on its way to an anchor, where it will then wait.
  // The timetable's arrival adds half a normal dwell for alighting
  // (scheduledArrivalTime); this compares the moment the bus stops. At a
  // stop: its expected departure against the scheduled one.
  function busDelay(r, bs, nowAbs) {
    const info = routeInfo(nowAbs).find(function(x) { return x.r === r; });
    if (!info) return null;
    const rc = info.rc;
    // On the road: the trip it last left a stop on, or the one it is about
    // to run (aheadTrip; 2026-12-26).
    const trip = !bs.dwelling && !bs.transition ? (hasTrip(bs) ? { stop: bs.lastDepartureStopNid, sched: bs.lastScheduledDepartureAbs } : aheadTrip(r, rc, bs, nowAbs)) : null;
    if (trip) {
      const v = nextVisit(r, bs, null, nowAbs);
      if (v && !v.here) {
        const arrives = trip.sched + mod(scheduledArrivalTime(rc, v.stop) - BASE_DWELL * 0.5 -
          scheduledDepartureTime(rc, trip.stop), roundTripTime(rc));
        return (v.readyAbs - BASE_DWELL) - arrives;
      }
    }
    const c = busClaim(r, rc, bs, null, nowAbs);
    if (c) return c.expected - c.sched;
    return Number.isFinite(bs.lastRegisteredDelay) ? bs.lastRegisteredDelay : null;
  }
  // Whole minutes that hold until the value is clearly past the rounding
  // border, so one hovering at .5 does not blink between two (owner,
  // 2026-11-30): it changes 0.2 min past the border, a couple of seconds of
  // play.
  const HOLD_MIN = 0.2;
  function steadyRound(shown, value) {
    if (!Number.isFinite(value)) return null;
    if (!Number.isFinite(shown)) return Math.round(value);
    return Math.abs(value - shown) < 0.5 + HOLD_MIN ? shown : Math.round(value);
  }
  // ---- Departure boards --------------------------------------------------
  // The departures shown at each stop, with their minutes, per route: the
  // player's route object, so a level load -- which numbers routes from 0
  // again on maps that reuse stop IDs -- starts clean. An edit keeps the
  // route object and swaps its inner route (maps/route-drag-edit.js): the
  // edited route starts clean too (review of #391).
  const shownAt = new WeakMap();
  function shownOf(r) {
    let h = shownAt.get(r);
    if (!h || h.route !== r.route) shownAt.set(r, h = { route: r.route, stops: {} });
    return h.stops;
  }

  // What every board needs from a running route, worked out once per
  // refresh: checking that its timetable is current and finding its live
  // context is most of a refresh's cost when repeated for every place.
  let infoMemo = { at: null, list: null };
  function routeInfo(nowAbs) {
    if (infoMemo.at === nowAbs && infoMemo.list) return infoMemo.list;
    const placeOf = {};
    Object.keys(GRAPH.places).forEach(function(p) { GRAPH.places[p].forEach(function(s) { placeOf[s] = p; }); });
    const list = [];
    routes.forEach(function(r) {
      if (!scheduled(r)) return;
      const rc = liveContextForRoute(r.route, r.buses);
      if (!rc || rc.frequency < 1) return;
      const order = stopsOn(r.route), anchors = anchorsOf(r), stops = {};
      order.forEach(function(stop, i) {
        let toward = null;
        for (let k = 1; k <= order.length && !toward; k++) {
          const s = order[(i + k) % order.length];
          if (anchors.indexOf(s) >= 0) toward = s;
        }
        const tp = toward && placeOf[toward];
        stops[stop] = { dir: tp ? (placeName(tp) || compactPlaceId(tp)) : "" };
      });
      list.push({ r: r, rc: rc, stops: stops, num: routeNumberOf(r), path: tilePathKey(r.route.tileSeq) });
    });
    infoMemo = { at: nowAbs, list: list };
    return list;
  }

  // The departures expected from a stop in the next BOARD_MIN minutes: each
  // bus's next one, and the later ones of the same bus while its loop is that
  // short. A bus a lap on is a loop later, less late by the layover it can
  // use up on the way.
  const BOARD_ROWS = 4, BOARD_MIN = 30;  // so the longest wait shown is 29min
  function stopDepartures(r, rc, stop, nowAbs) {
    const next = [], later = [], loop = roundTripTime(rc), spare = totalLayoverMinutes(rc);
    (r.busStates || []).forEach(function(bs) {
      const c = busClaim(r, rc, bs, stop, nowAbs);
      if (!c || !Number.isFinite(c.expected)) return;
      next.push({ sched: c.sched, expected: c.expected });
      let sched = c.sched, late = c.expected - c.sched;
      while (loop > 0 && sched + loop + late <= nowAbs + BOARD_MIN + loop) {
        sched += loop; late = late > 0 ? Math.max(0, late - spare) : late;
        later.push({ sched: sched, expected: sched + late });
      }
    });
    // One row a trip, a bus's own forecast before another's a lap on.
    const out = [];
    next.sort(function(a, b) { return a.expected - b.expected; }).concat(later).forEach(function(d) {
      if (!out.some(function(o) { return Math.abs(o.sched - d.sched) < SAME; })) out.push(d);
    });
    return out;
  }
  // How many rows a place's board has: the departures scheduled there in half
  // an hour, over all its routes and stops, rounded up, four at most (owner,
  // 2026-12-27).
  function boardSize(place, nowAbs) {
    let n = 0;
    routeInfo(nowAbs).forEach(function(info) {
      ((GRAPH.places && GRAPH.places[place]) || []).forEach(function(stop) { if (info.stops[stop]) n += info.rc.frequency * BOARD_MIN / 60; });
    });
    return Math.min(BOARD_ROWS, Math.max(1, Math.ceil(n - 1e-9)));
  }
  // A place's board: every departure expected in the next half hour, soonest
  // first, as many as fit (owner, 2026-12-27).
  function boardRows(place, nowAbs) {
    const stops = (GRAPH.places && GRAPH.places[place]) || [];
    const rows = [];
    routeInfo(nowAbs).forEach(function(info) {
      const r = info.r;
      stops.forEach(function(stop) {
        const at = info.stops[stop];
        if (!at) return;
        // Whole minutes left, 0 in the last one. Each holds
        // (steadyRound), per trip, so that a forecast at the border of two does
        // not make them blink.
        const shown = shownOf(r), was = shown[stop] || [];
        shown[stop] = stopDepartures(r, info.rc, stop, nowAbs).map(function(d) {
          const had = was.find(function(w) { return Math.abs(w.sched - d.sched) < SAME; });
          return { route: r, num: info.num, dir: at.dir, sched: d.sched, expected: d.expected,
            minutes: Math.max(0, steadyRound(had ? had.minutes : null, d.expected - nowAbs - 0.5)) };
        });
        shown[stop].forEach(function(row) { if (row.minutes < BOARD_MIN) rows.push(row); });
      });
    });
    // Soonest first (owner, 2026-11-30), as shown; ties by trip, then route.
    rows.sort(function(a, b) { return a.minutes - b.minutes || a.sched - b.sched || a.num - b.num || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0); });
    return rows.slice(0, boardSize(place, nowAbs));
  }
  // The running routes that stop at a place, with their buses, as text; ""
  // for none. A served place's board is dark while nothing is due.
  function placeRoutes(place, nowAbs) {
    return routeInfo(nowAbs).filter(function(info) { return (GRAPH.places[place] || []).some(function(stop) { return !!info.stops[stop]; }); })
      .map(function(info) { return [info.r.id, info.num, info.r.buses, stopsOn(info.r.route).join(" "), anchorsOf(info.r).join(" "), info.path, info.rc.frequency, info.rc.offset, info.rc.layoverFraction].join(":"); }).join("|");
  }
  // Whether a route with buses stops there, its timetable worked out or not.
  function placeHasBuses(place) {
    return routes.some(function(r) {
      return r.buses > 0 && !r.retiring && r.route && stopsOn(r.route).some(function(s) { return (GRAPH.places[place] || []).indexOf(s) >= 0; });
    });
  }
  // A board takes in new forecasts at most every 20 game seconds, each board
  // at its own moment (owner, 2026-12-27). Not waiting for that: an edit or a
  // new timetable of a route that stops there (placeRoutes).
  const BOARD_EVERY = 20 / 60;

  let layer = null;
  const boards = new Map();  // place -> {g, sig, rows, count, served, at, spot}
  function ensureLayer() {
    const wrap = document.getElementById("mapWrap"), map = document.getElementById("map");
    if (!wrap || !map) return null;
    if (!layer) {
      layer = document.createElementNS(SVG_NS, "svg");
      layer.id = "timetableOverlay";
      layer.setAttribute("aria-hidden", "true");
      const sync = function() {
        ["viewBox", "preserveAspectRatio"].forEach(function(name) {
          const v = map.getAttribute(name);
          if (v) layer.setAttribute(name, v); else layer.removeAttribute(name);
        });
      };
      sync();
      new MutationObserver(sync).observe(map, { attributes: true, attributeFilter: ["viewBox", "preserveAspectRatio"] });
    }
    if (layer.parentNode !== wrap) {
      const top = document.getElementById("mapDynamicTop");
      wrap.insertBefore(layer, top && top.parentNode === wrap ? top.nextSibling : null);
      // The camera sizes a new layer once this code has run (its observer in
      // maps/map-view-controls.js): the board is placed again then, before
      // it is painted.
      Promise.resolve().then(function() { boards.forEach(function(b) { b.spot = null; }); refresh(); });
    }
    return layer;
  }
  function textSize() {
    const map = document.getElementById("map");
    const v = map && parseFloat(map.style.getPropertyValue("--map-text-user-size"));
    return v > 0 ? v : 9;
  }
  // A place's name as drawn (maps/index.js, lifted by maps/map-labels.js), or
  // null while the names are hidden.
  function nameLabels() { return Array.from(document.querySelectorAll("#mapLabels .place-centre-label")); }
  function nameRect(label) {
    const r = label && label.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? r : null;
  }
  // The name's box on screen; while the names are hidden, the middle of the
  // place's stops.
  function anchorRect(place) {
    const r = nameRect(nameLabels().find(function(t) { return t.dataset.place === place; }));
    if (r) return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
    const m = layer.getScreenCTM();
    const rects = ((GRAPH.places && GRAPH.places[place]) || []).map(function(s) { return stopFootprintRect(s); }).filter(Boolean);
    if (!m || !rects.length) return null;
    const x = m.e + m.a * rects.reduce(function(a, q) { return a + q.cx; }, 0) / rects.length;
    const y = m.f + m.d * rects.reduce(function(a, q) { return a + q.cy; }, 0) / rects.length;
    return { x0: x, y0: y, x1: x, y1: y };
  }
  // Boards are drawn as the LED matrix displays at bus stops (owner,
  // 2026-12-26): everything sits on one grid of lamps, in one colour. The
  // proportions and spacing are a London bus shelter's (its margins and column
  // gaps cut by half: owner, "make them smaller"), the letters that
  // display's reshaped after the game's typeface, a lamp a tenth of the
  // font size (tools/led-font.py).
  const LAMPS_EM = 10, BOARD_FONT = "'LED Matrix',var(--mono)";
  const AMBER = "#ffb000";
  // Device pixels per map unit, or NaN before the map has a camera.
  function devicePx() {
    return (typeof window.mapScreenScale === "function" ? window.mapScreenScale() : NaN) * (window.devicePixelRatio || 1);
  }
  // One lamp in map units, a whole number of device pixels so that the lamps
  // are even; on a denser screen, where it does not show, a quarter's, but no
  // more than the whole number for the size they had (1.5x: they grew).
  function lampSize(size) {
    const px = devicePx(), lamp = size * 0.084, step = window.devicePixelRatio > 1 ? 4 : 1;
    return px > 0 ? Math.max(1, Math.min(Math.round(size * 0.095 * px), Math.round(lamp * px * step) / step)) / px : lamp;
  }
  // Text widths from a canvas, in the board's font: asking the SVG text for
  // its length forced a layout of the whole page on each redraw.
  let measureCtx = null;
  function textWidth(t, size) {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    measureCtx.font = size + "px 'LED Matrix',Oxanium,sans-serif";
    return measureCtx.measureText(t).width;
  }
  function svgText(parent, x, y, text, cls) {
    const t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("x", x.toFixed(2));
    t.setAttribute("y", y.toFixed(2));
    if (cls) t.setAttribute("class", cls);
    t.textContent = text;
    parent.appendChild(t);
    return t;
  }
  // The columns, the same on every board of the map (owner, 2026-12-14):
  // route (one digit while no route's number has two), direction (as wide as
  // the longest one in use, so none is cut) and the minutes. Numbers
  // are right-aligned. All in lamps, without the last letter's dark column.
  const CAP_LAMPS = 7, ROW_LAMPS = 10, GAP_LAMPS = 4;
  const SHADOW = [1.2, 2.4];  // lamps
  const FRAME = 1, PAD_SIDE = 3, PAD_TOP = 2, PAD_BOTTOM = 3;  // the pads with the frame in them
  // The display as an object (owner, 2026-12-27: "like in a real world, not
  // drawn in MS Paint"): a metal case, a screen set into it with its unlit
  // lamps just visible, lit lamps that glow, a sheen on the glass and a soft
  // shadow. Gradients and the lamps' pattern are the layer's, shared by all.
  function ensureLooks(lamp) {
    let defs = layer.querySelector("defs");
    if (!defs) {
      defs = document.createElementNS(SVG_NS, "defs");
      defs.innerHTML =
        '<linearGradient id="dbCase" x2="0" y2="1"><stop offset="0" stop-color="#6d7370"/><stop offset=".12" stop-color="#3d4240"/><stop offset="1" stop-color="#1c1f1e"/></linearGradient>' +
        '<linearGradient id="dbScreen" x2="0" y2="1"><stop offset="0" stop-color="#020202"/><stop offset=".25" stop-color="#0d0a06"/><stop offset="1" stop-color="#120e08"/></linearGradient>' +
        '<linearGradient id="dbGlass" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".17"/><stop offset=".42" stop-color="#fff" stop-opacity=".05"/><stop offset=".43" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
        '<pattern id="dbUnlit" patternUnits="userSpaceOnUse"><circle fill="#ffb000" fill-opacity=".13"/></pattern>';
      layer.insertBefore(defs, layer.firstChild);
    }
    const pattern = defs.querySelector("pattern"), dot = pattern.firstChild;
    if (pattern.getAttribute("width") === String(lamp)) return;
    pattern.setAttribute("width", lamp); pattern.setAttribute("height", lamp);
    dot.setAttribute("cx", lamp / 2); dot.setAttribute("cy", lamp / 2); dot.setAttribute("r", lamp * 0.36);
  }
  function svgRect(parent, x, y, w, h, r, cls) {
    const el = document.createElementNS(SVG_NS, "rect");
    [["x", x], ["y", y], ["width", w], ["height", h], ["rx", r]].forEach(function(a) { el.setAttribute(a[0], a[1].toFixed(2)); });
    el.setAttribute("class", cls);
    parent.appendChild(el);
    return el;
  }
  function columnLamps(nowAbs) {
    const lamps = function(text) { return Math.round(textWidth(text, LAMPS_EM)) - 1; };
    return [
      lamps(routes.some(function(r) { return routeNumberOf(r) > 9; }) ? "00" : "0"),
      Math.max.apply(null, [0].concat(routeInfo(nowAbs).reduce(function(all, info) {
        Object.keys(info.stops).forEach(function(stop) { const d = info.stops[stop].dir; if (all.indexOf(d) < 0) all.push(d); });
        return all;
      }, []).map(lamps))),
      lamps("00min")
    ];
  }
  function drawBoard(place, rows, count, size, cols) {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "departure-board");
    g.dataset.place = place;
    const lamp = lampSize(size), text = lamp * LAMPS_EM;
    g.style.fontSize = text + "px";
    // Lamps under two and a half device pixels touch: a gap there only dims them.
    if (lamp * devicePx() < 2.4) g.setAttribute("class", "departure-board db-solid");
    ensureLooks(lamp);
    const bubbles = document.getElementById("passengerPatience");  // always above the boards
    layer.insertBefore(g, bubbles && bubbles.parentNode === layer ? bubbles : null);
    const dirX = PAD_SIDE + cols[0] + GAP_LAMPS, right = dirX + cols[1] + GAP_LAMPS + cols[2];
    const width = lamp * (right + PAD_SIDE), height = lamp * ((count - 1) * ROW_LAMPS + CAP_LAMPS + PAD_TOP + PAD_BOTTOM);
    // The shadow falls as the buildings' do; three soft steps, no filter.
    [2.4, 1.4, 0.5].forEach(function(grow) {
      svgRect(g, lamp * (SHADOW[0] - grow), lamp * (SHADOW[1] - grow), width + 2 * lamp * grow, height + 2 * lamp * grow, lamp * (1 + grow), "db-shadow");
    });
    svgRect(g, 0, 0, width, height, lamp, "db-case");
    const f = lamp * FRAME, screen = [f, f, width - 2 * f, height - 2 * f, 0];
    svgRect.apply(null, [g].concat(screen, "db-screen"));
    if (lamp * devicePx() >= 1.7) svgRect.apply(null, [g].concat(screen, "db-unlit"));
    const lit = document.createElementNS(SVG_NS, "g");
    lit.setAttribute("class", "db-lit");
    lit.id = "dbLit" + place;
    const halo = document.createElementNS(SVG_NS, "use");
    halo.setAttribute("href", "#" + lit.id);
    halo.setAttribute("class", "db-halo");
    halo.style.filter = "blur(" + (lamp * 1.2).toFixed(2) + "px)";
    g.appendChild(halo);
    g.appendChild(lit);
    if (!rows) svgText(lit, lamp * PAD_SIDE, lamp * (PAD_TOP + CAP_LAMPS), "No buses", "db-dir");
    else rows.forEach(function(row, i) {
      const y = lamp * (PAD_TOP + CAP_LAMPS + i * ROW_LAMPS), left = row.minutes === 0 ? "due" : row.minutes + "min";
      svgText(lit, lamp * (PAD_SIDE + cols[0] + 1) - textWidth(String(row.num), text), y, String(row.num), "db-num");
      svgText(lit, lamp * dirX, y, row.dir, "db-dir");
      svgText(lit, lamp * (right + 1) - textWidth(left, text), y, left, "db-min");
    });
    svgRect.apply(null, [g].concat(screen, "db-glass"));
    g.dataset.width = width; g.dataset.height = height;
    return g;
  }
  // The board's place on the map: beside its name, on the side the label
  // layout finds clearest (mapBoardSpot in maps/schematic-label-layout.js).
  // Chosen as it opens and kept, so that a board being read does not jump;
  // chosen again when the zoom has come to rest or its size changes, when its
  // name has moved off or under it, and while it is pointed at when a panel
  // covers it (the score box grows with its notices) or it is off screen.
  // A kept board whose name is out of sight goes out of sight with it (owner,
  // 2026-12-29): brought in, it lay at the map's edge beside nothing. One
  // pointed at, by its stop, is brought in all the same (`lent`, until the
  // pointer leaves). Placed out of sight (`away`), it is chosen again if its
  // name comes back and it is not all in view.
  // `had` is the place it has: {x, y (map units), scale, w, h, unsure}.
  function boardPlace(place, g, had, peeked) {
    const m = layer.getScreenCTM(), name = anchorRect(place);
    if (!m || !m.a || !m.d || !name) return had || null;
    const w = Number(g.dataset.width) * m.a, h = Number(g.dataset.height) * m.d;
    const hidden = outOfSight(name), away = hidden && !peeked;
    if (had && !(had.lent && !peeked)) {
      placeBoard(g, had);  // drawn again it is new, and measured below
      const x = m.e + m.a * had.x, y = m.f + m.d * had.y, near = name.y1 - name.y0;
      const dx = Math.max(name.x0 - x - w, x - name.x1), dy = Math.max(name.y0 - y - h, y - name.y1);
      const loose = had.shifted ? Math.abs(name.x0 - had.nameX * m.a - m.e) > near || Math.abs(name.y0 - had.nameY * m.d - m.f) > near : Math.max(dx, dy) < -1 || Math.max(dx, dy) > near;
      const resized = Math.abs(had.scale / m.a - 1) > 0.001 || Math.abs(had.w - w) > 1 || Math.abs(had.h - h) > 1;
      const back = had.away && !hidden && !clearOfPanels(g);
      if (had.away && !hidden && !back) had.away = false;
      if (!loose && !resized && !back && !(peeked && !clearOfPanels(g))) { had.unsure = null; return had; }
      // Twice alike before it moves: in the middle of a zoom, or of the labels'
      // own layout, it waits. A new number of rows does not.
      const now = [m.a, name.x0, name.y0].map(function(v) { return v.toFixed(2); }).join();
      if ((loose || back || Math.abs(had.scale / m.a - 1) > 0.001) && had.unsure !== now) { had.unsure = now; return had; }
    }
    const others = [];
    boards.forEach(function(b, q) { const r = q !== place && b.g.querySelector(".db-case").getBoundingClientRect(); if (r) others.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }); });
    const spot = typeof window.mapBoardSpot === "function" ? window.mapBoardSpot(name, w, h, others, away) : { x: (name.x0 + name.x1 - w) / 2, y: name.y1 + 2, inView: false };
    // On whole device pixels, counted from the layer's corner.
    const px = devicePx(), box = (layer.getAttribute("viewBox") || "0 0").split(/[\s,]+/).map(Number);
    const onPixel = function(v, from) { return px > 0 && Number.isFinite(from) ? from + Math.round((v - from) * px) / px : v; };
    const at = { x: onPixel((spot.x - m.e) / m.a, box[0]), y: onPixel((spot.y - m.f) / m.d, box[1]), scale: m.a, w: w, h: h,
      nameX: (name.x0 - m.e) / m.a, nameY: (name.y0 - m.f) / m.d, lent: hidden && peeked, away: away };
    // No side is on screen: as near as it can be.
    if (!spot.inView && !away) {
      const move = keepInView(g, at);
      if (move && (peeked || !had)) { at.x = onPixel(at.x + move[0], box[0]); at.y = onPixel(at.y + move[1], box[1]); at.shifted = true; }
    }
    return at;
  }
  function placeBoard(g, at) {
    const t = "translate(" + at.x.toFixed(3) + "," + at.y.toFixed(3) + ")";
    if (g.getAttribute("transform") !== t) g.setAttribute("transform", t);
  }

  // The schematic view, and the zoom blend from where the map takes its look.
  function inSchematic() { return typeof window.schematicDragLook === "function" && !!window.schematicDragLook(); }

  // ---- Refresh ----------------------------------------------------------
  let timer = null;
  // The place whose name, or stop, the pointer is on (bindPeek), and those
  // whose names were tapped.
  let peekPlace = null, peekByName = false, pinnedOn = null;
  const pinned = new Set();
  function refresh() {
    if (typeof GRAPH === "undefined" || !GRAPH || !GRAPH.places) return;
    if (pinnedOn !== GRAPH) { pinned.clear(); pinnedOn = GRAPH; }  // another map
    // Only its name closes a kept board: while the names are hidden it is too.
    const wrap = document.getElementById("mapWrap"), kept = wrap && wrap.classList.contains("map-labels-off") ? new Set() : pinned;
    // None in the schematic view; the kept ones are back with the realistic one.
    if (inSchematic() || (!peekPlace && !kept.size)) { clear(); return; }
    claimMemo = new Map(); readyMemo = new Map(); memoAt = null;
    // The clock stands still while paused, so it cannot tell a route edit
    // apart: work routes out afresh on each refresh (review of #391).
    infoMemo = { at: null, list: null };
    let nowAbs;
    try { nowAbs = simClockAbsoluteMinutes(); } catch (e) { return; }
    if (!ensureLayer()) return;
    const size = textSize(), cols = columnLamps(nowAbs);
    const seen = new Set();
    // Boards that come due in one refresh would stay together from then on:
    // a third of them at most, the longest waiting first, the rest next time.
    const late = Array.from(boards).filter(function(b) { return nowAbs >= b[1].at + BOARD_EVERY; }).sort(function(a, b) { return a[1].at - b[1].at; });
    const turns = new Set(late.slice(0, Math.ceil(boards.size / 3)).map(function(b) { return b[0]; }));
    Object.keys(GRAPH.places).forEach(function(place, i, all) {
      const pin = kept.has(place), peeked = place === peekPlace;
      if (!pin && !peeked) return;
      const served = placeRoutes(place, nowAbs), had = boards.get(place);
      // Only a name asked for says that no bus stops there: a stop pointed at
      // may be about to start the first route.
      const none = !served && !placeHasBuses(place);
      if (!served && !pin && !peekByName) return;
      seen.add(place);
      const turn = !had || had.served !== served || nowAbs < had.at || turns.has(place);
      // Between two timetables the board keeps its height, dark.
      const rows = none ? null : !served ? [] : turn ? boardRows(place, nowAbs) : had.rows;
      const count = none ? 1 : !served ? (had ? had.count : 1) : turn ? boardSize(place, nowAbs) : had.count;
      // A new board's first wait is shortened by its place in the list, so
      // that the boards do not change together.
      const at = !had ? nowAbs - BOARD_EVERY * i / all.length : turn ? nowAbs : had.at;
      const sig = lampSize(size).toFixed(3) + "|" + cols + "|" + count + "|" + JSON.stringify(rows && rows.map(function(r) {
        return [r.num, r.dir, r.minutes];
      }));
      let g = had && had.g;
      if (!had || had.sig !== sig || g.parentNode !== layer) {
        if (g) g.remove();
        g = drawBoard(place, rows, count, size, cols);
      }
      const spot = boardPlace(place, g, had && had.spot, peeked);
      if (spot) placeBoard(g, spot);
      boards.set(place, { g: g, sig: sig, rows: rows, count: count, served: served, at: at, spot: spot });
      // The one pointed at is over the others.
      if (peeked && g.nextSibling && g.nextSibling.classList.contains("departure-board")) {
        const bubbles = document.getElementById("passengerPatience");
        layer.insertBefore(g, bubbles && bubbles.parentNode === layer ? bubbles : null);
      }
    });
    boards.forEach(function(b, place) { if (!seen.has(place)) { b.g.remove(); boards.delete(place); } });
  }
  // How far to move a board, as little as it takes, into the map where no
  // panel covers it, in map units, or null: under a finger at a stop near the
  // score box it was hidden (phone, 2026-12-25).
  const PANELS = ["layoutTopHud", "layoutBottomDock", "layoutBottomFloat", "layoutRightRail", "layoutRailActions"];
  // A name wholly off the map or under a panel.
  function outOfSight(name) {
    const wrap = document.getElementById("mapWrap"), w = wrap && wrap.getBoundingClientRect();
    if (!w) return false;
    if (name.x1 <= w.left || name.x0 >= w.right || name.y1 <= w.top || name.y0 >= w.bottom) return true;
    return PANELS.some(function(id) {
      const el = document.getElementById(id), p = el && el.getBoundingClientRect();
      return !!p && p.width > 0 && p.height > 0 && name.x0 >= p.left && name.x1 <= p.right && name.y0 >= p.top && name.y1 <= p.bottom;
    });
  }
  function clearOfPanels(g) { return !keepInView(g); }
  function keepInView(g, at) {
    if (at) placeBoard(g, at);
    const wrap = document.getElementById("mapWrap"), m = layer.getScreenCTM();
    if (!wrap || !m || !m.a || !m.d) return null;
    const PAD = at ? 8 : 0, w = wrap.getBoundingClientRect(), b = g.getBoundingClientRect();
    if (!b.width) return null;
    let x = b.left, y = b.top;
    const inside = function(nx, ny) {
      return nx >= w.left + PAD - 0.5 && ny >= w.top + PAD - 0.5 && nx + b.width <= w.right - PAD + 0.5 && ny + b.height <= w.bottom - PAD + 0.5;
    };
    x = Math.min(Math.max(x, w.left + PAD), w.right - PAD - b.width);
    y = Math.min(Math.max(y, w.top + PAD), w.bottom - PAD - b.height);
    PANELS.forEach(function(id) {
      const el = document.getElementById(id);
      const p = el && el.getBoundingClientRect();
      if (!p || !p.width || !p.height) return;
      if (x >= p.right || x + b.width <= p.left || y >= p.bottom || y + b.height <= p.top) return;
      const moves = [[0, p.bottom + PAD - y], [0, p.top - PAD - b.height - y], [p.right + PAD - x, 0], [p.left - PAD - b.width - x, 0]]
        .filter(function(d) { return inside(x + d[0], y + d[1]); })
        .sort(function(a, c) { return Math.hypot(a[0], a[1]) - Math.hypot(c[0], c[1]); });
      if (moves.length) { x += moves[0][0]; y += moves[0][1]; }
    });
    const dx = (x - b.left) / m.a, dy = (y - b.top) / m.d;
    return Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01 ? [dx, dy] : null;
  }
  function clear() {
    boards.forEach(function(b) { b.g.remove(); });
    boards.clear();
  }

  function addStyle() {
    if (document.getElementById("timetableOverlayStyle")) return;
    const st = document.createElement("style");
    st.id = "timetableOverlayStyle";
    // Above the traffic lights and layover clocks (#mapDynamicTop, 4 too, and
    // just before this layer), which showed through the boards (owner,
    // 2026-12-27); route editing (4, after both) stays on top. The passengers' bubbles
    // move up here while a board is shown (maps/passenger-patience.js).
    st.textContent =
      "svg#timetableOverlay{position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:4;overflow:visible}" +
      // On the board, not its texts: the glow is a copy (use) that only inherits.
      "svg#timetableOverlay .departure-board{font-family:" + BOARD_FONT + ";font-weight:400;fill:" + AMBER + "}" +
      "svg#timetableOverlay .db-halo{opacity:.8}" +
      "svg#timetableOverlay .db-shadow{fill:#000;fill-opacity:.2}" +
      "svg#timetableOverlay .db-case{fill:url(#dbCase)}svg#timetableOverlay .db-screen{fill:url(#dbScreen)}" +
      "svg#timetableOverlay .db-unlit{fill:url(#dbUnlit)}svg#timetableOverlay .db-glass{fill:url(#dbGlass)}" +
      "svg#timetableOverlay .departure-board.db-solid{font-weight:700}" +
      "#mapWrap.over-place-name>svg,#mapWrap.over-place-name>svg *{cursor:pointer!important}";
    document.head.appendChild(st);
  }

  // The boards' forecasts at one stop, for the passengers' happiness
  // (maps/passenger-happiness.js), whether or not a board is shown:
  // [{routeId, sched, expected}], one per bus of each running route. Kept
  // for a simulated minute: happiness needs them roughly, and cheaply
  // (owner, 2026-12-20).
  let memoAt = null;
  const KEEP_MIN = 1;
  let kept = new Map(), keptFor = "", keptChanges = null, keptResult = null, keptProvisional = null;  // stop -> {at, list}; what they are for
  function expectedDepartures(stop, nowAbs) {
    // An edit or a new timetable makes them stale at once: every edit counts
    // in TIMETABLE_CHANGES (resetVisualSimulationForNetworkChange), and a new
    // timetable, provisional or final, is a new result object, even when the
    // routes keep their ids and bus counts (review of #506).
    const net = routes.map(function(r) { return (r.route && r.route.id) + ":" + r.buses + ":" + (scheduled(r) ? 1 : 0); }).join(",");
    const changes = typeof TIMETABLE_CHANGES !== "undefined" && TIMETABLE_CHANGES ? TIMETABLE_CHANGES.count : null;
    const result = typeof lastFeasibleResult !== "undefined" ? lastFeasibleResult : null;
    const provisional = typeof PROVISIONAL_TIMETABLE !== "undefined" ? PROVISIONAL_TIMETABLE : null;
    if (net !== keptFor || changes !== keptChanges || result !== keptResult || provisional !== keptProvisional) {
      kept = new Map(); keptFor = net; keptChanges = changes; keptResult = result; keptProvisional = provisional;
      claimMemo = new Map(); readyMemo = new Map(); memoAt = nowAbs;  // claims of the old timetable, at this very moment
    }
    const had = kept.get(stop);
    if (had && nowAbs >= had.at && nowAbs - had.at < KEEP_MIN) return had.list;
    if (memoAt !== nowAbs) { claimMemo = new Map(); readyMemo = new Map(); memoAt = nowAbs; }
    const out = [];
    routes.forEach(function(r) {
      if (!scheduled(r) || stopsOn(r.route).indexOf(stop) < 0) return;
      const rc = liveContextForRoute(r.route, r.buses);
      if (!rc || rc.frequency < 1) return;
      (r.busStates || []).forEach(function(bs) {
        const c = busClaim(r, rc, bs, stop, nowAbs);
        if (c) out.push({ routeId: r.route.id, sched: c.sched, expected: c.expected });
      });
    });
    kept.set(stop, { at: nowAbs, list: out });
    return out;
  }

  // ---- Showing one place's board (bucket list item 17; owner, 2026-12-27)
  // A mouse on a place's name shows its board; a click or a tap on the name
  // keeps it, and the next one, or one on the board, closes it. A mouse resting on a stop shows its
  // place's board too, and a finger held on a stop until lifted, when that
  // press does not also start a route. A plain tap on a stop keeps its
  // meaning (starting or extending a route). Nothing while a route is being
  // drawn: the stops and roads are being picked then.
  const HOLD_MS = 450, HOLD_SLOP_PX = 10;
  // A press on a name that moves this far is a pan (PAN_THRESHOLD_PX in
  // maps/map-view-controls.js) or, a pixel on, a route's drag.
  const NAME_SLOP_PX = 4;
  function drawingRoute() {
    try { return typeof drawing !== "undefined" && !!drawing; } catch (e) { return false; }
  }
  // The place of the stop under a screen point. Every element there is
  // looked at, not just the top one: the route lines' drag strokes lie over
  // the stops (maps/route-drag-edit.js).
  function placeAt(x, y) {
    if (inSchematic() || typeof document.elementsFromPoint !== "function" || typeof STOP_TO_PLACE === "undefined") return null;
    const els = document.elementsFromPoint(x, y);
    for (let i = 0; i < els.length; i++) {
      const m = els[i].closest && els[i].closest("#map .stop-marker");
      if (m) return STOP_TO_PLACE[m.getAttribute("data-stop")] || null;
    }
    return null;
  }
  // The place whose name is under a screen point, or null: with a finger, or
  // a few pixels off, only where nothing else is meant. A stop drawn there
  // wins over the name, and just beside the name so does a bus. None in the
  // schematic view, which has no boards: a tap there is the map's.
  const NAME_REACH_PX = 3, NAME_REACH_TOUCH_PX = 9;
  function nameAt(x, y, pointerType) {
    if (drawingRoute() || inSchematic()) return null;
    const reach = pointerType === "mouse" ? NAME_REACH_PX : NAME_REACH_TOUCH_PX;
    let best = null;
    nameLabels().forEach(function(t) {
      const r = nameRect(t);
      if (!r) return;
      const off = Math.hypot(Math.max(0, r.left - x, x - r.right), Math.max(0, r.top - y, y - r.bottom));
      if (off <= reach && (!best || off < best.off)) best = { place: t.dataset.place, off: off };
    });
    if (!best) return null;
    if (placeAt(x, y)) return null;
    if (best.off > 0 && window.GoodServiceBusFollow && window.GoodServiceBusFollow.busAt(x, y)) return null;
    return best.place;
  }
  // The place of the kept board under a screen point, the topmost, or null.
  // Nothing under a board can be seen, so a press on it is the board's, also
  // while a route is drawn.
  function boardAt(x, y) {
    let found = null;
    if (pinned.size && layer && !inSchematic()) layer.querySelectorAll(".departure-board").forEach(function(g) {
      if (!pinned.has(g.dataset.place)) return;
      const r = g.querySelector(".db-case").getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) found = g.dataset.place;
    });
    return found;
  }
  function togglePin(place, mouse) {
    // Closed under the mouse it stays closed until the mouse has left.
    if (pinned.has(place)) { pinned.delete(place); closed = mouse ? place : null; peekPlace = null; }
    else { pinned.add(place); closed = null; }
    refresh();
  }
  let closed = null;
  function peek(place, byName) {
    if (place !== closed) closed = null;
    if (closed) place = null;
    if (place === peekPlace && !!byName === peekByName) return;
    peekPlace = place; peekByName = !!byName;
    refresh();
  }
  function bindPeek() {
    const wrap = document.getElementById("mapWrap");
    if (!wrap || wrap.__timetablePeekBound) return;
    wrap.__timetablePeekBound = true;
    let hover = null, hold = null, swallow = null, press = null;
    // Not on a panel, which lies over names and stops.
    function onMap(event) { return !!(event.target && event.target.closest && event.target.closest("#mapWrap > svg")); }
    wrap.addEventListener("pointermove", function(event) {
      if (event.pointerType === "mouse") {
        const queued = !!hover;
        hover = event;
        if (queued) return;
        requestAnimationFrame(function() {
          const e = hover;
          hover = null;
          if (!e) return;  // the pointer left the map meanwhile
          if (press) return;  // a click on a name: its board stays until the release
          const board = !e.buttons && onMap(e) && boardAt(e.clientX, e.clientY);
          const idle = !e.buttons && !drawingRoute() && onMap(e) && !board, name = idle ? nameAt(e.clientX, e.clientY, "mouse") : null;
          wrap.classList.toggle("over-place-name", !!(name || board));
          peek(name || (idle ? placeAt(e.clientX, e.clientY) : null), !!name);
        });
        return;
      }
      if (hold && hold.id === event.pointerId &&
          Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > HOLD_SLOP_PX) endHold(false);
    }, { capture: true, passive: true });
    wrap.addEventListener("pointerleave", function(event) { if (event.pointerType === "mouse") { hover = null; wrap.classList.remove("over-place-name"); peek(null); } });
    function endHold(lifted) {
      if (!hold) return;
      clearTimeout(hold.timer);
      if (hold.shown) {
        peek(null);
        // The click that follows this lift, at the held stop, belongs to the
        // peek. Only that one: a hold may bring no click, and the next tap,
        // anywhere, is the player's (review of #548).
        if (lifted) swallow = { x: hold.x, y: hold.y, place: hold.place, until: Date.now() + 700 };
      }
      hold = null;
    }
    // A press on a name that is lifted where it was toggles the board, and one
    // on a kept board closes it. The
    // release does it, before the route lines' own (maps/route-drag-edit.js),
    // and the click that follows is swallowed. Moved, it is a pan or a drag
    // as anywhere else.
    window.addEventListener("pointermove", function(event) {
      if (press && press.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= NAME_SLOP_PX) press = null;
    }, true);
    window.addEventListener("pointercancel", function() { press = null; }, true);
    window.addEventListener("pointerup", function(event) {
      const p = press;
      press = null;
      if (!p || p.id !== event.pointerId || (p.board ? !pinned.has(p.place) : drawingRoute())) return;
      swallow = { x: p.x, y: p.y, name: true, until: Date.now() + 700 };
      togglePin(p.place, event.pointerType === "mouse");
    }, true);
    // Asked by the route lines as a press on one ends: was it a name's?
    window.placeNameTook = function() { return !!(swallow && swallow.name && Date.now() <= swallow.until); };
    window.placeNameAt = function(x, y, pointerType) { return boardAt(x, y) || nameAt(x, y, pointerType); };
    wrap.addEventListener("pointerdown", function(event) {
      const second = !event.isPrimary || event.button !== 0;
      const board = second || !onMap(event) ? null : boardAt(event.clientX, event.clientY);
      const name = board || (second || !onMap(event) ? null : nameAt(event.clientX, event.clientY, event.pointerType));
      press = name ? { id: event.pointerId, x: event.clientX, y: event.clientY, place: name, board: !!board } : null;
      if (press) {
        hover = null;
        // Moved, it pans the map: a route line under the board would have
        // taken it for a drag of the route (review of #643).
        if (board) { event.stopPropagation(); if (typeof window.mapPanFromBoard === "function") window.mapPanFromBoard(event); }
        return;
      }
      // A press drops a hover still waiting for its frame: a board drawn
      // between the press and its release cost the click (the stop tap that
      // starts a route) in check-route-draw-feedback.
      if (event.pointerType === "mouse") { hover = null; peek(null); return; }
      if (hold) { endHold(false); return; }  // a second finger: a pinch
      if (!event.isPrimary || drawingRoute()) return;
      const place = placeAt(event.clientX, event.clientY);
      if (!place) return;
      hold = { id: event.pointerId, x: event.clientX, y: event.clientY, place: place, shown: false };
      hold.timer = setTimeout(function() {
        if (!hold || drawingRoute()) return;
        hold.shown = true;
        // The press no longer starts a route: its "From ..." cue goes.
        if (typeof window.routeDrawPressCancel === "function") window.routeDrawPressCancel();
        peek(place);
      }, HOLD_MS);
    }, true);
    window.addEventListener("pointerup", function(event) { if (hold && hold.id === event.pointerId) endHold(true); }, true);
    window.addEventListener("pointercancel", function(event) { if (hold && hold.id === event.pointerId) endHold(false); }, true);
    // A new press is a new gesture: the held lift's click did not come.
    // A second finger is a pinch, not a tap on a name; asked here, as the
    // pinch stops the event at the map (maps/map-view-controls.js).
    window.addEventListener("pointerdown", function() { swallow = null; press = null; }, true);
    window.addEventListener("click", function(event) {
      const s = swallow;
      swallow = null;
      if (!s || Date.now() > s.until || Math.hypot(event.clientX - s.x, event.clientY - s.y) > HOLD_SLOP_PX ||
          (!s.name && placeAt(event.clientX, event.clientY) !== s.place)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }

  // A followed bus's punctuality and the next stops it leaves, with when
  // (maps/bus-follow.js; bucket list item 17): {delay, stops: [{stop, at,
  // sched, expected}]}, or null while its route runs no timetable.
  const followShown = new WeakMap();
  function busNext(r, bs, count) {
    if (!r || !bs || !scheduled(r) || typeof GRAPH === "undefined" || !GRAPH.places) return null;
    let nowAbs;
    try { nowAbs = simClockAbsoluteMinutes(); } catch (e) { return null; }
    claimMemo = new Map(); readyMemo = new Map(); infoMemo = { at: null, list: null }; memoAt = nowAbs;
    const rc = liveContextForRoute(r.route, r.buses);
    if (!rc || rc.frequency < 1) return null;
    // A stop is one-way, one edge in and one out, so a route passes it once
    // a loop (the scoring engine's header in the game file; routes.py): one
    // entry per stop is every visit. In the order it drives to them. Before its first timing stop a bus
    // has no trip yet at the stops on the way: those come without a time
    // (expected null), as the boards leave them out.
    const list = [];
    if (!bs.transition) stopsOn(r.route).forEach(function(stop) {
      if (list.some(function(x) { return x.stop === stop; })) return;
      const v = nextVisit(r, bs, stop, nowAbs);
      if (!v || !Number.isFinite(v.readyAbs)) return;
      const c = busClaim(r, rc, bs, stop, nowAbs);
      const ok = c && Number.isFinite(c.expected);
      list.push({ stop: stop, at: v.readyAbs, sched: ok ? c.sched : null, expected: ok ? c.expected : null });
    });
    list.sort(function(a, b) { return a.at - b.at; });
    const d = busDelay(r, bs, nowAbs);
    const shown = d === null ? null : steadyRound(followShown.has(bs) ? followShown.get(bs) : null, d);
    followShown.set(bs, shown);
    return { delay: shown, stops: list.slice(0, count || 3) };
  }

  // Only the stop a bus serves next, as busNext's first ({stop, sched,
  // expected}, sched and expected null before its first timing stop), or
  // null: the detailed timetable's marks need no more (maps/index.js), and
  // busNext forecasts every stop of the route to find it (owner,
  // 2026-12-26: "Are the dot and circle cheap?").
  let nextStopKey = null;
  function busNextStop(r, bs) {
    if (!r || !bs || bs.transition || !scheduled(r)) return null;
    let nowAbs;
    try { nowAbs = simClockAbsoluteMinutes(); } catch (e) { return null; }
    // Fresh claims once a moment and timetable, shared
    // by every bus asked about in it (a claim reads the buses around it).
    const key = [nowAbs, typeof lastFeasibleResult !== "undefined" ? lastFeasibleResult : null,
      typeof PROVISIONAL_TIMETABLE !== "undefined" ? PROVISIONAL_TIMETABLE : null,
      typeof TIMETABLE_CHANGES !== "undefined" && TIMETABLE_CHANGES ? TIMETABLE_CHANGES.count : null];
    if (!nextStopKey || key.some(function(v, i) { return v !== nextStopKey[i]; })) {
      claimMemo = new Map(); readyMemo = new Map(); infoMemo = { at: null, list: null }; memoAt = nowAbs; nextStopKey = key;
    }
    const rc = liveContextForRoute(r.route, r.buses);
    if (!rc || rc.frequency < 1) return null;
    const v = nextVisit(r, bs, null, nowAbs);
    if (!v || !Number.isFinite(v.readyAbs)) return null;
    const c = busClaim(r, rc, bs, v.stop, nowAbs), ok = c && Number.isFinite(c.expected);
    return { stop: v.stop, sched: ok ? c.sched : null, expected: ok ? c.expected : null };
  }

  window.GoodServiceTimetableOverlay = { shown: function() { return boards.size > 0; }, pinned: function() { return Array.from(pinned.keys()); }, togglePin: togglePin, boardAt: boardAt, boardSize: boardSize, busNext: busNext, busNextStop: busNextStop,
    busTrip: function(r, bs) { let nowAbs; try { nowAbs = simClockAbsoluteMinutes(); } catch (e) { return null; } return busTrip(r, bs, nowAbs); }, peek: peek, peekPlace: function() { return peekPlace; }, expectedDepartures: expectedDepartures, refresh: refresh, boardRows: boardRows, busDelay: busDelay, nextVisit: nextVisit, steadyRound: steadyRound, busClaim: function(r, bs, stop, nowAbs) { return busClaim(r, liveContextForRoute(r.route, r.buses), bs, stop, nowAbs); } };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    addStyle(); bindPeek();
    // Boards measured before their typeface was there are drawn again.
    if (document.fonts && document.fonts.load) Promise.all([document.fonts.load("10px 'LED Matrix'"), document.fonts.load("700 10px 'LED Matrix'")]).then(function() { clear(); refresh(); }, function() {});
    if (!timer) timer = setInterval(refresh, REFRESH_MS);
    refresh();
  });
})();
