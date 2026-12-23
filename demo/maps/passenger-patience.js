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
  // While a stop shows the cue, its overdue passengers jump (their dot grows
  // and shrinks back) when it appears and again this often, in game ms
  // (half a sim minute; owner, bucket list 1: "passengers jump when they
  // want to bring attention"). Game time: a paused game does not jump.
  const JUMP_EVERY_MS = 5360;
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

  // Which shown stops jump now: those with an overdue passenger whose last
  // jump (lastJump: {stop: gameMs}) is JUMP_EVERY_MS old or which have not
  // jumped yet. Returns {due: [stop], next: lastJump for the shown stops}.
  function jumpsDue(lastJump, shown, states, nowMs, everyMs) {
    const every = Number.isFinite(everyMs) ? everyMs : JUMP_EVERY_MS;
    let due = [];
    const next = {};
    Object.keys(shown || {}).forEach(function(stop) {
      const last = lastJump && stop in lastJump ? lastJump[stop] : null;
      const overdue = states[stop] && states[stop].overdue > 0;
      if (overdue && (last === null || nowMs - last >= every)) { due = due.concat([stop]); next[stop] = nowMs; }
      else if (last !== null) next[stop] = last;
    });
    return { due: due.sort(), next: next };
  }

  const api = { SLACK_MIN: SLACK_MIN, MIN_SHOW_MS: MIN_SHOW_MS, UPDATE_EVERY_MS: UPDATE_EVERY_MS, JUMP_EVERY_MS: JUMP_EVERY_MS, jumpsDue: jumpsDue,
    plannedWaitBound: plannedWaitBound, waitingSince: waitingSince, stopStates: stopStates, happinessStates: happinessStates, nextShown: nextShown };
  root.GoodServicePatience = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---- The cue on the map (browser only) ----
     One per stop: a small square speech bubble in the bad-state coral, its
     tail pointing at the stop's queue, with a dark zigzag in it (Railbound's
     frustration scribble, drawn in the guide's sharp geometry). A shape, so
     colour-blind mode needs nothing more. Its side follows the map label
     size (--map-text-user-size), so it matches the labels at every zoom
     (they change only slightly with it) and at phone size. It sits at the top of #mapDynamic, above buses, so a
     dwelling bus never hides it, and is hidden with the waiting dots
     (PERF.waitingDots). It fades in briefly (not with reduced motion) and
     goes at once.
     The overdue passengers themselves jump (jumpsDue): their waiting dots
     grow to JUMP_SCALE and shrink back, a few at a time and a little apart, when the cue
     appears and every JUMP_EVERY_MS of game time while it stays. A CSS
     transform on the dot (Web Animations), so the dot's position and size
     attributes, which the queue layout and the schematic view own, are
     never touched. Not with reduced motion: the bubble says it alone. */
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
      "#passengerPatience .patience-face{fill:var(--bg,#111310)}" +
      "#passengerPatience .patience-cue{animation:patience-in .25s ease-out}" +
      "#mapDynamic circle.waiting-passenger-dot{transform-box:fill-box;transform-origin:center}" +
      "@keyframes patience-in{from{opacity:0}to{opacity:1}}" +
      "@media (prefers-reduced-motion:reduce){#passengerPatience .patience-cue{animation:none}}";
    document.head.appendChild(style);

    let group = null, shown = {}, drawnKey = "", lastWallMs = -Infinity, lastJump = {};
    // At most JUMP_MAX dots jump at once, the longest waiting first (the
    // queue's order): a whole crowd jumping reads as one blob.
    const JUMP_SCALE = 1.8, JUMP_MS = 420, JUMP_STAGGER_MS = 70, JUMP_MAX = 5;
    const reducedMotion = function() {
      try { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (_) { return false; }
    };
    // ids: the overdue passengers' ids, or null for everyone at the stop.
    function jump(stop, ids) {
      const g = root.__travelerGroup;
      if (!g || !g.querySelectorAll || reducedMotion()) return 0;
      let dots = Array.from(g.querySelectorAll('circle.waiting-passenger-dot[data-stop-id="' + stop + '"]'))
        .filter(function(d) { return d.getAttribute("display") !== "none" && typeof d.animate === "function"; });
      if (ids && ids.length) {
        const want = new Set(ids.map(function(id) { return "id:" + id; }));
        const mine = dots.filter(function(d) { return want.has(d.dataset.travelerId); });
        if (mine.length) dots = mine;
      }
      dots.sort(function(a, b) { return Number(a.dataset.waitingIndex || 0) - Number(b.dataset.waitingIndex || 0); });
      dots = dots.slice(0, JUMP_MAX);
      dots.forEach(function(d, i) {
        d.animate([{ transform: "scale(1)" }, { transform: "scale(" + JUMP_SCALE + ")", offset: .35 }, { transform: "scale(1)" }],
          { duration: JUMP_MS, delay: i * JUMP_STAGGER_MS, easing: "ease-out" });
      });
      // Where the passengers are drawn as figures, those jump (maps/passenger-figures.js): the dots are hidden there.
      if (typeof root.passengerFiguresJump === "function") try { root.passengerFiguresJump(dots, JUMP_MS, JUMP_STAGGER_MS); } catch (_) {}
      root.__passengerJumps = (root.__passengerJumps || 0) + dots.length;
      return dots.length;
    }
    // For the screenshots and checks: one stop's passengers jump now.
    root.passengerJumpNow = function(stop) { return jump(stop, null); };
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
    function ensureGroup() {
      const dyn = document.getElementById("mapDynamic");
      if (!dyn) return null;
      if (!group || group.parentNode !== dyn) {
        group = document.createElementNS(NS, "g");
        group.setAttribute("id", "passengerPatience");
        group.setAttribute("aria-hidden", "true");
        drawnKey = "";
      }
      if (dyn.lastChild !== group) dyn.appendChild(group);  // stay on top
      return group;
    }
    // Where the tail's tip goes, from the stop's waiting crowd as drawn (its
    // dots, in either view): just above the crowd, opening away from the
    // stop, or beside it when the stop is above it, so the cue keeps clear
    // of the stop and its code.
    function anchor(stop, size) {
      const g = root.__travelerGroup;
      const dots = g && g.querySelectorAll ? g.querySelectorAll('circle[data-stop-id="' + stop + '"]') : [];
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < dots.length; i++) {
        if (dots[i].getAttribute("display") === "none") continue;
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
    // Positions per stop, kept until its waiting count, the view or the
    // label size changes: reading the dots costs more than the rest.
    let anchorCache = {};
    function anchorFor(stop, count, size) {
      const wrap = document.getElementById("mapWrap");
      const k = count + "|" + !!(wrap && wrap.classList.contains("schematic-mode")) + "|" + size.toFixed(2);
      const c = anchorCache[stop];
      if (c && c.k === k) return c.a;
      const a = anchor(stop, size);
      anchorCache[stop] = { k: k, a: a };
      return a;
    }
    function cue(g, a, size) {
      const f = function(n) { return n.toFixed(2); };
      const w = size * 1.5, h = size * 1.1, tail = size * 0.4, s = a.side;
      const tx = a.tip[0], ty = a.tip[1], y1 = ty - tail, y0 = y1 - h;
      const el = document.createElementNS(NS, "g");
      el.setAttribute("class", "patience-cue");
      const body = document.createElementNS(NS, "path");
      body.setAttribute("class", "patience-bubble");
      // Square bubble opening to side s, with a straight tail down to the tip
      // at its near edge.
      body.setAttribute("d", "M" + f(tx) + " " + f(ty) + "V" + f(y0) + "H" + f(tx + s * w) + "V" + f(y1) + "H" + f(tx + s * tail) + "Z");
      el.appendChild(body);
      // A frowning face, as on the happiness meter (owner, 2026-12-22: clearer
      // than the zigzag it replaced): square eyes and a three-point mouth.
      const x0 = Math.min(tx, tx + s * w), cx = x0 + w / 2, e = size * 0.2;
      const face = document.createElementNS(NS, "path");
      face.setAttribute("class", "patience-face");
      face.setAttribute("d", "M" + f(cx - w * 0.22 - e / 2) + " " + f(y0 + h * 0.24) + "h" + f(e) + "v" + f(e) + "h" + f(-e) + "Z" +
        "M" + f(cx + w * 0.22 - e / 2) + " " + f(y0 + h * 0.24) + "h" + f(e) + "v" + f(e) + "h" + f(-e) + "Z");
      el.appendChild(face);
      const mouth = document.createElementNS(NS, "path");
      mouth.setAttribute("class", "patience-scribble");
      mouth.setAttribute("stroke-width", f(size * 0.14));
      mouth.setAttribute("d", "M" + f(cx - w * 0.27) + " " + f(y0 + h * 0.8) + "L" + f(cx) + " " + f(y0 + h * 0.6) + "L" + f(cx + w * 0.27) + " " + f(y0 + h * 0.8));
      el.appendChild(mouth);
      g.appendChild(el);
    }

    function update() {
      const wall = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (wall - lastWallMs < UPDATE_EVERY_MS) return;
      lastWallMs = wall;
      cost.updates++;
      const g = ensureGroup();
      if (!g) return;
      const now = read(function() { return gameClockMs(); }, NaN);
      const graph = read(function() { return GRAPH; }, null);
      if (graph !== seenGraph) { seenGraph = graph; shown = {}; lastJump = {}; seenSig = null; sinceMs = now; anchorCache = {}; }
      const result = read(function() { return lastFeasibleResult; }, null);
      if (result !== seenResult) {
        seenResult = result;
        // Waits count from the last change of routes or buses, not from a
        // re-optimised timetable of the same network.
        const sig = read(function() { return activeNetworkSignature(routes.filter(function(r) { return r.buses > 0; })); }, null);
        if (sig !== seenSig) { seenSig = sig; sinceMs = now; shown = {}; lastJump = {}; }
      }
      const dotsOn = read(function() { return PERF.waitingDots !== false; }, true);
      let states = {};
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
      const jumps = jumpsDue(lastJump, shown, states, now);
      lastJump = jumps.next;
      jumps.due.forEach(function(stop) { jump(stop, states[stop].overdueIds); });
      const size = fontSize();
      const items = Object.keys(shown).sort().map(function(stop) {
        const a = anchorFor(stop, states[stop] ? states[stop].waiting : 0, size);
        return a ? { stop: stop, a: a } : null;
      }).filter(Boolean);
      const key = size.toFixed(2) + ";" + items.map(function(it) { return it.stop + "@" + it.a.tip[0].toFixed(1) + "," + it.a.tip[1].toFixed(1) + "," + it.a.side; }).join(";");
      if (key === drawnKey) return;
      drawnKey = key;
      // Rebuild only what changed; a cue that only moved or resized (zoom,
      // a growing queue) is redrawn without fading in again.
      const existing = {}, hadStop = {};
      Array.from(g.childNodes).forEach(function(n) {
        existing[n.getAttribute("data-k")] = n;
        hadStop[n.getAttribute("data-stop")] = true;
      });
      const keep = new Set();
      items.forEach(function(it) {
        const k = it.stop + "@" + it.a.tip[0].toFixed(1) + "," + it.a.tip[1].toFixed(1) + "," + it.a.side + "@" + size.toFixed(2);
        keep.add(k);
        if (existing[k]) return;
        cue(g, it.a, size);
        const el = g.lastChild;
        el.setAttribute("data-stop", it.stop);
        el.setAttribute("data-k", k);
        if (hadStop[it.stop]) el.style.animation = "none";
      });
      Object.keys(existing).forEach(function(k) { if (!keep.has(k)) existing[k].remove(); });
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
  }
})(typeof window !== "undefined" ? window : this);
