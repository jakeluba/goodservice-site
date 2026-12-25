/* Passenger patience: a small cue at a stop whose waiting passengers have
   waited longer than their timetable promised (RELEASE_PLAN M2, playtest
   item 8; DECISIONS.md 2026-12-12 "Passengers who waited too long").
   On a map with happiness yardsticks it shows the happiness pass's late
   passengers instead (maps/passenger-happiness.js, happinessStates;
   DECISIONS.md 2026-12-20): one cue for "these passengers are unhappy".

   Display only. It reads WAITING_TRAVELERS, the live passenger policies
   (lastFeasibleResult.eventPolicies) and the clock; it writes none of them,
   and nothing in the simulation, scoring or timetables reads what it keeps.
   Its own state (when the network last changed, which stops show the cue)
   lives here, as WALKING_DOTS' does for walking passengers.

   When a passenger is overdue:
     - The bound: the longest wait the current timetable can ever plan at
       that stop for that destination (plannedWaitBound). The plan picks the
       departure with the best wait + onward time; between two departures
       from the stop that choice is fixed, so its wait is longest just after
       a departure, and the bound is the largest of those waits.
     - Overdue: waited at this stop (since arriving there: the trip's start
       at its origin, the transfer's start at a transfer stop, and never
       from before the network last changed) longer than bound + SLACK_MIN.
       A passenger the timetable meant to take has been left behind: a full
       bus, a late or bunched bus, a hold that ran out.
     - Passengers with no plan (no network, or no route to their destination)
       are not counted: the status line and the missing-place badges already
       say that (maps/unserved-place-marks.js).
   A stop shows the cue while it has at least one overdue passenger, and
   keeps it for at least MIN_SHOW_MS of game time, so it never blinks.
   A stop has at most one cue. An overdue passenger calls it by jumping:
   when they become overdue, and again every JUMP_EVERY_MS of game time as a
   reminder. The cue stands over whoever called last and jumps with them,
   and moves at no other time; over another passenger it is another bubble,
   and the one before is gone (latestCaller; owner, DECISIONS.md
   2026-12-24, three entries).
*/
(function(root) {
  "use strict";

  // Minutes beyond the plan's longest wait before a passenger counts as
  // overdue. Measured (diagnostics/measure_passenger_patience.js): on the
  // planner's networks the live buses run up to a few minutes late, and a
  // smaller slack would show the cue on networks the player cannot improve.
  const SLACK_MIN = 3;
  // Once shown, the cue stays this long (game ms, about 1 sim minute), so a
  // stop whose overdue passenger boards just as another one becomes overdue
  // does not flicker.
  const MIN_SHOW_MS = 10720;
  // An overdue passenger jumps (their dot grows and shrinks back, their
  // figure hops) when they become overdue and again this often, in game ms
  // (half a sim minute), to remind us how they feel (owner, bucket list 1:
  // "passengers jump when they want to bring attention"; 2026-12-24: "treat
  // passenger jump as an emotion reminder"). Game time: a paused game does
  // not jump.
  const JUMP_EVERY_MS = 5360;
  // One stop's jumps are at least this far apart, in game ms (an eighth of a
  // sim minute), so each is an event of its own and the cue has time to
  // stand over each jumper. Where more than JUMP_EVERY_MS / JUMP_GAP_MS
  // passengers are overdue, each is reminded less often.
  const JUMP_GAP_MS = 1340;
  // How often the cue is re-evaluated, in game ms (about 3 sim seconds).
  // Waits change slowly; every frame would be wasted work on Level 5 maps.
  const UPDATE_EVERY_MS = 500;

  const EPS = 1e-6;

  function mod60(x) { return ((x % 60) + 60) % 60; }

  // The live routing's tie rule (numericTie in game_with_real_city-8.html,
  // used by bestEventAtStopClock), so the bound follows the departure live
  // passengers actually choose (review of #423). The copy serves Node tests.
  function localTie(a, b) {
    if (a === b) return true;
    const d = a - b;
    if (!(d - d === 0)) return false;
    const scale = Math.max(Math.abs(a), Math.abs(b), 1);
    return Math.abs(d) <= 64 * Number.EPSILON * scale;
  }
  function tie(a, b) {
    return (typeof root.numericTie === "function" ? root.numericTie : localTie)(a, b);
  }

  // The longest wait the policy can plan at `stop` for one destination, in
  // minutes; Infinity when no departure there reaches it.
  // Bounds per policy object: a new timetable brings new policy objects.
  const boundCache = typeof WeakMap === "function" ? new WeakMap() : null;
  function plannedWaitBound(policy, stop) {
    if (boundCache && policy && typeof policy === "object") {
      let byStop = boundCache.get(policy);
      if (!byStop) { byStop = {}; boundCache.set(policy, byStop); }
      if (!(stop in byStop)) byStop[stop] = computeBound(policy, stop);
      return byStop[stop];
    }
    return computeBound(policy, stop);
  }
  function computeBound(policy, stop) {
    if (!policy || !policy.byStop || !policy.events || !policy.values) return Infinity;
    const eids = (policy.byStop[stop] || []).filter(function(eid) { return Number.isFinite(policy.values[eid]); });
    if (!eids.length) return Infinity;
    let bound = 0;
    eids.forEach(function(after) {
      const clock = policy.events[after].phase + EPS;
      let bestCost = Infinity, bestWait = Infinity;
      eids.forEach(function(eid) {
        const wait = mod60(policy.events[eid].phase - clock);
        const cost = wait + policy.values[eid];
        if (cost < bestCost && !tie(cost, bestCost)) { bestCost = cost; bestWait = wait; }
      });
      if (bestWait > bound) bound = bestWait;
    });
    return bound;
  }

  // When this passenger started waiting where they are now: a transfer's
  // start at a transfer stop, else the trip's start (which also covers a
  // walk to another stop of the origin place).
  function waitingSince(t) {
    return Number.isFinite(t.transferSince) ? t.transferSince : t.spawnedAt;
  }

  // Per stop: {waiting, overdue, worstMin} -- worstMin is the largest
  // (wait - bound) among its planned passengers, in minutes. Reads only.
  //   waiting:  {stop: [traveler]}            (WAITING_TRAVELERS)
  //   policies: {destPlace: policy}            (eventPolicies) or null
  //   nowMs, sinceMs: game clock now, and when the network last changed
  //   msPerMin: game ms per sim minute
  //   visible:  optional filter (traveler, nowMs) -> bool
  function stopStates(waiting, policies, nowMs, sinceMs, msPerMin, visible, slack) {
    const out = {};
    const s = Number.isFinite(slack) ? slack : SLACK_MIN;
    const sinceFloor = Number.isFinite(sinceMs) ? sinceMs : -Infinity;
    Object.keys(waiting || {}).forEach(function(stop) {
      const list = waiting[stop] || [];
      let n = 0, overdue = 0, worst = -Infinity;
      let overdueIds = [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (!t) continue;
        if (visible && !visible(t, nowMs)) continue;
        n++;
        // A passenger a dwelling bus has already taken stays in the queue
        // until the boarding animation reveals it; it still holds a place
        // in the queue, but is no longer waiting (review of #423).
        if (t.reserved) continue;
        const policy = policies && policies[t.destPlace];
        if (!policy) continue;
        const bound = plannedWaitBound(policy, stop);
        if (!Number.isFinite(bound)) continue;
        const since = Math.max(waitingSince(t), sinceFloor);
        if (!Number.isFinite(since)) continue;
        const excess = (nowMs - since) / msPerMin - bound;
        if (excess > worst) worst = excess;
        if (excess > s) { overdue++; if (t.id !== undefined && t.id !== null) overdueIds = overdueIds.concat([t.id]); }
      }
      if (n) out[stop] = { waiting: n, overdue: overdue, worstMin: worst, overdueIds: overdueIds };
    });
    return out;
  }

  // Per stop, as stopStates, from the happiness pass's late passengers
  // (happiness.lateIds(stop): late with a planned bus at its last sample).
  function happinessStates(waiting, happiness, nowMs, visible) {
    const out = {};
    Object.keys(waiting || {}).forEach(function(stop) {
      const list = (waiting[stop] || []).filter(function(t) { return t && (!visible || visible(t, nowMs)); });
      if (!list.length) return;
      const here = new Set(list.map(function(t) { return t.id; }));
      const ids = happiness.lateIds(stop).filter(function(id) { return here.has(id); });
      out[stop] = { waiting: list.length, overdue: ids.length, worstMin: NaN, overdueIds: ids };
    });
    return out;
  }

  // The steady display set: a stop joins when it has an overdue passenger and
  // leaves once it has none and has shown for MIN_SHOW_MS. `shown` is
  // {stop: shownSinceMs}; returns the next one (a new object).
  function nextShown(shown, states, nowMs, minShowMs) {
    const keep = Number.isFinite(minShowMs) ? minShowMs : MIN_SHOW_MS;
    const next = {};
    Object.keys(states).forEach(function(stop) {
      if (states[stop].overdue > 0) next[stop] = stop in shown ? shown[stop] : nowMs;
    });
    Object.keys(shown || {}).forEach(function(stop) {
      if (!(stop in next) && nowMs - shown[stop] < keep) next[stop] = shown[stop];
    });
    return next;
  }

  // Who calls a stop's cue, and whom it stands over: the overdue passenger
  // who called last.
  //   last: the state from the last look, or null: {id, at, calls, jumps}.
  //         id: whom the cue stands over (null: nobody in particular);
  //         at: when the stop's last call was (game ms);
  //         calls: {id: gameMs}, each overdue passenger's last call
  //   ids:  the stop's overdue passengers now, in the queue's order
  // A passenger calls on becoming overdue and every everyMs after their last
  // call, and a stop has one call each gapMs at most: first whoever has not
  // called yet (the queue's order), else whoever called longest ago.
  // Returns the same object when nothing changed. A new object with `jumps`
  // set is a call: its `id` jumps now and has the cue. Without `jumps`
  // nobody jumps: the cue's passenger is no longer overdue, and it goes back
  // to the latest caller of those who are. With nobody overdue (a cue held
  // for MIN_SHOW_MS) it stays where it was, and whoever is overdue next
  // calls anew.
  function latestCaller(last, ids, nowMs, everyMs, gapMs) {
    const every = everyMs === undefined ? JUMP_EVERY_MS : everyMs, gap = gapMs === undefined ? JUMP_GAP_MS : gapMs;
    const was = last ? last.calls : {};
    if (!ids || !ids.length) return last && Object.keys(was).length ? { id: last.id, at: last.at, calls: {}, jumps: false } : last || null;
    const calls = {};
    let same = Object.keys(was).length === ids.length, fresh = null, oldest = null;
    ids.forEach(function(k) {
      if (!(k in was)) { same = false; if (fresh === null) fresh = k; return; }
      calls[k] = was[k];
      if (nowMs - was[k] >= every && (oldest === null || was[k] < was[oldest])) oldest = k;
    });
    const caller = last && !(nowMs - last.at >= gap) ? null : fresh !== null ? fresh : oldest;
    if (caller !== null) { calls[caller] = nowMs; return { id: caller, at: nowMs, calls: calls, jumps: true }; }
    if (same) return last;
    let id = last.id;
    if (!(id in calls)) { id = null; ids.forEach(function(k) { if (k in calls && (id === null || calls[k] >= calls[id])) id = k; }); }
    return { id: id, at: last.at, calls: calls, jumps: false };
  }

  const api = { SLACK_MIN: SLACK_MIN, MIN_SHOW_MS: MIN_SHOW_MS, UPDATE_EVERY_MS: UPDATE_EVERY_MS, JUMP_EVERY_MS: JUMP_EVERY_MS, JUMP_GAP_MS: JUMP_GAP_MS, latestCaller: latestCaller,
    plannedWaitBound: plannedWaitBound, waitingSince: waitingSince, stopStates: stopStates, happinessStates: happinessStates, nextShown: nextShown };
  root.GoodServicePatience = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---- The cue on the map (browser only) ----
     One per stop: a small square speech bubble in the bad-state coral, its
     tail pointing at one overdue passenger, with a frowning face in it (the
     happiness meter's, in the guide's sharp geometry). A shape, so
     colour-blind mode needs nothing more. Its side follows the map label
     size (--map-text-user-size), so it matches the labels at every zoom
     (they change only slightly with it) and at phone size. It sits last in #mapDynamicTop, above buses, the
     layover clocks and the map labels, so neither a dwelling bus nor a label
     hides it, and is hidden with the waiting dots
     (PERF.waitingDots). It fades in briefly (not with reduced motion) and
     goes at once.
     It stands over the stop's latest caller (latestCaller), its tail at
     their head (their figure's in the realistic view, their dot's
     otherwise). A call is a jump: the passenger's waiting dot grows to
     JUMP_SCALE and shrinks back, their figure hops, and the cue rides up
     and down with them. It moves at no other time, and never from one
     passenger to another: when another passenger calls, the cue that was
     goes at once and a new one fades in over the caller (owner,
     2026-12-24: "like a different bubble, just causing the other to
     disappear"). The dot's transform attribute, so its position and size
     attributes, which the queue layout and the schematic view own, are
     never touched. The dot's size (drawJumps) and the cue's own way (where)
     are worked out each frame: nothing here is a CSS or Web animation.
     With reduced motion nobody jumps and nothing fades: the cue is simply
     over the passenger who became overdue last. A cue held with nobody
     overdue stays over its last passenger while they wait, else over the
     crowd. */
  if (typeof document === "undefined" || typeof root.addEventListener !== "function") return;
  const NS = "http://www.w3.org/2000/svg";
  root.addEventListener("load", function() {
    // After passenger-stop-layout.js, which lays out the waiting dots it reads.
    setTimeout(function() { setTimeout(function() { setTimeout(install, 0); }, 0); }, 0);
  });

  function install() {
    if (typeof animate !== "function") return;
    const style = document.createElement("style");
    style.textContent =
      "#passengerPatience{pointer-events:none}" +
      "#passengerPatience .patience-bubble{fill:var(--bad,#f06e69);stroke:var(--bg,#111310);stroke-width:1.5px;stroke-linejoin:miter;vector-effect:non-scaling-stroke}" +
      "#passengerPatience .patience-scribble{fill:none;stroke:var(--bg,#111310);stroke-linecap:square;stroke-linejoin:miter}" +
      "#passengerPatience .patience-face{fill:var(--bg,#111310)}";
    document.head.appendChild(style);

    let group = null, shown = {}, states = {}, callers = {}, cues = {}, sides = {}, holderDots = {}, size = 9, lastWallMs = -Infinity;
    const moving = new Set();   // the cues up with a passenger or fading in
    const wallNow = function() { return typeof performance !== "undefined" ? performance.now() : Date.now(); };
    // JUMP_MAX: passengerJumpNow makes at most this many jump, the longest
    // waiting first (the queue's order).
    const JUMP_SCALE = 1.8, JUMP_MS = 420, JUMP_STAGGER_MS = 70, JUMP_MAX = 5, FADE_MS = 250;
    const reducedMotion = function() {
      try { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (_) { return false; }
    };
    function dotsAt(stop) {
      const g = root.__travelerGroup;
      return g && g.querySelectorAll ? Array.from(g.querySelectorAll('circle.waiting-passenger-dot[data-stop-id="' + stop + '"]'))
        .filter(function(d) { return d.getAttribute("display") !== "none"; }) : [];
    }
    function dotOf(stop, id) {
      const want = "id:" + id;
      return dotsAt(stop).find(function(d) { return d.dataset.travelerId === want; }) || null;
    }
    // The dots that jump now: dot -> { at: the wall ms its jump starts,
    // who: its passenger }.
    const jumping = new Map();
    // The CSS ease-out, cubic-bezier(0,0,.58,1).
    function easeOut(t) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (m * m * (1.74 - .74 * m) < t) lo = m; else hi = m; }
      const m = (lo + hi) / 2;
      return m * m * (3 - 2 * m);
    }
    // Each frame: every jumping dot at its size for wall time `wall`, about
    // its own middle: up to JUMP_SCALE in the first 0.35 of the eased way and
    // back. Written as the dot's transform attribute, like the cue (where):
    // as a Web Animation each jumping dot was a compositor layer of its own
    // inside the map's, and so was what is drawn over it (DECISIONS.md
    // 2026-12-24, "A jumping dot is no layer of its own").
    function drawJumps(wall) {
      jumping.forEach(function(j, d) {
        const u = (wall - j.at) / JUMP_MS;
        if (u >= 1 || !d.isConnected || d.dataset.travelerId !== j.who) { d.removeAttribute("transform"); jumping.delete(d); return; }
        if (u <= 0) return;
        const p = easeOut(u), k = p < .35 ? 1 + (JUMP_SCALE - 1) * p / .35 : JUMP_SCALE - (JUMP_SCALE - 1) * (p - .35) / .65;
        const cx = +d.getAttribute("cx") || 0, cy = +d.getAttribute("cy") || 0;
        d.setAttribute("transform", "matrix(" + k.toFixed(3) + " 0 0 " + k.toFixed(3) + " " + (cx * (1 - k)).toFixed(2) + " " + (cy * (1 - k)).toFixed(2) + ")");
      });
    }
    // ids: the passengers who jump, or null for everyone at the stop.
    // Returns how many jump and how far up their tops go, in map units (the
    // cue rides up with its passenger).
    function jump(stop, ids) {
      if (reducedMotion()) return { n: 0, up: 0 };
      let dots = dotsAt(stop);
      if (ids) {
        const want = new Set(ids.map(function(id) { return "id:" + id; }));
        dots = dots.filter(function(d) { return want.has(d.dataset.travelerId); });
      }
      dots.sort(function(a, b) { return Number(a.dataset.waitingIndex || 0) - Number(b.dataset.waitingIndex || 0); });
      dots = dots.slice(0, JUMP_MAX);
      const wall = wallNow();
      dots.forEach(function(d, i) {
        d.removeAttribute("transform");
        jumping.set(d, { at: wall + i * JUMP_STAGGER_MS, who: d.dataset.travelerId });
      });
      let up = dots.length ? (JUMP_SCALE - 1) * (Number(dots[0].getAttribute("r")) || 0) : 0;
      // Where the passengers are drawn as figures, those jump (maps/passenger-figures.js): the dots are hidden there.
      if (typeof root.passengerFiguresJump === "function") try { up = root.passengerFiguresJump(dots, JUMP_MS, JUMP_STAGGER_MS) || up; } catch (_) {}
      root.__passengerJumps = (root.__passengerJumps || 0) + dots.length;
      return { n: dots.length, up: up };
    }
    // For the screenshots and checks: one stop's passengers jump now.
    root.passengerJumpNow = function(stop) { return jump(stop, null).n; };
    // For the checks: the jumping dots drawn as they are `afterMs` from now;
    // returns how many still jump then.
    root.passengerJumpFrame = function(afterMs) { drawJumps(wallNow() + (afterMs || 0)); return jumping.size; };
    let seenResult = undefined, seenSig = null, sinceMs = -Infinity, seenGraph = null;
    const read = function(fn, fallback) { try { return fn(); } catch (_) { return fallback; } };

    // The same filter as the waiting dots: a passenger counts once their dot
    // stands in the queue.
    function visible(t, now) {
      if (!t._visualState) return true;
      if (!t._visualState.released) return false;
      return t._visualState.arrivesAt === undefined || now >= t._visualState.arrivesAt;
    }
    function fontSize() {
      const svg = document.getElementById("mapDynamic");
      const v = svg && svg.style ? parseFloat(svg.style.getPropertyValue("--map-text-user-size")) : NaN;
      return v > 0 ? v : 9;
    }
    // On #mapDynamicTop, with the layover clocks, above the map labels: a
    // label never hides a bubble (2026-12-25).
    function ensureGroup() {
      const dyn = document.getElementById("mapDynamicTop") || document.getElementById("mapDynamic");
      if (!dyn) return null;
      if (!group || group.parentNode !== dyn) {
        group = document.createElementNS(NS, "g");
        group.setAttribute("id", "passengerPatience");
        group.setAttribute("aria-hidden", "true");
        cues = {};
      }
      if (dyn.lastChild !== group) dyn.appendChild(group);  // stay on top
      return group;
    }
    // Where the tail's tip goes for a cue over the stop's waiting crowd as
    // drawn (its dots, in either view): just above the crowd, opening away
    // from the stop, or beside it when the stop is above it, so the cue
    // keeps clear of the stop and its code.
    function crowdAnchor(stop) {
      const dots = dotsAt(stop);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < dots.length; i++) {
        const x = +dots[i].getAttribute("cx"), y = +dots[i].getAttribute("cy"), r = +dots[i].getAttribute("r") || 0;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r);
      }
      const fp = read(function() { return stopFootprintRect(stop); }, null);
      if (!Number.isFinite(y0)) {
        const qp = read(function() { return travelerQueuePoint(stop); }, null);
        if (!qp) return null;
        x0 = x1 = qp.x; y0 = y1 = qp.y;
      }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const dx = fp ? cx - fp.cx : 0, dy = fp ? cy - fp.cy : -1;
      // Crowd below its stop: above it would cover the stop, so beside it,
      // level with its lower edge, opening away from it.
      if (dy > Math.abs(dx)) return { tip: [x1 + size * 0.15, y1], side: 1 };
      return { tip: [cx, y0 - size * 0.15], side: dx < -0.5 ? -1 : 1 };
    }
    // Where it goes for a cue over one passenger: just above their head (their
    // figure's top where they are drawn as one, maps/passenger-figures.js,
    // else their dot's). It opens away from the stop, and a stop's cues all
    // open to the side its first one did. The passenger's dot is kept from
    // one look to the next.
    function holderAnchor(stop, id) {
      const want = "id:" + id;
      let dot = holderDots[stop];
      if (!dot || !dot.isConnected || dot.dataset.travelerId !== want || dot.dataset.stopId !== stop) dot = holderDots[stop] = dotOf(stop, id);
      if (!dot || dot.getAttribute("display") === "none") return null;
      let x = +dot.getAttribute("cx"), top = +dot.getAttribute("cy") - (+dot.getAttribute("r") || 0);
      const head = typeof root.passengerFigureHead === "function" ? read(function() { return root.passengerFigureHead(dot); }, null) : null;
      if (head) { x = head.x; top = head.y; }
      if (!Number.isFinite(x) || !Number.isFinite(top)) return null;
      if (!sides[stop]) {
        const fp = read(function() { return stopFootprintRect(stop); }, null);
        sides[stop] = fp && x - fp.cx < -0.5 ? -1 : 1;
      }
      return { tip: [x, top - size * 0.15], side: sides[stop] };
    }
    function anchorOf(stop) {
      const who = callers[stop];
      return (who && who.id !== null ? holderAnchor(stop, who.id) : null) || crowdAnchor(stop);
    }
    // The cue's shapes, the tail's tip at the origin: a square bubble
    // opening to side s, with a straight tail down to the tip at its near
    // edge.
    function shapes(into, s) {
      const f = function(n) { return n.toFixed(2); };
      const w = size * 1.5, h = size * 1.1, tail = size * 0.4, y1 = -tail, y0 = y1 - h;
      while (into.firstChild) into.firstChild.remove();
      const body = document.createElementNS(NS, "path");
      body.setAttribute("class", "patience-bubble");
      body.setAttribute("d", "M0 0V" + f(y0) + "H" + f(s * w) + "V" + f(y1) + "H" + f(s * tail) + "Z");
      into.appendChild(body);
      // A frowning face, as on the happiness meter (owner, 2026-12-22: clearer
      // than the zigzag it replaced): square eyes and a three-point mouth.
      const x0 = Math.min(0, s * w), cx = x0 + w / 2, e = size * 0.2;
      const face = document.createElementNS(NS, "path");
      face.setAttribute("class", "patience-face");
      face.setAttribute("d", "M" + f(cx - w * 0.22 - e / 2) + " " + f(y0 + h * 0.24) + "h" + f(e) + "v" + f(e) + "h" + f(-e) + "Z" +
        "M" + f(cx + w * 0.22 - e / 2) + " " + f(y0 + h * 0.24) + "h" + f(e) + "v" + f(e) + "h" + f(-e) + "Z");
      into.appendChild(face);
      const mouth = document.createElementNS(NS, "path");
      mouth.setAttribute("class", "patience-scribble");
      mouth.setAttribute("stroke-width", f(size * 0.14));
      mouth.setAttribute("d", "M" + f(cx - w * 0.27) + " " + f(y0 + h * 0.8) + "L" + f(cx) + " " + f(y0 + h * 0.6) + "L" + f(cx + w * 0.27) + " " + f(y0 + h * 0.8));
      into.appendChild(mouth);
    }
    // Puts a stop's cue at anchor `a`: made if the stop has none, its shapes
    // drawn again only for a new label size or side. A cue that only moved
    // (the queue, the zoom) is not faded in again.
    function place(g, stop, a) {
      let c = cues[stop];
      if (!c || !c.el.isConnected) {
        const el = document.createElementNS(NS, "g");
        el.setAttribute("class", "patience-cue");
        el.setAttribute("data-stop", stop);
        g.appendChild(el);
        c = cues[stop] = { el: el, size: NaN, side: 0, x: NaN, y: NaN, rideAt: null, rideUp: 0, fadeAt: reducedMotion() ? null : wallNow() };
        if (c.fadeAt !== null) moving.add(c);
      }
      if (c.size !== size || c.side !== a.side) { c.size = size; c.side = a.side; shapes(c.el, a.side); }
      const x = Math.round(a.tip[0] * 10) / 10, y = Math.round(a.tip[1] * 10) / 10;
      if (x === c.x && y === c.y) return;
      c.x = x; c.y = y;
      draw(c, wallNow());
    }
    // A cue is drawn at its passenger, and up with them while they jump.
    // Worked out here each frame and written as attributes, the fade-in
    // too, not left to a CSS or Web animation: an animated transform or
    // opacity makes the cue a compositor layer of its own inside the map's
    // (DECISIONS.md 2026-12-14, third phone test).
    function draw(c, wall) {
      let y = c.y;
      if (c.rideAt !== null) {
        const u = (wall - c.rideAt) / JUMP_MS;
        if (u >= 1) c.rideAt = null;
        else if (u > 0) y -= c.rideUp * Math.sin(Math.PI * u);
      }
      c.el.setAttribute("transform", "translate(" + c.x.toFixed(2) + " " + y.toFixed(2) + ")");
      if (c.fadeAt !== null) {
        const u = (wall - c.fadeAt) / FADE_MS;
        if (u >= 1) { c.fadeAt = null; c.el.removeAttribute("opacity"); }
        else c.el.setAttribute("opacity", Math.max(0, u).toFixed(2));
      }
      if (c.rideAt === null && c.fadeAt === null) moving.delete(c);
    }
    function drop(stop) {
      if (cues[stop]) { cues[stop].el.remove(); moving.delete(cues[stop]); delete cues[stop]; }
    }

    // Every UPDATE_EVERY_MS: which stops show the cue, who calls it, and
    // each cue where its passenger now stands.
    function evaluate(g, now) {
      const graph = read(function() { return GRAPH; }, null);
      if (graph !== seenGraph) { seenGraph = graph; shown = {}; callers = {}; sides = {}; holderDots = {}; seenSig = null; sinceMs = now; }
      const result = read(function() { return lastFeasibleResult; }, null);
      if (result !== seenResult) {
        seenResult = result;
        // Waits count from the last change of routes or buses, not from a
        // re-optimised timetable of the same network.
        const sig = read(function() { return activeNetworkSignature(routes.filter(function(r) { return r.buses > 0; })); }, null);
        if (sig !== seenSig) { seenSig = sig; sinceMs = now; shown = {}; callers = {}; sides = {}; }
      }
      const dotsOn = read(function() { return PERF.waitingDots !== false; }, true);
      states = {};
      const happiness = root.GoodServiceHappiness && read(function() { return root.GoodServiceHappiness.available(); }, false) ? root.GoodServiceHappiness : null;
      if (dotsOn && happiness) {
        // On a map with yardsticks the cue shows the happiness pass's late
        // passengers (maps/passenger-happiness.js; DECISIONS.md 2026-12-20).
        states = happinessStates(read(function() { return WAITING_TRAVELERS; }, {}), happiness, now, visible);
      } else if (dotsOn && result && result.eventPolicies && Number.isFinite(now)) {
        states = stopStates(read(function() { return WAITING_TRAVELERS; }, {}), result.eventPolicies, now, sinceMs,
          read(function() { return PAD_SECONDS_PER_MIN; }, 10.72) * 1000, visible);
      }
      shown = dotsOn ? nextShown(shown, states, now) : {};
      size = fontSize();
      Object.keys(cues).forEach(function(stop) { if (!(stop in shown)) drop(stop); });
      Object.keys(callers).forEach(function(stop) { if (!(stop in shown)) { delete callers[stop]; delete sides[stop]; delete holderDots[stop]; } });
      // With reduced motion nobody jumps, so nobody reminds: only who becomes overdue calls.
      const every = reducedMotion() ? Infinity : undefined;
      Object.keys(shown).forEach(function(stop) {
        const st = states[stop], was = callers[stop] || null, who = latestCaller(was, st ? st.overdueIds : null, now, every);
        if (who) callers[stop] = who;
        const a = anchorOf(stop);
        if (!a) { drop(stop); return; }
        // Over another passenger it is another cue: the one that was goes, and a new one fades in.
        if (was && who && was.id !== who.id) drop(stop);
        place(g, stop, a);
        const c = cues[stop];
        if (!who) return;
        c.el.setAttribute("data-holder", who.id === null ? "" : String(who.id));
        if (who === was || !who.jumps) return;
        // A call: the passenger jumps, and the cue rides up with them.
        c.el.setAttribute("data-called", String(who.at));
        const j = jump(stop, [who.id]);
        if (j.n && j.up > 0) { c.rideAt = wallNow(); c.rideUp = j.up; moving.add(c); }
      });
    }

    // Each frame. Between two looks a frame costs one comparison, and the
    // drawing of the cues that are moving.
    function update() {
      const wall = wallNow();
      if (wall - lastWallMs >= UPDATE_EVERY_MS) {
        lastWallMs = wall;
        cost.updates++;
        const g = ensureGroup();
        if (!g) return;
        evaluate(g, read(function() { return gameClockMs(); }, NaN));
      }
      if (moving.size) moving.forEach(function(c) { if (c.el.isConnected) draw(c, wall); else moving.delete(c); });
      if (jumping.size) drawJumps(wall);
    }

    // Time spent in the cue, for tools/check-passenger-patience.cjs PERF=1.
    const cost = { ms: 0, calls: 0, updates: 0 };
    root.passengerPatienceCost = function() { return { ms: cost.ms, calls: cost.calls, updates: cost.updates }; };
    const originalAnimate = animate;
    animate = function() {
      const out = originalAnimate.apply(this, arguments);
      const t0 = typeof performance !== "undefined" ? performance.now() : 0;
      try { update(); } catch (_) {}
      if (t0) cost.ms += performance.now() - t0, cost.calls++;
      return out;
    };
    root.passengerPatienceShown = function() { return Object.keys(shown).sort(); };
    // For the checks: the passenger each shown stop's cue stands over.
    root.passengerPatienceHolders = function() { const o = {}; Object.keys(callers).forEach(function(stop) { o[stop] = callers[stop].id; }); return o; };
  }
})(typeof window !== "undefined" ? window : this);
