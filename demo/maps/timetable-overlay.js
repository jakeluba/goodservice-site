/* Timetable overlay (owner, 2026-11-29). Nothing here is read by scoring,
   passengers' plans or bus physics, and it keeps its own memory (WeakMaps
   and tables) instead of new fields on the bus states. Its forecasts also
   tell the passengers' happiness when a bus will come
   (expectedDepartures, maps/passenger-happiness.js).

   Settings > Display > Timetable overlay switches on:

   - A departure board at each place: one row per running route and stop of
     the place, "1 Madison 47 49" -- route number, direction (the place of
     the next anchor on the route), the next scheduled departure and, when it
     differs, the expected one, the scheduled time struck out, red when the
     bus is late and amber when it is early (as its label). Times are
     minutes past the hour, as on the clock. A scheduled departure that no bus
     will serve (the anchors' midpoint-and-snap regulation skipped it) shows
     "Cancelled" until the next departure actually served from that stop.
   - A label at each bus: "0" on time, "+2" late or "\u22121" early, in whole
     minutes against the bus's own timetable trip (each shown minute holds
     until the value is 0.2 min past the rounding border): between stops its arrival
     at the next one, at a stop its departure.

   Which trip a bus is on is the simulation's own identity
   (lastScheduledDepartureAbs, carried stop to stop; latched at an anchor).
   A bus on an ordinary stop keeps its delay to the next one; at an anchor it
   holds for its slot, so it leaves no earlier than scheduled. */
(function() {
  "use strict";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const SETTING = "timetableOverlay", REFRESH_MS = 400, SAME = 0.05;

  function enabled() {
    try { return !!(window.GoodServiceProgress && window.GoodServiceProgress.setting(SETTING)); } catch (e) { return false; }
  }
  function minute(abs) { return String(((Math.round(abs) % 60) + 60) % 60).padStart(2, "0"); }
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
  // anchor's claim, and the bus labels reuse the boards'.
  let claimMemo = new Map();
  function busClaim(r, rc, bs, stop, nowAbs) {
    let byStop = claimMemo.get(bs);
    if (!byStop) claimMemo.set(bs, byStop = new Map());
    const key = (stop || "") + "@" + nowAbs;
    // A claim that leads back to itself (buses on either side of two
    // timing stops) is left out of the loop, not computed twice.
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
  function anchorReady(r, rc, bs, stop, nowAbs) {
    let byStop = readyMemo.get(bs);
    if (!byStop) readyMemo.set(bs, byStop = new Map());
    const key = stop + "@" + nowAbs;
    if (byStop.has(key)) return byStop.get(key) === PENDING ? NaN : byStop.get(key);
    byStop.set(key, PENDING);
    let t = NaN;
    if (!bs.transition) {
      const visit = nextVisit(r, bs, stop, nowAbs);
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
        sched = anchorDepartureTarget(r.route, r.buses, visit.stop, ready,
          anchorLastDeparture(r, rc, bs, visit.stop, ready, nowAbs), bs, r.busStates, nowAbs);
        return Number.isFinite(sched) ? { stop: visit.stop, sched: sched, expected: Math.max(sched, ready) } : null;
      }
      return { stop: visit.stop, sched: at.sched + scheduledDepartureDelta(rc, visit.via.stop, visit.stop), expected: ready };
    }
    if (isAnchor) {
      if (visit.here && bs.dwellIsPrimary && Number.isFinite(bs.dwellRegulationTargetAbs)) sched = bs.dwellRegulationTargetAbs;
      else sched = anchorDepartureTarget(r.route, r.buses, visit.stop, visit.readyAbs,
        anchorLastDeparture(r, rc, bs, visit.stop, visit.readyAbs, nowAbs), bs, r.busStates, nowAbs);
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
  // Signed minutes, as operators write them (owner, 2026-11-30: "Delayed 2"
  // was too long): +2 late, \u22121 early, 0 on time.
  function delayText(m) {
    if (m === null) return null;
    return m === 0 ? ["0", "ok"] : m > 0 ? ["+" + m, "late"] : ["\u2212" + (-m), "early"];
  }

  // ---- Departure boards --------------------------------------------------
  // Per route (the player's route object, so a level load -- which numbers
  // routes from 0 again on maps that reuse stop IDs -- starts clean; review
  // of #391): the last departure seen from each stop {sched, actual}, and
  // the cancelled slot shown there {sched, sig}.
  const history = new WeakMap();
  // An edit keeps the route object and swaps its inner route
  // (maps/route-drag-edit.js): the edited route starts clean too (review of
  // #391). Departures arrive with the timetable's copy of the route, which
  // may be a different object, so the history is not keyed by it.
  function historyOf(r) {
    let h = history.get(r);
    if (!h || h.route !== r.route) history.set(r, h = { route: r.route, departed: {}, cancelled: {}, shown: {} });
    return h;
  }
  function noteDeparture(rc, stop, actualAbs, sched) {
    if (!rc || !rc.route || !Number.isFinite(sched)) return;
    const r = routes.find(function(x) { return x.route && x.route.id === rc.route.id; });
    if (!r) return;
    const departed = historyOf(r).departed, was = departed[stop];
    if (!was || sched >= was.sched - 1e-9) departed[stop] = { sched: sched, actual: actualAbs };
  }

  function slotAfter(slots, afterAbs) {
    let best = null;
    slots.forEach(function(t) {
      const phase = mod(t, 60);
      const abs = afterAbs + mod(phase - mod(afterAbs, 60) - 1e-6, 60) + 1e-6;
      if (best === null || abs < best) best = abs;
    });
    return best;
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
        const slots = dispatchTimesAtStop(rc, stop);
        stops[stop] = { dir: tp ? (placeName(tp) || compactPlaceId(tp)) : "", slots: slots,
          sig: rc.frequency + "|" + slots.map(function(t) { return mod(t, 60).toFixed(3); }).join(",") };
      });
      list.push({ r: r, rc: rc, stops: stops, num: routeNumberOf(r) });
    });
    infoMemo = { at: nowAbs, list: list };
    return list;
  }

  function boardRows(place, nowAbs) {
    const stops = (GRAPH.places && GRAPH.places[place]) || [];
    const rows = [];
    routeInfo(nowAbs).forEach(function(info) {
      const r = info.r, rc = info.rc;
      stops.forEach(function(stop) {
        const at = info.stops[stop];
        if (!at) return;
        const claims = [];
        let complete = true;
        (r.busStates || []).forEach(function(bs) {
          const c = busClaim(r, rc, bs, stop, nowAbs);
          if (c) claims.push(c); else complete = false;
        });
        claims.sort(function(a, b) { return a.sched - b.sched; });
        const hist = historyOf(r), last = hist.departed[stop], cancelledSlots = hist.cancelled;
        const base = { route: r, num: info.num, color: r.color, dir: at.dir };
        const next = claims[0];
        // A slot after the last departure and before the next bus's trip
        // that no bus serves is cancelled (only the latest such is shown).
        // Once cancelled it stays on until a departure is actually served
        // from this stop (owner, 2026-11-29), whatever later forecasts say,
        // unless a bus's trip is that very slot after all, or the timetable
        // changes.
        const key = stop, sig = at.sig;
        if (last && next && complete) {
          let cancelled = null;
          for (let t = slotAfter(at.slots, last.sched + SAME); t !== null && t < next.sched - SAME; t = slotAfter(at.slots, t + SAME)) {
            if (!claims.some(function(c) { return Math.abs(c.sched - t) < SAME; })) cancelled = t;
          }
          if (cancelled !== null && (!cancelledSlots[key] || cancelled > cancelledSlots[key].sched))
            cancelledSlots[key] = { sched: cancelled, sig: sig };
        }
        const held = cancelledSlots[key];
        if (held && (held.sig !== sig || (last && last.sched >= held.sched - SAME) ||
            claims.some(function(c) { return Math.abs(c.sched - held.sched) < SAME; }))) delete cancelledSlots[key];
        else if (held) rows.push(Object.assign({ sched: held.sched, cancelled: true }, base));
        if (next) {
          // The expected minute holds like the bus labels, per trip.
          const was = hist.shown[stop], same = was && Math.abs(was.sched - next.sched) < SAME;
          const minuteShown = steadyRound(same ? was.minute : null, next.expected);
          hist.shown[stop] = { sched: next.sched, minute: minuteShown };
          rows.push(Object.assign({ sched: next.sched, expected: minuteShown }, base));
        }
        else {
          const t = slotAfter(at.slots, nowAbs);
          if (t !== null) rows.push(Object.assign({ sched: t, expected: null }, base));
        }
      });
    });
    // Soonest first by expected departure (owner, 2026-11-30): the shown
    // expected minute, else the scheduled time (a cancelled slot, or a trip
    // not yet forecast); ties by schedule, then route.
    rows.forEach(function(row) { row.when = !row.cancelled && Number.isFinite(row.expected) ? row.expected : row.sched; });
    rows.sort(function(a, b) { return a.when - b.when || a.sched - b.sched || a.num - b.num || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0); });
    return rows;
  }

  let layer = null;
  const boards = new Map();  // place -> {g, sig}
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
    if (layer.parentNode !== wrap) wrap.appendChild(layer);
    return layer;
  }
  function textSize() {
    const map = document.getElementById("map");
    const v = map && parseFloat(map.style.getPropertyValue("--map-text-user-size"));
    return v > 0 ? v : 9;
  }
  // Where a place's board goes: centred under its stops, below the place
  // name (drawn at their centre by maps/index.js).
  function boardAnchor(place, size) {
    const rects = ((GRAPH.places && GRAPH.places[place]) || []).map(function(s) { return stopFootprintRect(s); }).filter(Boolean);
    if (!rects.length) return null;
    const cx = rects.reduce(function(a, r) { return a + r.cx; }, 0) / rects.length;
    const cy = rects.reduce(function(a, r) { return a + r.cy; }, 0) / rects.length;
    const under = rects.filter(function(r) { return Math.abs(r.cx - cx) <= r.w / 2 && Math.abs(r.cy - cy) <= r.h / 2; });
    const nameY = under.length ? Math.max.apply(null, under.map(function(r) { return r.cy + r.h / 2; })) + 4 : cy;
    return { x: cx, y: nameY + size * 0.9 };
  }
  // Text widths from a canvas, in the board's font: asking the SVG text for
  // its length forced a layout of the whole page on each redraw.
  let measureCtx = null, family = null;
  function textWidth(t, size) {
    if (!measureCtx) {
      measureCtx = document.createElement("canvas").getContext("2d");
      family = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "Oxanium, sans-serif";
    }
    const weight = /db-num|db-expected|db-cancelled/.test(t.getAttribute("class") || "") ? 700 : 400;
    measureCtx.font = weight + " " + size + "px " + family;
    return measureCtx.measureText(t.textContent).width;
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
  // The direction column's width, in text sizes: about seven characters.
  const DIR_EMS = 4.6;
  function cellWidth(sample, cls, size) {
    const probe = document.createElementNS(SVG_NS, "text");
    probe.setAttribute("class", cls);
    probe.textContent = sample;
    return textWidth(probe, size);
  }
  // Text wider than its cell: clipped to the cell, and moved to its end and
  // back again, pausing at each end (none with reduced motion).
  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
    catch (_) { return false; }
  }
  let clipSeq = 0;
  function scrollInCell(g, t, x, w, over, size, lineH) {
    const id = "db-clip-" + (++clipSeq);
    const clip = document.createElementNS(SVG_NS, "clipPath");
    clip.setAttribute("id", id);
    const r = document.createElementNS(SVG_NS, "rect");
    const y = parseFloat(t.getAttribute("y")) - lineH * 0.8;
    r.setAttribute("x", x.toFixed(2)); r.setAttribute("y", y.toFixed(2));
    r.setAttribute("width", w.toFixed(2)); r.setAttribute("height", lineH.toFixed(2));
    clip.appendChild(r);
    g.appendChild(clip);
    const cell = document.createElementNS(SVG_NS, "g");
    cell.setAttribute("clip-path", "url(#" + id + ")");
    t.parentNode.insertBefore(cell, t);
    cell.appendChild(t);
    t.classList.add("db-scroll");
    t.style.setProperty("--db-shift", (-over).toFixed(2) + "px");
    // About two characters a second, plus the pauses.
    t.style.animationDuration = (2 + over / size).toFixed(2) + "s";
  }
  function drawBoard(place, rows, size) {
    const at = boardAnchor(place, size);
    if (!at) return null;
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "departure-board");
    g.dataset.place = place;
    const bg = document.createElementNS(SVG_NS, "rect");
    g.appendChild(bg);
    layer.appendChild(g);
    const lineH = size * 1.25, pad = size * 0.4, gap = size * 0.6;
    // Fixed columns, the same on every board (owner, 2026-12-14): route,
    // direction, scheduled, actual. The actual time is always in the last
    // column: on time, the time alone is there; late, the scheduled time is
    // struck out beside it; "Cancelled" is there too. Text wider than its
    // cell scrolls within it.
    const widths = [cellWidth("00", "db-num", size), size * DIR_EMS, cellWidth("00", "db-time", size), cellWidth("00", "db-time db-expected", size)];
    const xs = [pad];
    for (let c = 1; c < widths.length; c++) xs.push(xs[c - 1] + widths[c - 1] + gap);
    const cols = [[], [], [], []];
    rows.forEach(function(row, i) {
      const y = pad + (i + 0.8) * lineH;
      const num = svgText(g, 0, y, String(row.num), "db-num");
      num.style.fill = row.color;
      cols[0].push(num);
      cols[1].push(svgText(g, 0, y, row.dir, "db-dir"));
      const late = row.cancelled || (row.expected !== null && minute(row.expected) !== minute(row.sched));
      if (row.cancelled) {
        cols[2].push(svgText(g, 0, y, minute(row.sched), "db-time"));
        cols[3].push(svgText(g, 0, y, "Cancelled", "db-cancelled"));
      } else if (late) {
        cols[2].push(svgText(g, 0, y, minute(row.sched), "db-time db-struck"));
        // Late in red, early in amber, as the bus labels (owner, 2026-12-26:
        // a bus 15 late past the hour, "53 08", read as 45 early in red).
        cols[3].push(svgText(g, 0, y, minute(row.expected), "db-time db-expected" + (row.expected < row.sched ? " db-early" : "")));
      } else cols[3].push(svgText(g, 0, y, minute(row.sched), "db-time"));
    });
    // With reduced motion nothing scrolls, so a column widens to its
    // longest text instead ("Cancelled" stays readable).
    if (reducedMotion()) {
      cols.forEach(function(col, c) {
        col.forEach(function(t) { widths[c] = Math.max(widths[c], textWidth(t, size)); });
      });
      for (let c = 1; c < widths.length; c++) xs[c] = xs[c - 1] + widths[c - 1] + gap;
    }
    cols.forEach(function(col, c) {
      col.forEach(function(t) {
        t.setAttribute("x", xs[c].toFixed(2));
        const over = textWidth(t, size) - widths[c];
        if (over > 0.5) scrollInCell(g, t, xs[c], widths[c], over, size, lineH);
      });
    });
    const width = xs[3] + widths[3] + pad, height = rows.length * lineH + pad * 1.4;
    bg.setAttribute("x", "0"); bg.setAttribute("y", "0");
    bg.setAttribute("width", width.toFixed(2)); bg.setAttribute("height", height.toFixed(2));
    // Struck-out scheduled times: a drawn line (SVG text decoration is not
    // drawn by every engine).
    cols[2].forEach(function(t) {
      if (!/db-struck/.test(t.getAttribute("class"))) return;
      const x0 = parseFloat(t.getAttribute("x")), y0 = parseFloat(t.getAttribute("y")) - size * 0.32;
      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", (x0 - size * 0.1).toFixed(2)); line.setAttribute("x2", (x0 + textWidth(t, size) + size * 0.1).toFixed(2));
      line.setAttribute("y1", y0.toFixed(2)); line.setAttribute("y2", y0.toFixed(2));
      line.setAttribute("class", "db-strike");
      line.setAttribute("stroke-width", (size * 0.09).toFixed(2));
      g.appendChild(line);
    });
    g.setAttribute("transform", "translate(" + (at.x - width / 2).toFixed(2) + "," + at.y.toFixed(2) + ")");
    return g;
  }

  // ---- Refresh ----------------------------------------------------------
  const busTags = new WeakMap();  // bus state -> {g, text, cls}
  let on = false, timer = null;
  // With the overlay off, one place's board while the pointer rests on one
  // of its stops, or a finger holds one (owner's bucket list 2026-12, item
  // 17): see bindPeek.
  let peekPlace = null;
  function refresh() {
    const nowOn = enabled();
    if (nowOn !== on) { on = nowOn; syncButton(); }
    const only = on ? null : peekPlace;
    if (!on && !only) { clear(); return; }
    claimMemo = new Map(); readyMemo = new Map(); memoAt = null;
    // The clock stands still while paused, so it cannot tell a route edit
    // apart: work routes out afresh on each refresh (review of #391).
    infoMemo = { at: null, list: null };
    let nowAbs;
    try { nowAbs = simClockAbsoluteMinutes(); } catch (e) { return; }
    if (!ensureLayer() || typeof GRAPH === "undefined" || !GRAPH.places) return;
    const size = textSize();
    layer.style.setProperty("--db-size", size + "px");
    const seen = new Set();
    Object.keys(GRAPH.places).forEach(function(place) {
      if (only && place !== only) return;
      const rows = boardRows(place, nowAbs);
      if (!rows.length) return;
      seen.add(place);
      const sig = size.toFixed(3) + (reducedMotion() ? "|still" : "") + "|" + JSON.stringify(rows.map(function(r) {
        return [r.num, r.color, r.dir, minute(r.sched), r.cancelled ? "x" : r.expected === null ? "" : minute(r.expected)];
      }));
      const had = boards.get(place);
      if (had && had.sig === sig && had.g.parentNode === layer) {
        if (only) keepInView(had.g);
        else if (had.g.dataset.base !== undefined) { had.g.setAttribute("transform", had.g.dataset.base); delete had.g.dataset.base; }
        return;
      }
      if (had) had.g.remove();
      const g = drawBoard(place, rows, size);
      if (g) boards.set(place, { g: g, sig: sig }); else boards.delete(place);
      if (g && only) keepInView(g);
    });
    boards.forEach(function(b, place) { if (!seen.has(place)) { b.g.remove(); boards.delete(place); } });
    if (!on) return;
    routes.forEach(function(r) {
      (r.busStates || []).forEach(function(bs) {
        let tag = busTags.get(bs);
        if (!tag) busTags.set(bs, tag = { minutes: null });
        const delay = busDelay(r, bs, nowAbs);
        tag.minutes = delay === null ? null : steadyRound(tag.minutes, delay);
        tag.label = delayText(tag.minutes);
      });
    });
  }
  // A peeked board is moved, as little as it takes, into the map where no
  // panel covers it: under a finger at a stop near the score box it was
  // hidden (phone, 2026-12-25). The overlay's own boards stay where they are.
  const PANELS = ["layoutTopHud", "layoutBottomDock", "layoutBottomFloat", "layoutRightRail"];
  function keepInView(g) {
    if (!g.dataset.base) g.dataset.base = g.getAttribute("transform") || "";
    g.setAttribute("transform", g.dataset.base);
    const wrap = document.getElementById("mapWrap"), m = layer.getScreenCTM();
    if (!wrap || !m || !m.a || !m.d) return;
    const PAD = 8, w = wrap.getBoundingClientRect(), b = g.getBoundingClientRect();
    if (!b.width) return;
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
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01)
      g.setAttribute("transform", "translate(" + dx.toFixed(2) + "," + dy.toFixed(2) + ") " + g.dataset.base);
  }
  function clear() {
    boards.forEach(function(b) { b.g.remove(); });
    boards.clear();
  }

  // Called by the bus renderer for each bus, each frame: the label node to
  // draw above it, or null. Only its position changes between refreshes.
  function busLabel(r, bs, pos) {
    if (!on || r.retiring) return null;
    const tag = busTags.get(bs);
    if (!tag || !tag.label) return null;
    if (!tag.g) {
      tag.g = document.createElementNS(SVG_NS, "g");
      tag.g.setAttribute("class", "bus-punctuality");
      tag.text = document.createElementNS(SVG_NS, "text");
      tag.g.appendChild(tag.text);
    }
    if (tag.shown !== tag.label) {
      tag.text.textContent = tag.label[0];
      tag.text.setAttribute("class", "bus-punctuality-" + tag.label[1]);
      tag.shown = tag.label;
    }
    // Clear of the bus body at its heading, plus half a line of text.
    const len = typeof VEHICLE_LENGTH === "number" ? VEHICLE_LENGTH : 24, wid = typeof VEHICLE_WIDTH === "number" ? VEHICLE_WIDTH : 8;
    const a = (Number(bs.angle) || 0) * Math.PI / 180;
    const dyn = document.getElementById("mapDynamic");
    const font = (dyn && parseFloat(dyn.style.getPropertyValue("--map-text-user-size"))) || 9;
    const halfHeight = Math.abs(Math.sin(a)) * len / 2 + Math.abs(Math.cos(a)) * wid / 2;
    // A bus waiting for its time shows the layover clock above it (game file,
    // same geometry): the label goes beside the clock, not under it.
    const nowMs = typeof gameClockMs === "function" ? gameClockMs() : 0;
    const clock = bs.dwelling && bs.dwellIsPrimary && nowMs >= bs.dwellMinUntil &&
      Number.isFinite(bs.dwellDepartureAtMs) && bs.dwellDepartureAtMs > nowMs;
    let x = pos.x, y = pos.y - halfHeight - font * 0.55, side = false;
    if (clock && typeof layoverClockSize === "function") {
      const scale = typeof window.mapScreenScale === "function" && window.mapScreenScale() > 0 ? window.mapScreenScale() : 1;
      const size = layoverClockSize(scale), r = size.r, gap = size.gap;
      x = pos.x + r + gap; y = pos.y - halfHeight - gap - r; side = true;
    }
    if (tag.side !== side) {
      tag.side = side;
      tag.text.style.textAnchor = side ? "start" : "";
      tag.text.setAttribute("dominant-baseline", side ? "central" : "auto");
    }
    const t = "translate(" + x.toFixed(1) + "," + y.toFixed(1) + ")";
    if (tag.g.getAttribute("transform") !== t) tag.g.setAttribute("transform", t);
    return tag.g;
  }

  function syncButton() {
    const btn = document.getElementById("timetableOverlayBtn");
    if (btn) { btn.classList.toggle("active", on); btn.setAttribute("aria-pressed", on ? "true" : "false"); }
  }
  function addSwitch() {
    const display = document.getElementById("settingsDisplay");
    if (!display || document.getElementById("timetableOverlayBtn")) return;
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.style.marginBottom = "6px";
    hint.textContent = "Timetable overlay — a departure board at each place, and whether each bus is on time.";
    const row = document.createElement("div");
    row.className = "row";
    row.style.gap = "8px";
    row.style.marginBottom = "10px";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "timetableOverlayBtn";
    btn.className = "action-btn visibility-btn";
    btn.textContent = "Timetable overlay";
    btn.onclick = function() {
      if (window.GoodServiceProgress) window.GoodServiceProgress.saveSetting(SETTING, !enabled());
      refresh();
    };
    row.appendChild(btn);
    if (typeof window.settingsSwitchRow === "function") {
      display.appendChild(window.settingsSwitchRow(btn, "Timetable overlay",
        "A departure board at each place, and whether each bus is on time."));
    } else {
      display.appendChild(hint);
      display.appendChild(row);
    }
    syncButton();
  }
  function addStyle() {
    if (document.getElementById("timetableOverlayStyle")) return;
    const st = document.createElement("style");
    st.id = "timetableOverlayStyle";
    st.textContent =
      "svg#timetableOverlay{position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:3;overflow:visible}" +
      "svg#timetableOverlay text{font-family:var(--mono);font-size:var(--db-size,9px);fill:var(--text,#f2efe7)}" +
      "svg#timetableOverlay rect{fill:#111310;fill-opacity:.9;stroke:var(--border,#343a31);stroke-width:.6}" +
      "svg#timetableOverlay .db-num{font-weight:700}" +
      "svg#timetableOverlay .db-struck{fill:var(--muted,#a1a69c)}" +
      "svg#timetableOverlay .db-strike{stroke:var(--muted,#a1a69c)}" +
      "svg#timetableOverlay .db-expected,svg#timetableOverlay .db-cancelled{fill:var(--bad,#f06e69);font-weight:700}" +
      "svg#timetableOverlay .db-expected.db-early{fill:var(--accent,#ddb44f)}" +
      "svg#timetableOverlay clipPath rect{fill:none;stroke:none}" +
      "svg#timetableOverlay .db-scroll{animation:db-scroll 4s ease-in-out infinite alternate}" +
      "@keyframes db-scroll{0%,20%{transform:translateX(0)}80%,100%{transform:translateX(var(--db-shift,0px))}}" +
      "@media (prefers-reduced-motion:reduce){svg#timetableOverlay .db-scroll{animation:none}}" +
      "#mapDynamic .bus-punctuality text{text-anchor:middle;font-family:var(--sans);font-weight:700;" +
      "stroke:#111310;stroke-width:.3em;stroke-linejoin:round;paint-order:stroke;pointer-events:none}" +
      "#mapDynamic .bus-punctuality-ok{fill:var(--good,#7dbb84)}" +
      "#mapDynamic .bus-punctuality-late{fill:var(--bad,#f06e69)}" +
      "#mapDynamic .bus-punctuality-early{fill:var(--accent,#ddb44f)}";
    document.head.appendChild(st);
  }

  // The boards' forecasts at one stop, for the passengers' happiness
  // (maps/passenger-happiness.js), whether or not the overlay is shown:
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
    if (!on && memoAt !== nowAbs) { claimMemo = new Map(); readyMemo = new Map(); memoAt = nowAbs; }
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

  // ---- A peek at one place's board (bucket list item 17) --------------
  // A mouse resting on a stop shows its place's board; a finger held on a
  // stop shows it until lifted, and that press does not also start a route.
  // A plain tap keeps its meaning (starting or extending a route). Nothing
  // while a route is being drawn: the stops are being picked then.
  const HOLD_MS = 450, HOLD_SLOP_PX = 10;
  function drawingRoute() {
    try { return typeof drawing !== "undefined" && !!drawing; } catch (e) { return false; }
  }
  // The place of the stop under a screen point. Every element there is
  // looked at, not just the top one: the route lines' drag strokes lie over
  // the stops (maps/route-drag-edit.js).
  function placeAt(x, y) {
    if (typeof document.elementsFromPoint !== "function" || typeof STOP_TO_PLACE === "undefined") return null;
    const els = document.elementsFromPoint(x, y);
    for (let i = 0; i < els.length; i++) {
      const m = els[i].closest && els[i].closest("#map .stop-marker");
      if (m) return STOP_TO_PLACE[m.getAttribute("data-stop")] || null;
    }
    return null;
  }
  function peek(place) {
    if (place === peekPlace) return;
    peekPlace = place;
    refresh();
  }
  function bindPeek() {
    const wrap = document.getElementById("mapWrap");
    if (!wrap || wrap.__timetablePeekBound) return;
    wrap.__timetablePeekBound = true;
    let hover = null, hold = null, swallow = null;
    wrap.addEventListener("pointermove", function(event) {
      if (event.pointerType === "mouse") {
        const queued = !!hover;
        hover = event;
        if (queued) return;
        requestAnimationFrame(function() {
          const e = hover;
          hover = null;
          if (!e) return;  // the pointer left the map meanwhile
          peek(e.buttons || drawingRoute() ? null : placeAt(e.clientX, e.clientY));
        });
        return;
      }
      if (hold && hold.id === event.pointerId &&
          Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > HOLD_SLOP_PX) endHold(false);
    }, { capture: true, passive: true });
    wrap.addEventListener("pointerleave", function(event) { if (event.pointerType === "mouse") { hover = null; peek(null); } });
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
    wrap.addEventListener("pointerdown", function(event) {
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
    window.addEventListener("pointerdown", function() { swallow = null; }, true);
    window.addEventListener("click", function(event) {
      const s = swallow;
      swallow = null;
      if (!s || Date.now() > s.until || Math.hypot(event.clientX - s.x, event.clientY - s.y) > HOLD_SLOP_PX ||
          placeAt(event.clientX, event.clientY) !== s.place) return;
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
    if (!on) { claimMemo = new Map(); readyMemo = new Map(); infoMemo = { at: null, list: null }; memoAt = nowAbs; }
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
    // With the overlay off, fresh claims once a moment and timetable, shared
    // by every bus asked about in it (a claim reads the buses around it).
    const key = [nowAbs, typeof lastFeasibleResult !== "undefined" ? lastFeasibleResult : null,
      typeof PROVISIONAL_TIMETABLE !== "undefined" ? PROVISIONAL_TIMETABLE : null,
      typeof TIMETABLE_CHANGES !== "undefined" && TIMETABLE_CHANGES ? TIMETABLE_CHANGES.count : null];
    if (!on && (!nextStopKey || key.some(function(v, i) { return v !== nextStopKey[i]; }))) {
      claimMemo = new Map(); readyMemo = new Map(); infoMemo = { at: null, list: null }; memoAt = nowAbs; nextStopKey = key;
    }
    const rc = liveContextForRoute(r.route, r.buses);
    if (!rc || rc.frequency < 1) return null;
    const v = nextVisit(r, bs, null, nowAbs);
    if (!v || !Number.isFinite(v.readyAbs)) return null;
    const c = busClaim(r, rc, bs, v.stop, nowAbs), ok = c && Number.isFinite(c.expected);
    return { stop: v.stop, sched: ok ? c.sched : null, expected: ok ? c.expected : null };
  }

  window.timetableOverlayBusLabel = busLabel;
  window.timetableOverlayNoteDeparture = noteDeparture;
  window.GoodServiceTimetableOverlay = { enabled: enabled, busNext: busNext, busNextStop: busNextStop,
    busTrip: function(r, bs) { let nowAbs; try { nowAbs = simClockAbsoluteMinutes(); } catch (e) { return null; } return busTrip(r, bs, nowAbs); }, peek: peek, peekPlace: function() { return peekPlace; }, expectedDepartures: expectedDepartures, refresh: refresh, boardRows: boardRows, busDelay: busDelay, nextVisit: nextVisit, steadyRound: steadyRound, busClaim: function(r, bs, stop, nowAbs) { return busClaim(r, liveContextForRoute(r.route, r.buses), bs, stop, nowAbs); },
    lastDeparture: function(routeId, stop) {
      const r = routes.find(function(x) { return x.route && x.route.id === routeId; });
      return r ? historyOf(r).departed[stop] || null : null;
    } };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    addStyle(); addSwitch(); bindPeek();
    on = enabled(); syncButton();
    if (!timer) timer = setInterval(refresh, REFRESH_MS);
    refresh();
  });
})();
