// Happy passengers pass a map (owner, 2026-12-20; DECISIONS.md 2026-12-20).
//
// A waiting passenger is late when their projected trip, the time since it
// began plus what the live timetable plans from their stop, passes the
// yardstick for their origin and destination by more than SLACK minutes, or
// when no bus is planned for them at all. A bus's wait is the departure
// boards' forecast (maps/timetable-overlay.js), so a late bus still counts as
// coming. The yardsticks are maps/happiness-yardsticks.js.
//
// One rule for when passengers judge (owner, 2026-12-26: "People shouldn't
// assume that this is a ready network"): of the late, only the share
// buses out / the level's fleet count as unhappy (weight()). A passenger
// whose own draw is at or over it still hopes a bus will come their way.
// With no bus out nobody is judged: no one is sampled, no car trip counted,
// and the meter holds where it stands (the neutral start on a map just
// opened). With every bus out everyone is judged in full. A trip that began
// before the first bus went out is timed from then (the game's
// passengerServiceStartMs). It replaced waiting for a network to reach every
// place (2026-12-23), after which the first bus often started the meter
// falling with buses still to place.
// Nor is a passenger
// judged from a stop they are about to leave: one who has yet to hear of a
// timetable change that gives their trip a better stop (the game's news
// delay) is not sampled until they have looked. At the start that is
// everyone the first network finds at the wrong stop of their place.
//
// At each quarter of a simulated minute every waiting passenger is sampled.
// The late share is the share of passengers seen waiting in the last WINDOW
// simulated minutes who were late at some moment in them, so a city whose
// network gets better recovers by itself. The city is happy when that share
// is at most LINE percent and every place has been served on time since the
// map was loaded (owner, 2026-12-21: no clock to wait out; the whole map is
// looked at instead); the first time, the map is passed for this visit. An
// edit resets nothing.
//
// A place is served on time once, for each of its destinations, someone
// setting off from it would be on time: a real passenger judged on time, or
// a stand-in, a passenger imagined setting off now at the best of the
// place's stops and judged the same way (owner, 2026-12-23). The stand-in
// spares the wait for a quiet place's first trip (on 5003, P08's 4 trips an
// hour held a happy city's pass back to minute 27), and a place the network
// leaves unserved or late is not counted by someone merely being seen there.
//
// People who drive because the network is worse than the planner's for
// their trip count too (owner, 2026-12-22): they never wait at a stop, so
// without them a poor network kept only the riders whose trips work and
// read as happy. Of a pair's car trips, the share (s* - s) / (1 - s) is
// counted as late passengers from that place, s the pair's bus share now
// and s* its share if the trip took its yardstick plus SLACK, the time a
// rider is judged by (noteCarTrip, called by maps/private-car-traffic.js).
//
// The share is the rule diagnostics/happiness_judge.py measured as maxAll,
// 10-minute window, 5% line (docs/measurements/happiness-raw/); the
// every-place gate was measured with diagnostics/happiness_jumps.js.
//
// Logical state only: the meter and the stop cue read it (state(), lateIds()),
// and the followed bus's notice its riders' moods (mood(), maps/bus-follow.js).
(function () {
  "use strict";
  const WINDOW = 10, LINE = 5, SLACK = 1.0, SAMPLE = 0.25;
  // The share is a moving average over simulated time (owner, 2026-12-22):
  // it moves steadily the way the network is taking it, one sample's swing
  // is not a jump, and the pass goes by it too. It follows the sampled
  // share with a time constant of SMOOTH_MIN, starting at load from
  // START, where the face is neutral (its mouth flat, its colour half way:
  // half way to the pass mark on the log bar, sqrt(LINE * 100), 22% late or
  // 78% happy; owner, 2026-12-23). It once started from all unhappy, which
  // called the passengers angry before anyone had waited, and before that
  // from the first sample, which let a few lucky early passengers pass one
  // bus short on 2001 at minute 3. From START to the line takes at least
  // SMOOTH_MIN * ln(START / LINE), 1.5 minutes, and every place must have
  // been served on time.
  const SMOOTH_MIN = 1, START = Math.sqrt(LINE * 100);
  // A passenger's record is kept KEEP simulated minutes after their last look
  // (only the last WINDOW count towards the share), so a rider's mood can
  // still be read on a long ride (mood(); owner, 2026-12-26).
  const KEEP = 120;
  let mapId = null, startAbs = 0, nextSample = 0, passed = false;
  let pairsOnTime = new Set();   // "origin|dest" pairs someone was on time for since load
  let seen = new Map();          // passenger id -> {stop, last, lastLate, w}; w: weight, 1 for a rider
  let carTrips = 0;
  // stop nid -> ids of passengers late at the last sample who have a planned
  // bus, and with every bus out also those with none, at a place no route
  // reaches or bound for one (the stop cue, maps/passenger-patience.js; the
  // missing-place badge showed those until 2026-12-26, "No unserved-place
  // badge").
  let lateAtStop = new Map();
  let lastShare = null, smoothShare = START, smoothAt = null;

  // The game clock when the passengers began to judge, null before that.
  function serviceStartMs() { return typeof passengerServiceStartMs === "function" ? passengerServiceStartMs() : -Infinity; }
  // A passenger who has yet to hear of a timetable change that gives their
  // trip a better stop (the game's PENDING_STOP_LOOKS, newsDelayMs) is not
  // judged from the stop they are about to leave.
  function awaitsNews(t) { return typeof PENDING_STOP_LOOKS !== "undefined" && PENDING_STOP_LOOKS.has(t.id); }
  // The weight: buses out / the level's fleet, the chance that a bus still to
  // place will not come a waiting passenger's way (owner, 2026-12-26: "Until
  // there are some buses unallocated there's a chance that one of them will
  // land at the stop where the passengers are"). The same for every stop: a
  // per-stop chance (buses serving the stop / (those + the spare ones)) was
  // measured too and let a network one bus short pass 3004 (DECISIONS.md
  // 2026-12-26, "One rule: passengers judge by buses out / fleet"). RULE
  // "none" (everyone in full) is for diagnostics/happiness_spare_buses.js.
  let RULE = "fleet";
  function fleet() {
    const F = typeof budget === "number" ? budget : 0, A = typeof usedBuses === "function" ? usedBuses() : F;
    return { F: F, A: A, S: Math.max(0, F - A) };
  }
  function weight() {
    const f = fleet();
    return RULE === "none" || !(f.F > 0) || f.S <= 0 ? 1 : f.A / f.F;
  }
  // A passenger's own draw, fixed and spread evenly over consecutive ids
  // (the golden ratio), so close to 1 - weight() of any crowd still hope.
  function draw(id) { const x = Number(id) * 0.6180339887498949; return x - Math.floor(x); }
  function yardsticks() {
    const all = window.GOOD_SERVICE_HAPPINESS_YARDSTICKS;
    return all && mapId != null ? all[String(mapId)] || null : null;
  }
  function reset() {
    mapId = typeof currentMapId === "function" ? currentMapId() : null;
    startAbs = typeof simClockAbsoluteMinutes === "function" ? simClockAbsoluteMinutes() : 0;
    nextSample = startAbs; passed = false; seen = new Map(); lateAtStop = new Map(); lastShare = null; smoothShare = START; smoothAt = null;
    pairsOnTime = new Set();
  }
  // The projected trip of a passenger waiting at `stop`, or null with no plan:
  // the best first departure from here, its wait taken from the departure
  // boards' forecast when a bus is on that trip (maps/timetable-overlay.js:
  // a late bus still counts as coming, an early one as early), else from the
  // timetable.
  function projected(stop, dest, clock, nowAbs, elapsed) {
    const res = lastFeasibleResult, policy = res && res.eventPolicies && res.eventPolicies[dest];
    if (!policy) return null;
    const tt = window.GoodServiceTimetableOverlay;
    const claims = tt && tt.expectedDepartures ? tt.expectedDepartures(stop, nowAbs) : [];
    let best = null;
    (policy.byStop[stop] || []).forEach(function (eid) {
      const v = policy.values[eid];
      if (!Number.isFinite(v)) return;
      const ev = policy.events[eid], rc = res.contexts && res.contexts[ev.ci], rid = rc && rc.route && rc.route.id;
      const c = claims.find(function (c) { return c.routeId === rid && Math.abs(mod(c.sched - ev.phase + 30, 60) - 30) < 0.05; });
      const wait = c ? Math.max(0, c.expected - nowAbs) : mod(ev.phase - clock, 60.0);
      if (best === null || elapsed + wait + v < best) best = elapsed + wait + v;
    });
    return best;
  }
  // Origin places of the map's trips not yet served on time to every
  // destination.
  function placesLeft(yard) {
    if (!yard) return Infinity;
    const left = new Set();
    Object.keys(yard).forEach(function (k) { if (!pairsOnTime.has(k)) left.add(k.split("|")[0]); });
    return left.size;
  }
  // The stand-ins: for each pair nobody was on time for yet, a passenger
  // setting off now from the best of the origin place's stops.
  function standIns(yard, clock, now) {
    const places = typeof GRAPH !== "undefined" && GRAPH.places || {};
    Object.keys(yard).forEach(function (k) {
      if (pairsOnTime.has(k) || !Number.isFinite(yard[k])) return;
      const i = k.indexOf("|"), origin = k.slice(0, i), dest = k.slice(i + 1);
      const onTime = (places[origin] || []).some(function (stop) {
        const proj = projected(stop, dest, clock, now, 0);
        return proj !== null && proj <= yard[k] + SLACK;
      });
      if (onTime) pairsOnTime.add(k);
    });
  }
  function sample(now) {
    const yard = yardsticks(), clock = simClockMinutes(), nowMs = gameClockMs(), msPerMin = PAD_SECONDS_PER_MIN * 1000;
    const startMs = serviceStartMs();
    const atStop = new Map(), w = weight(), allOut = fleet().S <= 0;
    for (const stop of Object.keys(WAITING_TRAVELERS)) {
      for (const t of WAITING_TRAVELERS[stop] || []) {
        if (!t || t.reserved || !Number.isFinite(t.spawnedAt)) continue;
        const origin = t.originPlace || t.tripOrigin;
        if (!origin || !t.destPlace) continue;
        if (awaitsNews(t)) continue;
        let s = seen.get(t.id);
        if (!s || s.stop !== stop) { s = { stop: stop, last: now, lastLate: -Infinity }; seen.set(t.id, s); }
        const proj = projected(stop, t.destPlace, clock, now, (nowMs - Math.max(t.spawnedAt, startMs)) / msPerMin);
        const y = yard[origin + "|" + t.destPlace];
        const behind = proj === null || (Number.isFinite(y) && proj > y + SLACK);
        // Late, and no longer hoping for a spare bus.
        const late = behind && draw(t.id) < w;
        s.last = now;
        if (!behind && Number.isFinite(y)) pairsOnTime.add(origin + "|" + t.destPlace);  // only pairs with a yardstick (review of #516)
        if (late) {
          s.lastLate = now;
          if (proj !== null || allOut) { if (!atStop.has(stop)) atStop.set(stop, []); atStop.get(stop).push(t.id); }
        }
      }
    }
    lateAtStop = atStop;
    if (yard) standIns(yard, clock, now);
    let n = 0, l = 0;
    seen.forEach(function (s, id) {
      if (s.last <= now - KEEP || (s.stop === null && s.last <= now - WINDOW)) { seen.delete(id); return; }
      if (s.last <= now - WINDOW) return;
      const w = s.w === undefined ? 1 : s.w;
      n += w; if (s.lastLate > now - WINDOW) l += w;
    });
    lastShare = n ? 100 * l / n : null;
  }
  // Advances the moving average to `now` and checks the pass on it.
  function smooth(now) {
    if (lastShare === null) return;
    if (smoothAt === null || now < smoothAt) smoothAt = now;
    // One sample stands for at most SAMPLE minutes: after a jump in time (a
    // fast-forward, a slow frame) it is not taken to have held all along.
    smoothShare += (lastShare - smoothShare) * (1 - Math.exp(-Math.min(now - smoothAt, SAMPLE) / SMOOTH_MIN));
    smoothAt = now;
    if (!passed && placesLeft(yardsticks()) === 0 && smoothShare <= LINE + 1e-9) {
      passed = true;
      if (typeof window.onHappinessPassed === "function") window.onHappinessPassed();
    }
  }
  const api = {
    WINDOW: WINDOW, LINE: LINE,
    reset: reset,
    // Whether this map can be judged: it has yardsticks.
    available: function () { if (mapId !== (typeof currentMapId === "function" ? currentMapId() : null)) reset(); return !!yardsticks(); },
    update: function () {
      // No bus out (before the first, or all taken back): nobody judges.
      if (!api.available() || serviceStartMs() === null || fleet().A <= 0) return;
      const now = simClockAbsoluteMinutes();
      if (now + 1e-9 >= nextSample) { nextSample = now + SAMPLE; sample(now); }
      smooth(now);
    },
    // {share: % late in the window (null before the first sample), happy,
    //  passed, placesLeft: places not yet served on time to every destination}
    state: function () {
      const left = placesLeft(yardsticks());
      return { share: lastShare === null ? null : smoothShare, sampled: lastShare, placesLeft: left, passed: passed,
               happy: lastShare !== null && left === 0 && smoothShare <= LINE + 1e-9 };
    },
    passed: function () { return passed; },
    // A car trip from `origin` (maps/private-car-traffic.js chooseCar): its
    // pair's bus share now, and the share at a given trip time.
    noteCarTrip: function (origin, dest, share, shareAtMinutes) {
      if (!origin || !api.available() || serviceStartMs() === null || fleet().A <= 0) return;
      const y = yardsticks()[origin + "|" + dest];
      if (!Number.isFinite(y)) return;
      const expected = shareAtMinutes(y + SLACK);
      // A spare bus may still come their way too: weighted as a rider.
      const w = (share < 1 ? Math.max(0, (expected - share) / (1 - share)) : 0) * weight();
      if (!(w > 0)) return;
      const now = simClockAbsoluteMinutes();
      seen.set("car" + (++carTrips), { stop: null, last: now, lastLate: now, w: w });
    },
    setRule: function (r) { RULE = r; },  // diagnostics only
    // Buses of the level not yet given a route (0 with every bus out).
    spareBuses: function () { return fleet().S; },
    // While buses are spare: a function (id) -> whether that waiting
    // passenger still hopes a spare bus will come their way, and so is not
    // unhappy whatever their wait; null with every bus out. The same verdict
    // as the share's, for the stop cue and the crowds' moods (maps/game-audio.js).
    hopeFor: function () {
      if (fleet().S <= 0) return null;
      const w = weight();
      return function (id) { return draw(id) >= w; };
    },
    // With no bus out nobody is judged, so no stop has a cue (the meter keeps
    // its last reading; review of #593).
    lateIds: function (stop) { return fleet().A <= 0 ? [] : lateAtStop.get(stop) || []; },
    // A passenger's mood as the share counted them at their last look, which
    // for a rider is the last look before they boarded: "unhappy" if counted
    // late (behind and no longer hoping for a spare bus) at a sample in the
    // WINDOW up to it, else "happy"; null if never looked at
    // (nobody before passenger service starts, or someone who boarded before
    // the next sample). Display only (owner, 2026-12-26: the followed bus's
    // happy and unhappy riders).
    mood: function (id) {
      const s = seen.get(id);
      if (!s || s.stop === null) return null;
      return s.lastLate > s.last - WINDOW ? "unhappy" : "happy";
    },
  };
  window.GoodServiceHappiness = api;

  /* ---- The meter (browser only): one line under the score ----
     "93% passengers happy", "pass at 95%" at the right, over a hairline bar from 0 to
     100 % happy with a flag at the line, a check once the map has passed (owner, 2026-12-21: the full scale,
     and passengers happy rather than late). At the right "keep it up" at or
     over the line until every place has been served on time, then "passed"; the good colour at or over the line, the bad
     colour under it with "pass at 95%". Shown from the moment the map opens
     (owner, 2026-12-23; it used to wait for the first route), neutral until
     someone is judged, which is not before the first bus is out; hidden only on a map without yardsticks. Text first, so
     colour is never the only cue. */
  const PASS_AT = 100 - LINE;
  let meter = null, shownText = null;
  function ensureMeter() {
    if (typeof document === "undefined") return null;
    const score = document.getElementById("scoreChip");
    if (!score || !score.parentNode) return null;
    // The layout shell moves the score into the left HUD after load: follow it.
    if (meter) {
      if (meter.previousSibling !== score) score.parentNode.insertBefore(meter, score.nextSibling);
      return meter;
    }
    meter = document.createElement("div");
    meter.id = "happinessMeter";
    meter.setAttribute("role", "status");
    meter.innerHTML = '<svg class="happiness-icon" viewBox="0 0 16 16" aria-hidden="true"><circle class="happiness-face" cx="8" cy="8" r="7.5"/>' +
      '<rect class="happiness-eye" x="4.6" y="4.6" width="2" height="2"/><rect class="happiness-eye" x="9.4" y="4.6" width="2" height="2"/>' +
      '<path class="happiness-mouth" d=""/></svg><span class="happiness-bar" aria-hidden="true">' +
      '<span class="happiness-fill"></span><span class="happiness-line"><svg viewBox="0 0 11 15"><path class="happiness-goal" d="M0 0H1V15H0ZM1 0L9 3.5L1 7Z"/>' +
      '<path class="happiness-done" d="M1.5 7.5L4.5 10.5L9.5 4.5"/></svg></span></span>';
    meter.querySelector(".happiness-line").style.left = (100 * position(LINE)) + "%";
    score.parentNode.insertBefore(meter, score.nextSibling);
    shownText = null;
    return meter;
  }
  // Whole percent, floored, so 94.6% never reads as the 95% that passes.
  function pct(x) { return String(Math.max(0, Math.floor(x + 1e-9))); }
  // The bar is on a log scale of the unhappy share (owner, 2026-12-22): from
  // all unhappy at the left to FLOOR% or fewer at the right, so the last
  // stretch to the pass line, where a player works, is wide: 10% unhappy is
  // the middle and the line (5%) at about two thirds.
  const FLOOR = 1;
  function position(late) {
    return Math.max(0, Math.min(1, Math.log(Math.max(late, FLOOR) / 100) / Math.log(FLOOR / 100)));
  }
  // Its colour goes from coral at the left to green at the pass line.
  function mix(late) { return Math.round(100 * Math.min(1, position(late) / position(LINE))); }
  api.render = function () {
    const m = ensureMeter();
    if (!m) return;
    const st = api.available() ? api.state() : null;
    // With nobody seen waiting there is no share: the bar stays where the
    // average stands (START on a map just opened).
    const late = st ? (st.share === null ? smoothShare : st.share) : null;
    let spoken = "";
    // Why it holds or eases: no bus out yet, or buses still to place (owner,
    // 2026-12-26).
    const spare = st && !st.passed ? api.spareBuses() : 0, out = fleet().A;
    if (late !== null) {
      const why = st.passed ? "" : out <= 0 ? "no bus out yet, " : spare > 0 ? spare + (spare === 1 ? " bus" : " buses") + " still to place, " : "";
      const head = st.share !== null ? pct(100 - late) + "% passengers happy, " + why :
        why ? why.charAt(0).toUpperCase() + why.slice(1) : "Nobody waiting yet, ";
      spoken = head + (st.passed ? "passed" : late <= LINE + 1e-9 ? "keep it up" : "pass at " + PASS_AT + "%");
    }
    const key = spoken + "|" + (late !== null ? position(late).toFixed(3) : "");
    if (key === shownText) return;
    shownText = key;
    m.hidden = !spoken;
    // No words; the figure is read aloud and in the tooltip. good/bad name
    // which side of the line it is on; the colour itself is mixed.
    m.className = late === null ? "" : st.passed || late <= LINE + 1e-9 ? "good" : "bad";
    m.classList.toggle("passed", !!(st && st.passed));  // the flag at the line becomes a check
    m.setAttribute("aria-label", spoken);
    if (late !== null) {
      m.style.setProperty("--happy-mix", mix(late) + "%");
      m.querySelector(".happiness-fill").style.width = (100 * position(late)) + "%";
      // A face whose mouth goes from a frown at the left of the bar to a
      // smile at the pass line, the way most management games show
      // happiness (owner, 2026-12-22: a speech bubble may not be understood).
      const k = 2.4 * (2 * mix(late) / 100 - 1);
      m.querySelector(".happiness-mouth").setAttribute("d", "M4.2 " + (10.6 - k / 2).toFixed(2) + "L8 " + (10.6 + k / 2).toFixed(2) + "L11.8 " + (10.6 - k / 2).toFixed(2));
    }
    m.title = spoken ? spoken + ". The share of passengers in the last " + WINDOW + " minutes whose trips are on time; " + PASS_AT +
      "% or more, once every place is served on time, passes the map." +
      (spare > 0 ? " Until every bus has a route, some late passengers still hope one will come their way." : "") : "";
  };
  const update = api.update;
  api.update = function () { update(); api.render(); };
})();
