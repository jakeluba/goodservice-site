/* First-run tips for Levels 1-2 (RELEASE_PLAN.md, M1; DECISIONS.md, "Early
   playtest: Adjust", "First-run tutorial", "Tips that teach by doing").

   Built on the research in docs/research/TUTORIAL_RESEARCH.md:
   - at most eight words in a tip's headline (George Fan's rule), with an
     optional quieter detail line of at most twelve (owner, 2026-12-29);
   - adaptive: guidance appears only after the player has paused; mistakes
     and results appear at once; a player who is doing well sees little;
   - what gives the solution away comes only when asked for: short of the
     planner's best, the score tip has a "Hint" button (owner, 2026-12-17);
   - every tip points at its target on the map or the control it needs, with
     a flat gold marker; a target off the screen gets an arrow at the edge,
     and the tip asks for the map to be dragged there first;
   - a rule is taught when it is needed ("one stop per place" only when a
     second stop of a visited place is tapped);
   - worded in the game's own terms ("Main is waiting for a bus");
   - never called a tutorial; × folds one tip into a "Tip" tab.

   Read-only: it never changes routes, buses, scoring or the simulation.
   Turning the tips off in Settings, or finishing the tips' last map (2003), is remembered;
   ?tutorial=1 or the Settings switch (Tips: on) shows them again.
   step() is a pure function of a state snapshot (regression_tutorial_steps.js). */
(function() {
  "use strict";

  const STORE_KEY = "goodService.tutorial.v1";
  const LAST_LEVEL = 1;  // stages 0 and 1: Level 1, then the two-bus maps up to 2003 (courseTips)
  // How long the player may pause before a guidance tip appears.
  const STALL_MS = { start: 2500, bus: 3000, drawing: 6000, finish: 6000 };
  const ONE_PLACE_MS = 5000;
  const CLOSE_CHECK_MS = 1500;  // the tips' budget for proving a loop can still close

  // ---- the steps: a pure function of the state ------------------------------
  function covered(places, routeList) {
    const stops = new Set();
    routeList.forEach(function(r) { r.stops.forEach(function(s) { stops.add(s); }); });
    return Object.keys(places).filter(function(p) {
      return places[p].some(function(s) { return stops.has(s); });
    });
  }
  function missingFrom(places, routeList) {
    const have = new Set(covered(places, routeList));
    return Object.keys(places).sort().filter(function(p) { return !have.has(p); });
  }
  // Groups of routes that share a place, where passengers can change buses
  // (a transfer may use any stop of the same place).
  function meetingGroups(places, routeList) {
    const placeOf = {};
    Object.keys(places).forEach(function(p) { places[p].forEach(function(st) { placeOf[st] = p; }); });
    const groups = [];
    routeList.forEach(function(r) {
      const mine = new Set(r.stops.map(function(st) { return placeOf[st]; }).filter(Boolean));
      const joined = groups.filter(function(g) { return g.places.some(function(p) { return mine.has(p); }); });
      const merged = { routes: [r.number], places: Array.from(mine) };
      joined.forEach(function(g) {
        merged.routes = merged.routes.concat(g.routes);
        g.places.forEach(function(p) { if (merged.places.indexOf(p) < 0) merged.places.push(p); });
        groups.splice(groups.indexOf(g), 1);
      });
      groups.push(merged);
    });
    return groups;
  }
  // A drag suggestion (s.drag, from the page's own drag search; review of the
  // drag aiming, #346): { ok: true, route, from: [tileA, tileB], to: stopTile }
  // when a drag of that route's line, grabbed between tileA and tileB and
  // dropped on the stop, serves it and keeps every place the route served;
  // { ok: false, route } when no drag tried does; undefined when not known
  // (the step tests). `ask` is what the page should search for.
  function dragKnown(s, ask) {
    return s.drag && s.drag.route === ask.route && s.drag.key === ask.places.join(",") ? s.drag : undefined;
  }
  function dragTarget(d) { return { tiles: [d.to], arrow: { from: d.from, to: d.to } }; }
  // Stuck while drawing: the way out is a stop on the line that a tap really
  // cuts back to (s.cutStops, from the page's own tap choice), or ×. A tap on
  // a stop of the line can extend to the other side of the street instead
  // (DECISIONS.md, "Either lane of a drawn street"), so only those marked are
  // offered (owner, 2026-11-24).
  function stuckTip(s, text) {
    const tiles = s.cutStops || [];
    return tiles.length
      ? { id: "stuck", text: text, detail: "Tap a marked stop to go back, or \u00d7 to start again.", when: "now", target: { tiles: tiles } }
      : { id: "stuck", text: text, detail: "Tap \u00d7 to start again.", when: "now" };
  }
  function stopTilesOf(s, place) {
    return (s.places[place] || []).map(function(st) { return s.stopTiles && s.stopTiles[st]; }).filter(Boolean);
  }

  // s: {level, drawing, drawingFrom, drawingStart, draftEnd, visitedPlaces,
  //     drawingStuck, routes:[{number, buses, stops}], places, stopTiles,
  //     suggestStart, budget, freeBuses, returningBuses,
  //     cutStops (stops on the draft a tap cuts back to, latest first),
  //     reachable (a stop a tap reaches; null: none), reachUnknown (the
  //     search gave up, so null means unknown),
  //     levelComplete, levelPassed (passed short of the planner's best),
  //     happiness (the happiness meter shows), lastLevel, lastInLevel (the level's last map),
  //     firstInLevel (its first), entry
  //     (the course position; level is the course level), scored: {value, par} | null,
  //     gap (scoreGap), scoreStage (0-2), redo / busTo (a fix under way),
  //     blocked: {reason, fromPlace, toPlace, text} | null,
  //     lost: {place, route} | null, allStopsVisible, touch, onePlace, placeName(p),
  //     placesNamed}
  // Returns {id, text (<= 8 words), detail?, when: "now" | "stall",
  //          target?: {tiles} | {control: "plus"|"minus"|"next"|"score"|"happiness", route?},
  //          away?: the headline while none of the target's tiles is on the
  //          screen (offScreen), for a tip that asks for a tap there,
  //          ask?: the label of the button that asks for the next stage of
  //          the score tip's help}.
  // What passes a map (owner, 2026-12-29: explain the goal):
  // the meter has no words of its own.
  const HAPPY_GOAL = "To pass, keep passengers happy until the bar reaches the flag.";
  function step(s) {
    if (s.level > LAST_LEVEL) return null;
    const name = s.placeName || function(p) { return p; };
    // A name stands alone ("Main is waiting"); a bare letter takes its noun
    // ("Place C is waiting").
    const Place = s.placesNamed ? "" : "Place ", place = s.placesNamed ? "" : "place ";
    const seeAll = s.allStopsVisible === false ? "Drag the map to see every stop." : null;
    if (s.levelComplete) {
      // A level has several maps (maps/course.js): the tips end on their
      // stage 1's last map (2003); until then Next goes to the level's next
      // map or the next level. lastInLevel undefined (the step tests): a
      // stage of one map.
      const lastInLevel = s.lastInLevel !== false;
      // A match passes once the passengers are happy (owner, 2026-12-23).
      if (s.happiness && !s.levelPassed) {
        return { id: "matchWait", text: "You matched the planner's best!", detail: HAPPY_GOAL,
          when: "now", target: { control: "happiness" } };
      }
      return (s.level === LAST_LEVEL && lastInLevel) || s.lastLevel
        ? { id: "finished", text: "You matched the planner's best!", detail: "That's the game. Good luck!", when: "now", target: { control: "next" }, finish: true }
        : { id: "complete", text: "You matched the planner's best!", detail: (lastInLevel ? "Tap Next Level →." : "Tap Next map →."), when: "now", target: { control: "next" } };
    }
    // Passed without matching the planner (happy passengers: DECISIONS.md
    // 2026-12-20): say so, and that the next map is open.
    // After a pause the score help still leads to the planner's best.
    if (s.levelPassed && !s.drawing && !(s.gap && s.scoreStage > 0)) {
      return { id: "passed", text: "Map passed! The next map is open.",
        detail: "Or keep going to match the planner's best.", when: "now", target: { control: "next" } };
    }
    if (s.drawing) {
      const from = s.drawingFrom || "the start";
      // drawingStuck: a close was refused. home "none": the tips' own closing
      // search found no legal drive home, so "tap the start" would be refused.
      if (s.drawingStuck || s.home === "none") {
        return stuckTip(s, "No way back to " + from + " from here.");
      }
      if (s.onePlace) {
        return { id: "onePlace", text: "One stop per place is enough.", when: "now" };
      }
      // Following the planner's route (s.guide, from the page's own tap
      // search): its next stop, or a street to tap first when a tap on that
      // stop would snap to the other side, or the start when the drive home
      // is the planner's. Every marked tap does what the tip says.
      if (s.guide && s.guide.kind === "close") {
        return { id: "finish", text: "Tap " + from + " again to finish.", away: "Drag the map back to " + from + ".", when: "stall", target: { tiles: [s.drawingStart] } };
      }
      if (s.guide && s.guide.kind === "road") {
        return { id: "waypoint", text: "Tap the marked street first.", away: "Drag the map to the next street.", detail: "From there a bus can reach the next stop.",
          when: "stall", target: { tiles: [s.guide.tile] } };
      }
      if (s.guide && s.guide.kind === "stop") {
        return { id: "drawing", text: "Now tap a stop at another place.", away: "Drag the map to the next stop.", detail: seeAll, when: "stall", target: { tiles: [s.guide.tile] } };
      }
      // Places other routes already serve need not be on this draft (review
      // of #338). With more than one bus, any draft of two places or more may
      // close: Level 2 suggests two routes that meet.
      const visited = s.visitedPlaces || [];
      const served = covered(s.places, s.routes);
      const notHere = Object.keys(s.places).filter(function(p) { return visited.indexOf(p) < 0; });
      const unvisited = notHere.filter(function(p) { return served.indexOf(p) < 0; });
      const closable = !!s.drawingStart && visited.length >= 2;
      // Closing now would copy an existing route, which the tap refuses
      // (review of #342).
      if (closable && !unvisited.length && s.duplicateClose) {
        return { id: "duplicate", text: (s.duplicateClose === true ? "Another route" : "Route " + s.duplicateClose) + " already runs this loop.",
          detail: "Change this one, or tap × to start again.", when: "now" };
      }
      // s.home (the page's closing search): only a found drive home marks the
      // start. Unknown (the search gave up) neither marks it nor promises it.
      // No information at all (the step tests) counts as found.
      const homeOk = s.home === undefined || s.home === "ok";
      if (closable && !unvisited.length) {
        // Unknown (the search gave up): no instruction the tap might refuse
        // (third review of #342), just the honest next try.
        if (!homeOk) {
          return { id: "finish", text: "Try tapping " + from + " to finish.", detail: "The way back couldn't be checked here.", when: "stall", target: null };
        }
        return { id: "finish", text: "Tap " + from + " again to finish.", away: "Drag the map back to " + from + ".", when: "stall", target: { tiles: [s.drawingStart] } };
      }
      // Off the planner's route: the stop a tap would really reach soonest
      // (s.reachable, from the page's tap search; null when none). Without
      // that information (the step tests), the nearest stop on the grid.
      let best = null, bestD = Infinity;
      if (s.reachable !== undefined) best = s.reachable;
      else (unvisited.length ? unvisited : notHere).forEach(function(p) {
        stopTilesOf(s, p).forEach(function(t) {
          const d = s.draftEnd ? Math.abs(t[0] - s.draftEnd[0]) + Math.abs(t[1] - s.draftEnd[1]) : 0;
          if (d < bestD) { bestD = d; best = t; }
        });
      });
      if (closable && s.budget > 1 && homeOk && !s.duplicateClose) {
        return { id: "finish", text: "Tap " + from + " to finish, or add a place.", away: "Drag the map back to " + from + ".", detail: seeAll, when: "stall",
          target: { tiles: [s.drawingStart].concat(best ? [best] : []) } };
      }
      // No tap reaches a stop of a place still to visit (the search said so,
      // not a capped search): asking for one would leave the player with
      // nothing to do (tips-only player, 2026-11-23, map 1003).
      if (!best && s.reachable === null && !s.reachUnknown) {
        return stuckTip(s, "No stop can be reached from here.");
      }
      return { id: "drawing", text: "Now tap a stop at another place.", away: "Drag the map to the next stop.", detail: seeAll, when: "stall", target: best ? { tiles: [best] } : null };
    }
    // The score tip's fix is under way: deleting a route takes several taps
    // (− for each bus, then × twice), and the tip stays on it meanwhile, not
    // on "give it a bus" when its first bus comes off.
    if (s.redo) {
      const r = s.routes.find(function(x) { return x.number === s.redo; });
      if (r) {
        return { id: "redo", text: "Keep going: delete route " + r.number + ".",
          detail: r.buses > 0 ? "Tap \u2212 until its buses are off, then \u00d7 twice." : "Tap \u00d7 twice.", when: "now",
          target: { control: "minus", route: r.number } };
      }
    }
    if (!s.routes.length) {
      if (s.level === 0) {
        return { id: "start", text: "Tap a stop to start a route.", away: "Drag the map to a stop.", detail: seeAll, when: "stall", target: s.suggestStart ? { tiles: [s.suggestStart] } : null };
      }
      const n = Object.keys(s.places).length;
      // "this time" marks the change from the level before, so only on a
      // level's first map (playtest of 2026-12-15: the second two-bus map
      // opened with the same words as the first).
      return { id: "start", text: n + " places, " + s.budget + " buses" + (s.firstInLevel === false ? "." : " this time."),
        detail: "Use one route, or two that meet at a place.", when: "now",
        target: s.suggestStart ? { tiles: [s.suggestStart] } : null };
    }
    const unlinked = missingFrom(s.places, s.routes);
    if (unlinked.length) {
      const names = unlinked.map(name);
      const text = names.length === 1 ? Place + names[0] + " is waiting for a bus." : names.length + " places are waiting for a bus.";
      const lost = s.lost && unlinked.indexOf(s.lost.place) >= 0 ? "Your last change took route " + s.lost.route + " off " + place + name(s.lost.place) + "." : "";
      const them = names.length === 1 ? "it" : "them";
      const single = s.budget === 1 && s.routes.length === 1;
      const ask = { route: (s.routes.find(function(r) { return r.buses > 0; }) || s.routes[0]).number, places: [unlinked[0]] };
      // The score tip has already sent the player back to redraw a route on
      // this map, the route to drag is one of the planner's, and the planner
      // has a route still to draw: dragging again would reshape it into the
      // route the score tip asks to draw again, and following the tips went
      // round for ever (map 2003 since scoring 18). Draw the next route from
      // the planner's stop instead (DECISIONS.md 2026-12-13).
      const keepPlanned = !single && !!s.redrawAsked && !!s.plannedPaths && s.plannedPaths.length > s.routes.length &&
        s.routes.some(function(r) { return r.number === ask.route && s.plannedPaths.indexOf(r.path) >= 0; });
      const d = keepPlanned ? undefined : dragKnown(s, ask);
      let fix = keepPlanned ? "Draw a route through " + them + "." : single
        ? "Drag route " + s.routes[0].number + "'s line onto " + (names.length === 1 ? "one of its stops." : "a stop of each.")
        : "Draw a route through " + them + ", or drag a line there.";
      if (d && d.ok) {
        fix = single ? "Drag route " + d.route + "'s line along the arrow." : "Draw a route through " + them + ", or drag the line along the arrow.";
      } else if (d) {
        fix = single ? "Tap × twice to delete route " + d.route + ", then draw it again."
                     : "Draw a route through " + them + ".";
      }
      // A waiting place's stops; the planner's stop there when it has one, so
      // a route started on it can follow the planner's route.
      let tiles = [];
      unlinked.forEach(function(p) {
        const planned = (s.places[p] || []).filter(function(st) { return s.plannedStops && s.plannedStops.indexOf(st) >= 0; });
        tiles = tiles.concat(planned.length ? planned.map(function(st) { return s.stopTiles[st]; }).filter(Boolean) : stopTilesOf(s, p));
      });
      return { id: "connect", text: text, // One or the other: what happened, with the marks saying where; the
        // way out when no drag works.
        detail: lost && !(d && !d.ok) ? lost : fix, when: "now", dragAsk: keepPlanned ? undefined : ask,
        target: d && d.ok ? dragTarget(d) : tiles.length ? { tiles: tiles } : null };
    }
    if (s.returningBuses > 0 && s.freeBuses <= 0) {
      // A returning bus can be given a route at once (owner, 2026-11-22).
      const idle = s.routes.find(function(r) { return r.buses === 0; }) || toRoute(s);
      return idle
        ? { id: "returning", text: "Give route " + idle.number + " the returning bus: tap +.",
            detail: "It lets its passengers off first.", when: "now", target: { control: "plus", route: idle.number } }
        : { id: "returning", text: "A bus is on its way back.",
            detail: "Tap + on a route to give it one now.", when: "now" };
    }
    if (s.freeBuses > 0) {
      // A closed route gets a free bus at once (DECISIONS.md 2026-12-01), so
      // a route without one is rare (its bus taken off, or none was free when
      // it closed); otherwise + is taught as adding more.
      const idle = s.routes.find(function(r) { return r.buses === 0; }) || toRoute(s);
      if (idle) {
        return { id: "bus", text: "Give route " + idle.number + " a bus: tap +.",
          detail: s.freeBuses > 1 ? s.freeBuses + " buses left to give out." : null,
          when: "stall", target: { control: "plus", route: idle.number } };
      }
      const more = s.routes[0];
      return { id: "bus", text: "Add more buses: tap + on route " + more.number + ".",
        detail: "More buses mean shorter waits.",
        when: "stall", target: { control: "plus", route: more.number } };
    }
    const active = s.routes.filter(function(r) { return r.buses > 0; });
    const unserved = missingFrom(s.places, active);
    if (unserved.length) {
      const placeStops = new Set(s.places[unserved[0]] || []);
      const idle = s.routes.find(function(x) {
        return x.buses === 0 && x.stops.some(function(st) { return placeStops.has(st); });
      });
      const spare = s.routes.find(function(x) { return x.buses > 1; });
      const head = Place + name(unserved[0]) + "'s route " + (idle ? idle.number + " " : "") + "has no bus.";
      if (spare && idle) {
        return { id: "unserved", text: head, detail: "Tap − on route " + spare.number + ", then + on route " + idle.number + ".",
          when: "now", target: { control: "minus", route: spare.number } };
      }
      // More routes than buses: moving the only bus would just leave another
      // place unserved (review of #325, map 1005); extend the running route.
      const runner = active[0];
      if (!runner) return null;  // no bus runs at all: nothing to extend
      const ask = { route: runner.number, places: [unserved[0]] };
      const d = dragKnown(s, ask);
      const detail = d && d.ok ? "Drag route " + runner.number + "'s line along the arrow."
        : d ? "Tap × twice to delete the extra route, then redraw route " + runner.number + "."
        : "Drag route " + runner.number + "'s line to " + place + name(unserved[0]) + ".";
      return { id: "extend", text: head, detail: detail, when: "now", dragAsk: ask,
        target: d && d.ok ? dragTarget(d) : { tiles: stopTilesOf(s, unserved[0]) } };
    }
    if (s.blocked && s.blocked.reason === "unreachable") {
      const groups = meetingGroups(s.places, active);
      if (groups.length > 1) {
        const a = groups[0].routes.slice().sort(function(x, y) { return x - y; })[0];
        const b = groups[1].routes.slice().sort(function(x, y) { return x - y; })[0];
        const ask = { route: a, places: groups[1].places.slice().sort() };
        const d = dragKnown(s, ask);
        const detail = d && d.ok ? "Drag route " + a + "'s line along the arrow to join them."
          : d ? "Draw a route that links them, so people can change buses."
          : "Drag one line to meet the other, so people can change buses.";
        return { id: "meet", text: "Routes " + a + " and " + b + " never meet.", detail: detail, when: "now", dragAsk: ask,
          target: d && d.ok ? dragTarget(d) : null };
      }
    }
    if (s.blocked) return { id: "blocked", text: "This network can't run yet.", detail: s.blocked.text.replace(/ -- /g, ": "), when: "now" };
    if (!s.scored) return { id: "scoring", text: "Working out the timetable…", when: "stall" };
    // Short of the planner's best there is help, for a player who asks
    // (owner, 2026-12-17: the hint is a spoiler, and some players never want
    // it; until then it came by itself, a hint after 20 s and the fix after
    // 40 s, option A of 2026-11-23). The tip has a button: "Hint", then
    // "Show me". A tips-only player with a working network that is not the
    // planner's still has a way on.
    // s.gap: how this network differs from the planner's (scoreGap);
    // s.scoreStage: 0 at once, 1 once asked (a hint), 2 asked again (the
    // fix); it starts again with every other network.
    const gap = s.gap || null, stage = gap ? s.scoreStage || 0 : 0;
    if (stage === 1) {
      // A different number of routes is said first (playtest of 2026-12-15:
      // "Route 1 differs" sent a player round one loop for minutes on a map
      // the planner serves with two routes, and the other way round on the
      // next map). gap.count: the planner's routes minus the player's.
      const hint = gap.count > 0 ? ["The planner runs " + (gap.count === 1 ? "one more route." : "more routes."), "Its buses are shared between more routes."]
        : gap.count < 0 ? ["The planner runs " + (gap.count === -1 ? "one route fewer." : "fewer routes."), "It puts more buses on a route."]
        : gap.kind === "route" ? ["Route " + gap.route + " differs from the planner's.", "It goes round the places another way."]
        : gap.kind === "missing" ? ["The planner runs one more route.", "Its buses are shared between more routes."]
        : ["The planner shares the buses differently.", "Try moving a bus from one route to another."];
      return { id: "score", stage: 1, text: hint[0], detail: hint[1], when: "now", target: { control: "score" },
        // "Show me" only where there is a fix to show.
        ask: gap.kind !== "missing" || gap.stop ? "Show me" : undefined };
    }
    if (stage === 2) {
      if (gap.kind === "route") {
        return { id: "score", stage: 2, text: "Draw route " + gap.route + " again.",
          detail: "Take its buses off with \u2212, then tap \u00d7 twice.", when: "now",
          target: { control: "minus", route: gap.route }, redo: gap.route };
      }
      if (gap.kind === "missing" && gap.stop) {
        return { id: "score", stage: 2, text: "Draw one more route.", detail: "Start at the marked stop.", when: "now", target: { tiles: [gap.stop] } };
      }
      if (gap.kind === "buses") {
        return { id: "score", stage: 2, text: "Move a bus to route " + gap.to + ".",
          detail: "Tap \u2212 on route " + gap.from + ", then + on route " + gap.to + ".", when: "now",
          target: { control: "minus", route: gap.from }, busTo: gap.to };
      }
    }
    return { id: "score", text: "Average trip " + s.scored.value.toFixed(2) + " min. Best " + s.scored.par.toFixed(2) + ".",
      detail: s.happiness ? HAPPY_GOAL : "Change the routes" + (s.budget > 1 ? " or the buses" : "") + " to match it.",
      when: "now", target: { control: "score" },
      ask: gap && stage === 0 ? "Hint" : undefined };
  }
  // The tip while nothing it marks is on the screen (owner's phone test,
  // 2026-12-29: "Tap the marked street first" with the mark past the edge):
  // it asks for the map to be dragged first, and mark() points the way (a
  // touch screen has no zoom buttons, maps/layout-shell.css: a pinch). The
  // tip keeps its id, its target and its key, so it is still the same tip.
  function offScreen(st, visible, touch) {
    const tiles = st && st.away && st.target && st.target.tiles;
    if (!tiles || !tiles.length || tiles.some(visible)) return st;
    // way: the first tile is the one the words name (the start, for a tip that
    // also marks a stop to add), so the arrow points there (review of #641).
    return Object.assign({}, st, { key: st.id + "|" + st.text, text: st.away, way: tiles.slice(0, 1),
      detail: "Follow the arrow, or " + (touch ? "pinch" : "tap \u2212") + " to zoom out." });
  }
  // The route the score tip's bus fix is filling (s.busTo), while it exists.
  function toRoute(s) {
    return s.busTo ? s.routes.find(function(r) { return r.number === s.busTo; }) || null : null;
  }

  // ---- reading the game's state (no writes) ----------------------------------
  function plannedLoops(pick) {
    const routesW = pick && pick.parWitness && pick.parWitness.routes;
    return (routesW || []).map(function(w) {
      const loop = w.tilePath.map(function(t) { return [Number(t[0]), Number(t[1])]; });
      if (loop.length > 1 && sameTile(loop[0], loop[loop.length - 1])) loop.pop();
      return loop;
    });
  }
  function sameTile(a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1]; }
  function plannedStops(pick) {
    const names = [];
    plannedLoops(pick).forEach(function(loop) {
      loop.forEach(function(t) { const n = read(function() { return STOP_TILE_TO_NAME[t[0] + "," + t[1]]; }, null); if (n) names.push(n); });
    });
    return names;
  }
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (err) { return fallback; } }
  // How the player's network differs from the planner's, for the score tip:
  // a route that is none of the planner's ({kind: "route", route}); else a
  // planner's route not drawn, with a stop of it to start from ({kind:
  // "missing", stop}); else the same routes with the buses shared
  // differently ({kind: "buses", from, to}); null when none is found. The
  // first two also say how many more routes the planner runs (count).
  function scoreGap(list, pick, numberOf) {
    const W = pick && pick.parWitness && pick.parWitness.routes;
    if (!W || !W.length) return null;
    const sigOf = function(seq) { return read(function() { return canonicalClosedTilePathSignature(seq); }, null); };
    const plan = plannedLoops(pick).map(function(loop, i) { return { sig: sigOf(loop), buses: Number(W[i].buses) || 0, loop: loop }; });
    const mine = list.map(function(r, i) { return { number: numberOf ? numberOf(r) : i + 1, sig: sigOf(r.route.tileSeq), buses: r.buses, tiles: r.route.tileSeq }; });
    if (plan.some(function(p) { return !p.sig; }) || mine.some(function(m) { return !m.sig; })) return null;
    const planOf = function(m) { return plan.find(function(p) { return p.sig === m.sig; }) || null; };
    const odd = mine.find(function(m) { return !planOf(m); });
    // count: how many more routes the planner runs (negative: fewer).
    const count = plan.length - mine.length;
    if (odd) return { kind: "route", route: odd.number, count: count };
    const undrawn = plan.find(function(p) { return !mine.some(function(m) { return m.sig === p.sig; }); });
    if (undrawn) {
      const onMine = new Set();
      mine.forEach(function(m) { m.tiles.forEach(function(t) { onMine.add(t[0] + "," + t[1]); }); });
      const isStop = function(t) { return !!read(function() { return STOP_TILE_TO_NAME[t[0] + "," + t[1]]; }, null); };
      const stop = undrawn.loop.find(function(t) { return isStop(t) && !onMine.has(t[0] + "," + t[1]); }) || undrawn.loop.find(isStop) || null;
      return { kind: "missing", stop: stop, count: count };
    }
    const short = mine.find(function(m) { return m.buses < planOf(m).buses; });
    const extra = mine.find(function(m) { return m.buses > planOf(m).buses; });
    return short && extra ? { kind: "buses", from: extra.number, to: short.number } : null;
  }

  // Every stop on screen, not under the shell's bars? Uses the map's own
  // screen transform (zoom and pan set its viewBox).
  function screenPoint(t) {
    const svg = document.getElementById("map");
    const m = svg && typeof svg.getScreenCTM === "function" ? svg.getScreenCTM() : null;
    const p = m ? read(function() { return cellCenter(t[0], t[1]); }, null) : null;
    return p ? { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f } : null;
  }
  function blockerRects() {
    return ["layoutTopHud", "layoutRightRail", "layoutRailActions", "layoutBottomFloat"].map(function(id) {
      const el = document.getElementById(id);
      return el ? el.getBoundingClientRect() : null;
    }).filter(function(r) { return r && r.width > 0 && r.height > 0; });
  }
  function tileVisible(t, blockers) {
    const q = screenPoint(t);
    if (!q) return true;
    if (q.x < 0 || q.y < 0 || q.x > window.innerWidth || q.y > window.innerHeight) return false;
    return !blockers.some(function(b) { return q.x >= b.left && q.x <= b.right && q.y >= b.top && q.y <= b.bottom; });
  }
  function allStopsVisible() {
    const blockers = blockerRects();
    const keys = read(function() { return Object.keys(STOP_TILE_TO_NAME); }, []);
    return keys.every(function(k) { return tileVisible(k.split(",").map(Number), blockers); });
  }

  // Which places each route covers, kept between updates, so a tip can say
  // when the last change took a route off a place.
  let lastCover = null, lastCoverSig = null, lastLost = null;
  function lostPlace(s) {
    const cover = {};
    s.routes.forEach(function(r) { cover[r.number] = covered(s.places, [r]).sort(); });
    const sig = JSON.stringify(cover);
    if (sig === lastCoverSig) return lastLost;
    let lost = null;
    if (lastCover) {
      const now = new Set(covered(s.places, s.routes));
      Object.keys(cover).some(function(n) {
        const before = lastCover[n] || [];
        const p = before.find(function(x) { return cover[n].indexOf(x) < 0 && !now.has(x); });
        if (p && lastCover[n]) { lost = { place: p, route: Number(n) }; return true; }
        return false;
      });
    }
    lastCover = cover; lastCoverSig = sig; lastLost = lost;
    return lost;
  }

  function snapshot() {
    const list = read(function() { return routes; }, []);
    const numberOf = read(function() { return routeNumberOf; }, null);
    const d = read(function() { return drawing; }, null);
    const tileName = function(t) { return read(function() { return STOP_TILE_TO_NAME[t[0] + "," + t[1]]; }, ""); };
    const startId = d ? tileName(d.tileSeq[0]) : "";
    const active = list.filter(function(r) { return r.buses > 0; });
    const sig = read(function() { return activeNetworkSignature(active); }, null);
    const cached = read(function() { return renderScoreCacheResult; }, null);
    const cacheSig = read(function() { return renderScoreCacheSignature; }, undefined);
    const par = read(function() { return PAR; }, null);
    const scoreOk = cached && cached.status === "ok" && cacheSig === sig && par != null && Number.isFinite(cached.avgTravelTime);
    const blockedStatus = cached && cacheSig === sig && cached.status === "infeasible";
    const status = document.getElementById("statusLine");
    const detail = blockedStatus ? cached.detail || {} : null;
    const stopTiles = {};
    Object.keys(read(function() { return STOP_TILE_TO_NAME; }, {}) || {}).forEach(function(k) {
      stopTiles[STOP_TILE_TO_NAME[k]] = k.split(",").map(Number);
    });
    const placeOfStop = read(function() { return STOP_TO_PLACE; }, {}) || {};
    const visitedStops = d ? Array.from(d.stopsVisited || []) : [];
    const visitedPlaces = [];
    let duplicatePlace = null;
    visitedStops.forEach(function(st) {
      const p = placeOfStop[st];
      if (!p) return;
      if (visitedPlaces.indexOf(p) >= 0) duplicatePlace = p; else visitedPlaces.push(p);
    });
    const pick = read(function() { return sessionLevelPicks[currentLevelIndex]; }, null);
    const witness = pick && pick.parWitness && pick.parWitness.routes && pick.parWitness.routes[0];
    // The stop to start from: the planner's first that is on the screen (a
    // loop can be drawn from any of its stops), or its first. On a phone map
    // 1005 opens with the planner's first stop past the right edge, and
    // "Tap a stop" marked nothing the player could see.
    const witnessStops = witness ? witness.tilePath.map(function(t) { return [Number(t[0]), Number(t[1])]; }).filter(function(t) { return !!tileName(t); }) : [];
    const shown = blockerRects();
    const suggestStart = witnessStops.find(function(t) { return tileVisible(t, shown); }) || witnessStops[0] || null;
    return {
      // The stage of the tips (maps/course.js, courseTips), not the course
      // position: 0 on Level 1, 1 on the two-bus maps up to the tips' last
      // map, 2 after it. Without a course (the harness), the level.
      level: read(function() { return courseTips(currentLevelIndex).stage; }, read(function() { return courseEntry(currentLevelIndex).level; }, read(function() { return currentLevelIndex; }, 0))),
      entry: read(function() { return currentLevelIndex; }, 0),
      lastInLevel: read(function() { return courseTips(currentLevelIndex).last; }, read(function() { const e = courseEntry(currentLevelIndex); return e.map === e.maps - 1; }, true)),
      firstInLevel: read(function() { return courseEntry(currentLevelIndex).map === 0; }, true),
      drawing: !!d,
      drawingFrom: startId && typeof window.stopPlaceLabel === "function" ? window.stopPlaceLabel(startId) : startId,
      drawingStart: d ? d.tileSeq[0] : null,
      draftEnd: d ? d.tileSeq[d.tileSeq.length - 1] : null,
      visitedPlaces: visitedPlaces,
      duplicatePlace: duplicatePlace,
      // Set by the game when an attempt to close the loop found no legal way back.
      drawingStuck: !!d && d.canClose === false,
      routes: list.map(function(r, i) {
        return { number: numberOf ? numberOf(r) : i + 1, buses: r.buses,
                 stops: read(function() { return stopsOn(r.route); }, []),
                 path: read(function() { return canonicalClosedTilePathSignature(r.route.tileSeq); }, null) };
      }),
      places: read(function() { return GRAPH.places; }, {}) || {},
      stopTiles: stopTiles,
      suggestStart: suggestStart,
      plannedStops: plannedStops(pick),
      plannedPaths: plannedLoops(pick).map(function(loop) { return read(function() { return canonicalClosedTilePathSignature(loop); }, null); }),
      budget: read(function() { return budget; }, 0),
      freeBuses: read(function() { return freeFleetCount(); }, 0),
      returningBuses: read(function() { return retiringBusCount(); }, 0),
      levelComplete: !!read(function() { return levelComplete; }, false),
      levelPassed: !!read(function() { return levelPassed; }, false),
      happiness: !!read(function() { const m = document.getElementById("happinessMeter"); return m && !m.hidden; }, false),
      lastLevel: read(function() { return currentLevelIndex >= LEVEL_POOLS.length - 1; }, false),
      scored: scoreOk ? { value: cached.avgTravelTime, par: par } : null,
      gap: scoreOk && !read(function() { return levelComplete; }, false) ? scoreGap(list, pick, numberOf) : null,
      blocked: detail ? { reason: detail.reason || null, fromPlace: detail.fromPlace || null, toPlace: detail.toPlace || null,
                          text: status ? status.textContent : "" } : null,
      allStopsVisible: allStopsVisible(),
      touch: read(function() { return !window.matchMedia("(pointer:fine)").matches; }, false),
      placeName: function(p) {
        return (typeof window.placeName === "function" && window.placeName(p)) ||
          (typeof window.compactPlaceId === "function" ? window.compactPlaceId(p) : p);
      },
      placesNamed: !!read(function() { return placeName(Object.keys(GRAPH.places)[0]); }, null),
    };
  }

  // ---- the tip and its markers -------------------------------------------------
  function stored() { try { return window.localStorage.getItem(STORE_KEY); } catch (err) { return null; } }
  function store(v) { try { window.localStorage.setItem(STORE_KEY, v); } catch (err) {} }
  let forced = false;
  try { forced = /(?:^|[?&])tutorial=1(?:&|$)/.test(window.location.search); } catch (err) {}
  let off = !forced && !!stored();
  let shownStep = null;
  let card = null, textEl = null, detailEl = null, actionBtn = null, shownId = null, targetEl = null;
  // Minimising (owner, 2026-11-22): × folds only the tip on screen into a
  // small "Tip" tab; a different tip opens in full again. Turning the tips
  // off for good is the Settings switch. minimisedFor names the folded tip.
  let tabBtn = null, askBtn = null, minimisedFor = null;
  function tipKey(st) { return st.key || st.id + "|" + st.text; }
  let markers = [];

  function css() {
    if (document.getElementById("tutorialCss")) return;
    const style = document.createElement("style");
    style.id = "tutorialCss";
    style.textContent = [
      "#tutorialCoach{position:absolute;left:50%;transform:translateX(-50%);z-index:60;box-sizing:border-box;",
      "display:flex;align-items:center;gap:14px;max-width:calc(100% - 32px);padding:10px 12px 10px 14px;",
      "background:var(--panel);color:var(--text);border:1px solid var(--border);border-left:3px solid var(--accent)}",
      "#tutorialCoach .tip-copy{min-width:0}",
      "#tutorialCoach .tip-text{font:600 15px/1.3 var(--sans)}",
      "#tutorialCoach .tip-detail{margin-top:3px;font:var(--ui-small-text-size,13px)/1.4 var(--sans);color:var(--muted)}",
      "#tutorialCoach .tip-detail:empty{display:none}",
      "#tutorialCoach button{flex:0 0 auto;font:500 12px var(--sans);color:var(--muted);background:transparent;border:0;padding:4px 2px;cursor:pointer}",
      "#tutorialCoach .tip-close{font-size:18px;line-height:1}",
      "#tutorialCoach .tip-tab{display:none}",
      // Folded: only the tab, which reopens the tip.
      "#tutorialCoach.minimised{padding:0;gap:0;border-left-width:3px}",
      "#tutorialCoach.minimised .tip-copy,#tutorialCoach.minimised .tip-close,#tutorialCoach.minimised .tip-ask{display:none!important}",
      "#tutorialCoach .tip-ask{color:var(--text);font-weight:600;white-space:nowrap}",
      "#tutorialCoach.minimised .tip-tab{display:block;color:var(--text);font-weight:600;padding:8px 14px}",
      // Beside the map (short landscape), the folded tab shrinks to its button
      // instead of keeping the score panel's width (review of #350).
      "#tutorialCoach.minimised.beside{width:fit-content}",
      "@media (max-width:760px){#tutorialCoach:not(.minimised):not(.beside){width:calc(100% - 32px)}#tutorialCoach .tip-copy{flex:1 1 auto}}",
      "#tutorialCoach button:hover{color:var(--text)}",
      "#tutorialCoach.beside{left:var(--coach-left);top:var(--coach-top);bottom:auto!important;transform:none;width:var(--coach-width);max-width:none}",
      "#tutorialCoach.at-top{top:var(--coach-top);bottom:auto!important}",
      // Beside its marker (owner, 2026-11-23): the tip sits next to what it
      // marks, with a pointer to it. The marker's own pointer then goes.
      // Its width is its content's, capped, never the room left of its last
      // place: it is measured before it moves (review of #354).
      "#tutorialCoach.callout{left:var(--coach-left);top:var(--coach-top);bottom:auto!important;transform:none;width:max-content!important;max-width:min(340px,calc(100% - 32px))}",
      "#tutorialCoach.callout::after{content:'';position:absolute;border:9px solid transparent;pointer-events:none}",
      "#tutorialCoach.callout.above::after{top:100%;left:var(--tip-at);transform:translateX(-50%);border-top:10px solid var(--accent)}",
      "#tutorialCoach.callout.below::after{bottom:100%;left:var(--tip-at);transform:translateX(-50%);border-bottom:10px solid var(--accent)}",
      "#tutorialCoach.callout.left::after{left:100%;top:var(--tip-at);transform:translateY(-50%);border-left:10px solid var(--accent)}",
      "#tutorialCoach.callout.right::after{right:100%;top:var(--tip-at);transform:translateY(-50%);border-right:10px solid var(--accent)}",
      ".tip-callout .tip-mark::after,.tip-callout-target.tip-pointer::after{display:none}",
      "@media (max-width:760px),(max-height:520px){#tutorialCoach button{min-height:44px;padding:0 10px}}",
      // A flat gold ring with a pointer on the tile to tap; a gold outline
      // with the same pointer on the control to use.
      // A steady ring, and a second ring that grows out of it and fades (a
      // "ping"): an opacity pulse on a thin ring read as static on the map,
      // next to the gold stop boxes (owner, 2026-11-22).
      ".tip-mark{position:absolute;z-index:59;pointer-events:none;width:30px;height:30px;margin:-15px 0 0 -15px;",
      "border:2.5px solid var(--accent);box-sizing:border-box;border-radius:50%}",
      ".tip-mark::before{content:'';position:absolute;inset:-2.5px;border:2.5px solid var(--accent);border-radius:50%;",
      "box-sizing:border-box;animation:tip-ping 1.6s cubic-bezier(0,0,.2,1) infinite}",
      ".tip-mark::after,.tutorial-target.tip-pointer::after{content:'';position:absolute;left:50%;top:-14px;transform:translateX(-50%);",
      "border:6px solid transparent;border-top:8px solid var(--accent);pointer-events:none}",
      // Controls pulse in place: the outline fades and returns. Growing it
      // outward was clipped by the narrow route column. Its colour is not
      // !important, so the animation can drive it.
      ".tutorial-target{outline-style:solid!important;outline-width:2px!important;outline-color:var(--accent);outline-offset:2px!important;",
      "animation:tip-outline 1.6s ease-in-out infinite}",
      // The pointer only on controls the layout does not position itself.
      ".tutorial-target.tip-pointer{position:relative}",
      // The way to a target off the screen: an arrow at the edge, not a ring,
      // which would ask for a tap there.
      ".tip-edge{position:absolute;z-index:59;pointer-events:none;width:32px;height:32px;margin:-16px 0 0 -16px}",
      ".tip-edge svg{display:block;width:32px;height:32px;animation:tip-nudge 1.2s ease-in-out infinite}",
      "@keyframes tip-nudge{0%,100%{transform:none}50%{transform:translateX(-7px)}}",
      ".tip-arrow{position:absolute;left:0;top:0;z-index:59;pointer-events:none;overflow:visible}",
      "@keyframes tip-ping{0%{transform:scale(1);opacity:.9}75%,100%{transform:scale(2.1);opacity:0}}",
      "@keyframes tip-outline{0%,100%{outline-color:var(--accent)}50%{outline-color:transparent}}",
      // Reduced motion: the steady ring and outline only.
      "@media (prefers-reduced-motion:reduce){.tip-mark::before{display:none}.tutorial-target,.tip-edge svg{animation:none}}",
      // An open panel (Settings, help, the timetables) is on top: the tip waits
      // under it (owner's phone test, 2026-12-25: tips showed over Settings).
      "body.info-panel-open #tutorialCoach,body.info-panel-open .tip-mark,body.info-panel-open .tip-edge,body.info-panel-open .tip-arrow{visibility:hidden}",
    ].join("");
    document.head.appendChild(style);
    const panels = Array.prototype.slice.call(document.querySelectorAll(".info-panel"));
    const panelOpen = function() {
      document.body.classList.toggle("info-panel-open", panels.some(function(p) { return !p.classList.contains("hidden"); }));
    };
    if (typeof MutationObserver === "function") {
      const watch = new MutationObserver(panelOpen);
      panels.forEach(function(p) { watch.observe(p, { attributes: true, attributeFilter: ["class"] }); });
    }
    panelOpen();
  }

  function ensureCard() {
    if (card) return card;
    const wrap = document.getElementById("mapWrap");
    if (!wrap) return null;
    css();
    card = document.createElement("div");
    card.id = "tutorialCoach";
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");
    const copy = document.createElement("div");
    copy.className = "tip-copy";
    textEl = document.createElement("div");
    textEl.className = "tip-text";
    detailEl = document.createElement("div");
    detailEl.className = "tip-detail";
    copy.appendChild(textEl);
    copy.appendChild(detailEl);
    // Asks for the score tip's help: a hint, then the fix.
    askBtn = document.createElement("button");
    askBtn.type = "button";
    askBtn.className = "tip-ask";
    askBtn.onclick = function() {
      if (!shownStep || !shownStep.ask) return;
      scoreAsked = Math.min(2, scoreAsked + 1);
      const hadFocus = document.activeElement === askBtn;
      update();
      // "Show me" is gone once the fix shows: the keyboard moves on to ×.
      if (hadFocus && askBtn.style.display === "none" && actionBtn) actionBtn.focus();
    };
    actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "tip-close";
    actionBtn.onclick = function() {
      // The last tip's Done ends the tips; × only folds this tip.
      if (shownId === "finished") { store("done"); off = true; syncSwitch(); hide(); return; }
      minimisedFor = shownStep ? tipKey(shownStep) : null;
      const hadFocus = document.activeElement === actionBtn;
      update();
      // The pressed × is gone: the keyboard moves on to the tab (review of #350).
      if (hadFocus && tabBtn) tabBtn.focus();
    };
    tabBtn = document.createElement("button");
    tabBtn.type = "button";
    tabBtn.className = "tip-tab";
    tabBtn.textContent = "Tip";
    tabBtn.setAttribute("aria-label", "Show the tip");
    tabBtn.onclick = function() {
      minimisedFor = null;
      const hadFocus = document.activeElement === tabBtn;
      update();
      if (hadFocus && actionBtn) actionBtn.focus();
    };
    card.appendChild(copy);
    card.appendChild(askBtn);
    card.appendChild(actionBtn);
    card.appendChild(tabBtn);
    wrap.appendChild(card);
    return card;
  }

  // Above the bottom controls, or beside the map on short landscape screens;
  // moved to the top whenever it would cover its own target. The shell lays
  // the bars out after load and resizes them as routes are added.
  const observed = new Set();
  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(function() { if (card && card.style.display !== "none") place(); }) : null;
  function watch(el) { if (observer && el && !observed.has(el)) { observed.add(el); observer.observe(el); } }
  function overlaps(a, b, pad) {
    return a.right > b.left - pad && a.left < b.right + pad && a.bottom > b.top - pad && a.top < b.bottom + pad;
  }
  // Beside its marker (owner, 2026-11-23): the tip goes next to the first
  // marker on screen, or the control it marks, on the first side where it
  // fits inside the map, clear of the bars and of every marker. Otherwise
  // the bar below.
  const CALLOUT_SIDES = ["above", "below", "left", "right"];
  function calloutAnchor(wrapRect, blockers) {
    if (targetEl) {
      const r = targetEl.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return null;
      // A control in one of the shell's bars: the tip goes outside the bar,
      // pointing across it at the control.
      const bar = ["layoutRightRail", "layoutRailActions", "layoutBottomFloat", "layoutTopHud"].map(function(id) { return document.getElementById(id); })
        .find(function(el) { return el && el.contains(targetEl); });
      const outer = bar ? bar.getBoundingClientRect() : r;
      // An upright rail (beside the map) puts the tip to its left first.
      return { rect: r, outer: outer, gap: 16, rail: !!bar && bar.id === "layoutRightRail" && outer.height > outer.width };
    }
    for (let i = 0; i < markers.length; i++) {
      if (!markers[i].classList.contains("tip-mark") && !markers[i].classList.contains("tip-edge")) continue;
      const r = markers[i].getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const inside = x > wrapRect.left && x < wrapRect.right && y > wrapRect.top && y < wrapRect.bottom &&
        !blockers.some(function(b) { return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; });
      if (inside) return { rect: r, outer: r, gap: 30 };
    }
    return null;
  }
  function tryCallout(wrapRect, blockers, covers) {
    const a = calloutAnchor(wrapRect, blockers);
    if (!a) return false;
    card.classList.add("callout");
    const c = card.getBoundingClientRect();
    // Shared with the refusal callout (maps/callout-place.js).
    const spot = window.calloutPlace({ w: c.width, h: c.height, rect: a.rect, outer: a.outer, gap: a.gap,
      sides: a.rail ? ["left"].concat(CALLOUT_SIDES.filter(function(x) { return x !== "left"; })) : CALLOUT_SIDES,
      wrapRect: wrapRect, blockers: blockers, covers: covers });
    if (!spot) { card.classList.remove("callout"); return false; }
    CALLOUT_SIDES.forEach(function(x) { card.classList.toggle(x, x === spot.side); });
    card.style.setProperty("--coach-left", Math.round(spot.left - wrapRect.left) + "px");
    card.style.setProperty("--coach-top", Math.round(spot.top - wrapRect.top) + "px");
    card.style.setProperty("--tip-at", Math.round(spot.at) + "px");
    return true;
  }
  function place() {
    if (!card) return;
    // The score panel too: it grows under a tip when its status line opens (review of #354).
    ["mapWrap", "layoutBottomFloat", "layoutRightRail", "layoutRailActions", "layoutTopHud"].forEach(function(id) { watch(document.getElementById(id)); });
    const wrap = document.getElementById("mapWrap");
    const wrapRect = wrap.getBoundingClientRect();
    const hud = document.getElementById("layoutTopHud");
    const hudRect = hud ? hud.getBoundingClientRect() : null;
    card.classList.remove("at-top", "callout", "beside");
    CALLOUT_SIDES.forEach(function(x) { card.classList.remove(x); });
    // What the tip must never cover: its markers (a drag arrow by its own
    // line and ends, not its drawing area, which spans the map) and its control.
    const hits = function(cr, pad) {
      let n = 0;
      markers.forEach(function(m) {
        if (m._tipPoints) m._tipPoints.forEach(function(q) { if (overlaps({ left: q.x, right: q.x, top: q.y, bottom: q.y }, cr, pad)) n++; });
        else if (overlaps(m.getBoundingClientRect(), cr, pad)) n += 4;
      });
      if (targetEl && overlaps(targetEl.getBoundingClientRect(), cr, pad)) n += 4;
      return n;
    };
    const callout = !card.classList.contains("minimised") &&
      tryCallout(wrapRect, blockerRects(), function(box) { return hits(box, 12) > 0; });
    wrap.classList.toggle("tip-callout", callout);
    if (targetEl) targetEl.classList.toggle("tip-callout-target", callout);
    if (callout) return;
    const landscape = wrapRect.height < 520 && wrapRect.width > wrapRect.height && hudRect && hudRect.width > 0;
    card.classList.toggle("beside", !!landscape);
    if (landscape) {
      card.style.setProperty("--coach-left", Math.round(hudRect.left - wrapRect.left) + "px");
      card.style.setProperty("--coach-top", Math.round(hudRect.bottom - wrapRect.top + 8) + "px");
      card.style.setProperty("--coach-width", Math.round(hudRect.width) + "px");
      return;
    }
    let limit = wrapRect.bottom;
    ["layoutBottomFloat", "layoutRightRail"].forEach(function(id) {
      const el = document.getElementById(id);
      if (!el) return;
      const r = el.getBoundingClientRect();
      // Only bars along the bottom: the desktop rail runs the full height.
      if (r.height > 0 && r.top > wrapRect.top + wrapRect.height / 2) limit = Math.min(limit, r.top);
    });
    card.style.bottom = Math.round(wrapRect.bottom - limit + 10) + "px";
    // Never cover the target: move to the top, under the score box. A drag
    // arrow counts by its own line and ends, not its drawing area, which
    // spans the map (it used to send every drag tip to the top, over the
    // grab point). If both places cover some of it, the one covering less.
    const below = hits(card.getBoundingClientRect(), 20);
    if (below && hudRect) {
      card.classList.add("at-top");
      card.style.setProperty("--coach-top", Math.round(hudRect.bottom - wrapRect.top + 12) + "px");
      if (hits(card.getBoundingClientRect(), 20) > below) card.classList.remove("at-top");
    }
  }

  function clearMarkers() {
    markers.forEach(function(m) { m.remove(); });
    markers = [];
    if (targetEl) targetEl.classList.remove("tutorial-target", "tip-pointer", "tip-callout-target");
    targetEl = null;
  }
  function chipButton(routeNumber, pick) {
    const chip = Array.prototype.slice.call(document.querySelectorAll("#routesRow .chip")).find(function(c) {
      const n = c.querySelector(".chip-route-number");
      return n && n.textContent.trim() === String(routeNumber);
    });
    return chip ? pick(chip) : null;
  }
  // None of the tiles on the screen: an arrow at the edge of the free map,
  // toward the nearest of them.
  function markWay(tiles, wrap, wrapRect) {
    const blockers = blockerRects();
    if (!tiles.length || tiles.some(function(t) { return tileVisible(t, blockers); })) return;
    const cx = wrapRect.left + wrapRect.width / 2, cy = wrapRect.top + wrapRect.height / 2;
    const q = tiles.map(screenPoint).filter(Boolean).sort(function(a, b) { return Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy); })[0];
    if (!q) return;
    const len = Math.hypot(q.x - cx, q.y - cy) || 1, ux = (q.x - cx) / len, uy = (q.y - cy) / len, PAD = 24;
    const free = function(x, y) {
      return x >= wrapRect.left + PAD && x <= wrapRect.right - PAD && y >= wrapRect.top + PAD && y <= wrapRect.bottom - PAD &&
        !blockers.some(function(b) { return x > b.left - PAD && x < b.right + PAD && y > b.top - PAD && y < b.bottom + PAD; });
    };
    let d = 0;
    while (d + 4 < len && free(cx + ux * (d + 4), cy + uy * (d + 4))) d += 4;
    const m = document.createElement("div");
    m.className = "tip-edge";
    m.style.left = Math.round(cx + ux * d - wrapRect.left) + "px";
    m.style.top = Math.round(cy + uy * d - wrapRect.top) + "px";
    m.style.transform = "rotate(" + (Math.atan2(uy, ux) * 180 / Math.PI).toFixed(1) + "deg)";
    m.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 12H16V4L30 16L16 28V20H3Z" fill="var(--accent)" stroke="var(--bg,#111310)" stroke-width="1.5"/></svg>';
    wrap.appendChild(m);
    markers.push(m);
  }
  function mark(st) {
    clearMarkers();
    const target = st && st.target;
    if (!target) return;
    let el = null;
    if (target.control === "next") el = document.getElementById("nextLevelBtn");
    // The whole box: it clips an outline of the score alone, whose lower edge
    // was then a line across the happiness meter (owner, 2026-12-29).
    if (target.control === "score") el = document.getElementById("layoutTopHud") || document.getElementById("scoreChip");
    if (target.control === "happiness") el = document.querySelector("#happinessMeter .happiness-icon");
    if (target.control === "plus") el = chipButton(target.route, function(chip) {
      return Array.prototype.slice.call(chip.querySelectorAll("button")).find(function(b) { return b.textContent === "+"; });
    });
    if (target.control === "minus") el = chipButton(target.route, function(chip) { return chip.querySelector(".route-reduce-btn"); });
    if (el) {
      targetEl = el;
      el.classList.add("tutorial-target");
      if (getComputedStyle(el).position === "static") el.classList.add("tip-pointer");
      if ((target.control === "plus" || target.control === "minus") && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
    }
    if (target.tiles) {
      const wrap = document.getElementById("mapWrap");
      const wrapRect = wrap.getBoundingClientRect();
      target.tiles.slice(0, 8).forEach(function(t) {
        const q = screenPoint(t);
        if (!q) return;
        const m = document.createElement("div");
        m.className = "tip-mark";
        m.style.left = Math.round(q.x - wrapRect.left) + "px";
        m.style.top = Math.round(q.y - wrapRect.top) + "px";
        wrap.appendChild(m);
        markers.push(m);
      });
      if (!target.arrow) markWay(st.way || target.tiles, wrap, wrapRect);
    }
    // A drag to make: a dashed arrow from the grab point on the line to the
    // stop, with a small ring where to grab.
    if (target.arrow) {
      const wrap = document.getElementById("mapWrap");
      const wrapRect = wrap.getBoundingClientRect();
      const qa = screenPoint(target.arrow.from[0]), qb = screenPoint(target.arrow.from[1]), qt = screenPoint(target.arrow.to);
      if (qa && qb && qt) {
        const fx = (qa.x + qb.x) / 2 - wrapRect.left, fy = (qa.y + qb.y) / 2 - wrapRect.top;
        let tx = qt.x - wrapRect.left, ty = qt.y - wrapRect.top;
        const len = Math.hypot(tx - fx, ty - fy);
        if (len > 24) { tx -= (tx - fx) / len * 18; ty -= (ty - fy) / len * 18; }  // stop short of the stop's ring
        const NS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("class", "tip-arrow");
        svg.setAttribute("width", Math.round(wrapRect.width));
        svg.setAttribute("height", Math.round(wrapRect.height));
        svg.innerHTML = '<defs><marker id="tipArrowHead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
          '<path d="M0,0 L10,5 L0,10 z" fill="var(--accent)"/></marker></defs>' +
          '<circle cx="' + fx.toFixed(1) + '" cy="' + fy.toFixed(1) + '" r="7" fill="none" stroke="var(--accent)" stroke-width="2.5"/>' +
          '<line x1="' + fx.toFixed(1) + '" y1="' + fy.toFixed(1) + '" x2="' + tx.toFixed(1) + '" y2="' + ty.toFixed(1) +
          '" stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="6 5" marker-end="url(#tipArrowHead)"/>';
        // The arrow's points on screen, every 12 px, for placing the tip.
        const pts = [], steps = Math.max(2, Math.ceil(Math.hypot(tx - fx, ty - fy) / 12));
        for (let i = 0; i <= steps; i++) pts.push({ x: wrapRect.left + fx + (tx - fx) * i / steps, y: wrapRect.top + fy + (ty - fy) * i / steps });
        svg._tipPoints = pts;
        wrap.appendChild(svg);
        markers.push(svg);
      }
    }
  }

  // The map knows a tip shows, so the shell can drop the status line it
  // repeats on small screens (maps/layout-shell.css).
  function flagActive(on) {
    const wrap = document.getElementById("mapWrap");
    if (wrap) wrap.classList.toggle("tutorial-active", !!on);
  }
  function hide() {
    flagActive(false);
    if (card) card.style.display = "none";
    clearMarkers();
    const wrap = document.getElementById("mapWrap");
    if (wrap) wrap.classList.remove("tip-callout");
    shownId = null;
    shownStep = null;
  }

  // ---- where a tap really goes (lane snapping, 2026-11-21) -------------------
  // A guidance tip marks only taps that do what it says. The game's own tap
  // search (tapExtensionPath, tapClosesLoop) tells what a tap would add; a
  // stop whose tap snaps to the other side of the street is never marked.
  // While the draft follows one of the planner's routes, the tips follow it
  // too: its next stop, a street on it first when that stop's tap would
  // snap away, or the start when the drive home is the planner's. Computed
  // once per draft state, only when the tip is due (after the pause).
  let guideKey = null, guideValue = null, guideBusy = null;
  let cutKey = null, cutValue = null, cutBusy = null;
  // A cached guide belongs to one draft on one level, at one revision: the
  // draft object (a new draft is a new object), the level and every tile
  // (review of #342: map 1005's guide was shown on map 2003).
  const draftIds = new WeakMap();
  let nextDraftId = 1;
  // The completed routes count too: coverage and duplicate closes depend on
  // them (second review of #342: deleting the copied route kept the warning).
  function draftKey(d, level) {
    if (!draftIds.has(d)) draftIds.set(d, nextDraftId++);
    const drawn = read(function() { return routes.map(function(r) { return canonicalClosedTilePathSignature(r.route.tileSeq); }).sort().join("/"); }, "");
    return draftIds.get(d) + "|" + level + "|" + d.tileSeq.map(function(t) { return t[0] + "," + t[1]; }).join(";") + "|" + d.stopsVisited.size + "|" + drawn;
  }
  // The searches poll their cancel check once per search step, so a count of
  // polls caps the work and memory of a search run only for a tip (review of
  // #342: one closure proof on map 2002 used up a 256 MB heap). A capped
  // search counts as "unknown", never as a result.
  const TAP_SEARCH_STEPS = 20000, CLOSE_PROOF_STEPS = 3000;
  function capped(cancelled, steps) {
    let n = 0, hit = false;
    const f = function() { if (cancelled()) return true; if (++n > steps) { hit = true; return true; } return false; };
    f.hit = function() { return hit; };
    return f;
  }
  async function search(cancelled, steps, run) {
    const c = capped(cancelled, steps);
    const out = await run(c);
    return c.hit() ? undefined : out;  // undefined: unknown (or the draft changed)
  }
  // A close the tap handler would refuse as a copy of an existing route.
  function duplicates(seq) {
    return read(function() { return typeof duplicateRouteConflict === "function" ? duplicateRouteConflict(seq) : null; }, null);
  }
  function samePath(path, want) {
    return !!path && path.length === want.length && path.every(function(t, i) { return sameTile(t, want[i]); });
  }
  async function followPlanner(d, cancelled) {
    const seq = d.tileSeq;
    const pick = read(function() { return sessionLevelPicks[currentLevelIndex]; }, null);
    const drawn = new Set(read(function() { return routes.map(function(r) { return canonicalClosedTilePathSignature(r.route.tileSeq); }); }, []));
    for (const loop of plannedLoops(pick)) {
      // A planner's route the player has already drawn is not followed again.
      if (drawn.has(read(function() { return canonicalClosedTilePathSignature(loop); }, ""))) continue;
      const i0 = loop.findIndex(function(t) { return sameTile(t, seq[0]); });
      if (i0 < 0) continue;
      const R = loop.slice(i0).concat(loop.slice(0, i0));
      if (seq.length > R.length || !seq.every(function(t, i) { return sameTile(t, R[i]); })) continue;
      const k = seq.length;
      let j0 = -1;
      for (let j = k; j < R.length; j++) if (STOP_TILE_TO_NAME[R[j][0] + "," + R[j][1]]) { j0 = j; break; }
      if (j0 < 0) {
        // The rest is the drive home: does a tap on the start take it?
        if (d.stopsVisited.size >= 2) {
          const home = await search(cancelled, TAP_SEARCH_STEPS, function(c) { return findFastestFeasibleTilePathToAsync(R[0][0], R[0][1], true, c); });
          if (cancelled()) return undefined;
          if (home && samePath(home.slice(0, -1), R.slice(k)) && !duplicates(seq.concat(home))) return { kind: "close" };
        }
        j0 = R.length - 1;
      }
      // The farthest tap, up to the next stop, that adds exactly the planner's tiles.
      for (let j = j0; j >= k && j0 - j <= 60; j--) {
        const t = R[j];
        if (tapClosesLoop(t[0], t[1])) continue;
        const path = await search(cancelled, TAP_SEARCH_STEPS, function(c) { return tapExtensionPath(t[0], t[1], c); });
        if (cancelled()) return undefined;
        if (samePath(path, R.slice(k, j + 1))) {
          return { kind: j === j0 && STOP_TILE_TO_NAME[t[0] + "," + t[1]] ? "stop" : "road", tile: t };
        }
      }
      return null;
    }
    return null;
  }
  // Off the planner's route: the stop of a place still to visit that a tap
  // really reaches, soonest first, preferring one after which the loop can
  // still close (the search's own closure proof); null when no tap reaches one.
  async function reachableStop(d, s, cancelled) {
    const visited = s.visitedPlaces || [];
    const served = covered(s.places, s.routes);
    const notHere = Object.keys(s.places).filter(function(p) { return visited.indexOf(p) < 0; });
    const unserved = notHere.filter(function(p) { return served.indexOf(p) < 0; });
    const found = [];
    // unknown: some stop was not tried, or its search gave up; then "none
    // found" is not "none reachable".
    let tries = 0, unknown = false;
    // Places no route serves yet first; when none of theirs is reachable, any
    // other place still to visit on this draft (review of #356: on Level 2 a
    // served place was reachable when the unserved one was not).
    const rest = notHere.filter(function(p) { return unserved.indexOf(p) < 0; });
    for (const group of (unserved.length ? [unserved, rest] : [notHere])) {
      if (found.length) break;
      for (const p of group) {
        for (const t of stopTilesOf(s, p)) {
          if (tries++ >= 16) { unknown = true; break; }
          if (tapClosesLoop(t[0], t[1])) continue;
          const path = await search(cancelled, TAP_SEARCH_STEPS, function(c) { return tapExtensionPath(t[0], t[1], c); });
          if (cancelled()) return undefined;
          if (path === undefined) unknown = true;
          if (path && path.length && sameTile(path[path.length - 1], t)) found.push({ tile: t, path: path });
        }
      }
    }
    if (!found.length) return unknown ? { unknown: true } : null;
    found.sort(function(a, b) { return a.path.length - b.path.length; });
    // The closure proof can be slow on big maps: at most CLOSE_CHECK_MS in all,
    // then the soonest stop the tap reaches.
    const deadline = Date.now() + CLOSE_CHECK_MS;
    const late = function() { return Date.now() > deadline; };
    for (const f of found) {
      if (late()) break;
      const byDistance = laneSnapCandidates(f.tile[0], f.tile[1]).length > 1;
      const closable = await search(function() { return cancelled() || late(); }, CLOSE_PROOF_STEPS, function(c) {
        return findFastestFeasibleTilePathToAsync(f.tile[0], f.tile[1], false, c, true, null, byDistance);
      });
      if (cancelled()) return undefined;
      if (!late() && samePath(closable, f.path)) return f.tile;
    }
    return found[0].tile;
  }
  // The stops of the draft a tap cuts back to, latest first, at most
  // CUT_STOPS_SHOWN: the tap's own choice (tapStreetChoice) for a stop whose
  // street the draft uses on one lane, otherwise a plain cut. Not the start,
  // the draft's end, or a stop whose tap closes the loop. undefined: the
  // draft changed meanwhile.
  const CUT_STOPS_SHOWN = 3;
  async function cutBackStops(d, cancelled) {
    const seq = d.tileSeq, out = [];
    for (let i = seq.length - 2; i > 0 && out.length < CUT_STOPS_SHOWN; i--) {
      const t = seq[i];
      if (!STOP_TILE_TO_NAME[t[0] + "," + t[1]] || tapClosesLoop(t[0], t[1])) continue;
      if (read(function() { return tapStreetTwins(t[0], t[1], d); }, null)) {
        const choice = await search(cancelled, TAP_SEARCH_STEPS, function(c) { return tapStreetChoice(t[0], t[1], c); });
        if (cancelled()) return undefined;
        if (!choice || choice.path) continue;  // extends, or unknown
      }
      out.push([t[0], t[1]]);
    }
    return out;
  }
  async function computeGuide(d, s) {
    const len = d.tileSeq.length;
    const cancelled = function() { return read(function() { return drawing; }, null) !== d || d.tileSeq.length !== len; };
    const planned = await followPlanner(d, cancelled);
    if (planned === undefined) return undefined;
    if (planned) return { guide: planned };
    let reach = await reachableStop(d, s, cancelled);
    if (reach === undefined) return undefined;
    const reachUnknown = !!(reach && reach.unknown);
    if (reachUnknown) reach = null;
    // Would a tap on the start close the loop? The same search as that tap.
    // home: "ok" (a legal drive home was found), "none" (none exists) or
    // "unknown" (the capped search gave up). Only "ok" may offer a finish
    // (second review of #342).
    let home = "unknown", duplicate = null;
    if (d.stopsVisited.size >= 2) {
      const start = d.tileSeq[0];
      const path = await search(cancelled, TAP_SEARCH_STEPS, function(c) { return findFastestFeasibleTilePathToAsync(start[0], start[1], true, c); });
      if (cancelled()) return undefined;
      home = path === undefined ? "unknown" : path === null ? "none" : "ok";
      const copy = path ? duplicates(d.tileSeq.concat(path)) : null;
      if (copy) duplicate = read(function() { return routeNumberOf(copy); }, null) || true;
    }
    return { reachable: reach, reachUnknown: reachUnknown, home: home, duplicate: duplicate };
  }
  // ---- what a drag of a route's line really does (drag aiming, #346) --------
  // The drag tips search with the gesture's own search (GoodServiceDrag in
  // maps/route-drag-edit.js): for each stop of the place to reach, grab points
  // from nearest outwards, until a drop on the stop serves it and keeps every
  // place the route served. Then the tip draws the move as an arrow.
  let dragKey = null, dragValue = null, dragBusy = null;
  // Every grab point, nearest first, within the time budget: a far grab can
  // be the only one that works (map 2003, P01). Out of time means unknown,
  // never "no drag works".
  // Every stop of the place too: a stop left untried makes the answer
  // unknown, never "no drag works" (review of #348).
  const DRAG_TIME_MS = 8000;
  function dragCacheKey(s, ask) {
    const sig = read(function() { return routes.map(function(r) { return r.id + ":" + r.buses + ":" + (r.visible === false ? "h" : "v") + ":" + canonicalClosedTilePathSignature(r.route.tileSeq); }).join("/"); }, "");
    // Showing or hiding lines changes which drags the player can start.
    const lines = read(function() { return ROUTE_DISPLAY.showLines ? "L" : "-"; }, "?");
    return (s.entry !== undefined ? s.entry : s.level) + "|" + lines + "|" + ask.route + "|" + ask.places.join(",") + "|" + sig;
  }
  async function findDrag(s, ask, key) {
    const api = window.GoodServiceDrag;
    const list = read(function() { return routes; }, []);
    const numberOf = read(function() { return routeNumberOf; }, null);
    const route = list.find(function(r) { return (numberOf ? numberOf(r) : null) === ask.route; });
    if (!api || !route) return { unknown: true };
    const cancelled = function() { return dragBusy !== key; };
    const placeOf = read(function() { return STOP_TO_PLACE; }, {}) || {};
    const nameAt = function(t) { return read(function() { return STOP_TILE_TO_NAME[t[0] + "," + t[1]]; }, null); };
    const placesOf = function(seq) { const out = new Set(); seq.forEach(function(t) { const n = nameAt(t); if (n && placeOf[n]) out.add(placeOf[n]); }); return out; };
    const before = placesOf(route.route.tileSeq);
    const grabs = api.grabs(route.id);
    const mid = function(g) { const a = cellCenter(g.a[0], g.a[1]), b = cellCenter(g.b[0], g.b[1]); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    // The stops to reach, nearest the line first.
    let targets = [];
    ask.places.forEach(function(p) { stopTilesOf(s, p).forEach(function(t) { targets.push(t); }); });
    const near = function(t) { const c = cellCenter(t[0], t[1]); let best = Infinity; grabs.forEach(function(g) { const m = mid(g); best = Math.min(best, Math.hypot(m.x - c.x, m.y - c.y)); }); return best; };
    targets = targets.map(function(t) { return { t: t, d: near(t) }; }).sort(function(x, y) { return x.d - y.d; }).map(function(x) { return x.t; });
    // A line the player cannot grab (hidden, or Lines off) offers no drag:
    // unknown, so the tip keeps its general words (review of #348).
    if (!grabs.length) return { unknown: true };
    const deadline = Date.now() + DRAG_TIME_MS;
    let unknown = false;
    for (const t of targets) {
      const c = cellCenter(t[0], t[1]), name = nameAt(t);
      const order = grabs.slice().sort(function(g1, g2) { const m1 = mid(g1), m2 = mid(g2); return Math.hypot(m1.x - c.x, m1.y - c.y) - Math.hypot(m2.x - c.x, m2.y - c.y); });
      for (const g of order) {
        if (Date.now() > deadline) return { unknown: true };
        const seq = await search(cancelled, TAP_SEARCH_STEPS, function(cc) { return api.resultAsync(route.id, g.edgeIndex, t, cc); });
        if (cancelled()) return undefined;
        if (seq === undefined) { unknown = true; continue; }
        if (!seq) continue;
        const after = placesOf(seq);
        const serves = seq.some(function(x) { return x[0] === t[0] && x[1] === t[1]; }) && (!name || !placeOf[name] || after.has(placeOf[name]));
        if (serves && Array.from(before).every(function(p) { return after.has(p); })) {
          return { ok: true, route: ask.route, key: ask.places.join(","), from: [g.a, g.b], to: t };
        }
      }
    }
    return unknown ? { unknown: true } : { ok: false, route: ask.route, key: ask.places.join(",") };
  }

  function needsGuide(st) { return st && (st.id === "drawing" || st.id === "finish" || st.id === "waypoint"); }

  // Adaptive timing: a guidance tip waits for a pause; the clock restarts
  // whenever the situation changes. "One stop per place" shows once, for a
  // few seconds, the first time it applies.
  let situation = null, situationSince = 0, stallTimer = null;
  // The score tip's help: scoreAsked counts the taps on its button (0-2) and
  // starts again whenever the network or its score changes. redoIntent /
  // busIntent: a fix shown, followed until done or until the player changes
  // something else.
  // A shown "Draw route N again" waits (redoPending) until the player takes a
  // bus off route N; only then does the tip follow the deletion (review of
  // #356: arming it on show made × turn the tip into "Keep going").
  let scoreSig = null, scoreAsked = 0, redoIntent = null, redoPending = null, busIntent = null;
  // The map (course entry) on which the score tip last asked for a route to be
  // drawn again: the connect tip then stops offering drags of planner routes.
  let redrawAsked = null;
  function shapesOf(s) { return JSON.stringify(s.routes.map(function(r) { return [r.number, r.stops]; })); }
  let onePlaceShown = false, onePlaceUntil = 0;
  function now() { return Date.now(); }

  function panelOpen() {
    return !!read(function() { return document.querySelector("#mapWrap .info-panel:not(.hidden)"); }, null);
  }
  function update() {
    if (off) return hide();
    // A card is being read (maps/lesson-card.js): tips wait.
    if (window.GoodServiceLesson && window.GoodServiceLesson.open()) { situation = null; return hide(); }
    // The title screen or level select is open (maps/menu.js): tips wait.
    if (window.GoodServiceMenu && window.GoodServiceMenu.open()) { situation = null; return hide(); }
    // A panel is open (who travels where, timetable, How to play, Settings):
    // tips wait, as for a card. On a phone the panel fills the screen and the
    // tip lay on its text (playtest of 2026-12-15).
    if (panelOpen()) { situation = null; return hide(); }
    const s = snapshot();
    s.lost = lostPlace(s);
    if (s.duplicatePlace && !onePlaceShown) { onePlaceShown = true; onePlaceUntil = now() + ONE_PLACE_MS; }
    if (!s.drawing) onePlaceUntil = 0;  // it belongs to the draft it was shown for
    s.onePlace = s.drawing && now() < onePlaceUntil;
    const d = s.drawing ? read(function() { return drawing; }, null) : null;
    const dKey = d ? draftKey(d, s.entry !== undefined ? s.entry : s.level) : null;
    const guideReady = !!d && guideKey === dKey;
    if (guideReady && guideValue) {
      if (guideValue.guide) s.guide = guideValue.guide;
      if (guideValue.reachable !== undefined) s.reachable = guideValue.reachable;
      if (guideValue.reachUnknown) s.reachUnknown = true;
      if (guideValue.home) s.home = guideValue.home;
      if (guideValue.duplicate) s.duplicateClose = guideValue.duplicate;
    }
    const cutReady = !!d && cutKey === dKey;
    if (cutReady) s.cutStops = cutValue;
    const ss = s.scored && !s.drawing ? JSON.stringify([s.routes, s.scored.value]) : null;
    if (ss !== scoreSig) { scoreSig = ss; scoreAsked = 0; }
    s.scoreStage = scoreAsked;
    // A fix under way: deleting a route (every other route as it was, this
    // one's buses only going down) or filling one with a bus (no route
    // reshaped, its buses not yet up).
    // Route N itself reshaped (a drag onto the planner's path) ends it too.
    const sameRedo = function(x) {
      const r = s.routes.find(function(y) { return y.number === x.route; });
      const others = JSON.stringify(s.routes.filter(function(y) { return y.number !== x.route; }));
      return r && others === x.others && r.path === x.path && !s.drawing ? r : null;
    };
    if (redoPending) {
      const r = sameRedo(redoPending);
      if (r && r.buses < redoPending.buses) { redoIntent = redoPending; redoPending = null; }
      else if (!r || r.buses > redoPending.buses) redoPending = null;
    }
    if (redoIntent) {
      const r = sameRedo(redoIntent);
      if (!r || r.buses > redoIntent.buses) redoIntent = null;
      else { redoIntent.buses = r.buses; s.redo = r.number; }
    }
    if (busIntent) {
      const r = s.routes.find(function(x) { return x.number === busIntent.to; });
      if (!r || r.buses > busIntent.buses || shapesOf(s) !== busIntent.shapes) busIntent = null;
      else s.busTo = r.number;
    }
    s.redrawAsked = redrawAsked !== null && redrawAsked === s.entry;
    let st = step(s);
    if (!st) return hide();
    if (st.redo) redrawAsked = s.entry;
    if (st.redo && !redoIntent) {
      const r = s.routes.find(function(x) { return x.number === st.redo; });
      redoPending = { route: st.redo, buses: r ? r.buses : 0, path: r ? r.path : null,
        others: JSON.stringify(s.routes.filter(function(x) { return x.number !== st.redo; })) };
    }
    if (st.busTo) {
      const r = s.routes.find(function(x) { return x.number === st.busTo; });
      busIntent = { to: st.busTo, buses: r ? r.buses : 0, shapes: shapesOf(s) };
    }
    // A drag tip shows at once with its general words; the drag search runs
    // behind it and, when it ends, the tip shows the arrow or says to draw.
    if (st.dragAsk) {
      const dk = dragCacheKey(s, st.dragAsk);
      if (dragKey === dk) {
        if (dragValue && !dragValue.unknown) { s.drag = dragValue; st = step(s); }
      } else if (dragBusy !== dk) {
        dragBusy = dk;
        findDrag(s, st.dragAsk, dk).then(function(v) {
          if (dragBusy !== dk || v === undefined) return;
          dragBusy = null; dragKey = dk; dragValue = v;
          update();
        }, function(err) { if (dragBusy === dk) dragBusy = null; console.error("Tip drag search failed", err); });
      }
    }
    // The situation: what the player is doing, not the wording.
    const key = (needsGuide(st) ? "draft" : st.id) + "|" + s.routes.length + "|" + (s.drawing ? 1 : 0) + "|" + (s.draftEnd ? s.draftEnd.join(",") : "") +
      "|" + s.freeBuses;
    if (key !== situation) { situation = key; situationSince = now(); }
    if (st.finish && stored() !== "done") store("done");
    clearTimeout(stallTimer);
    if (st.id === "onePlace") stallTimer = setTimeout(update, Math.max(0, onePlaceUntil - now()) + 20);
    if (st.when === "stall") {
      const wait = (STALL_MS[needsGuide(st) ? "drawing" : st.id] || 6000) - (now() - situationSince);
      if (wait > 0) {
        hide();
        stallTimer = setTimeout(update, wait + 20);
        return;
      }
    }
    // The stuck tip shows at once with its safe way out (×); the search of
    // which stops a tap cuts back to adds their markers when it is done
    // (review of #367: hiding the tip meanwhile left the player with nothing).
    if (d && st && st.id === "stuck" && !cutReady) {
      if (cutBusy !== dKey) {
        cutBusy = dKey;
        const len = d.tileSeq.length;
        cutBackStops(d, function() { return read(function() { return drawing; }, null) !== d || d.tileSeq.length !== len; }).then(function(v) {
          if (cutBusy === dKey) cutBusy = null;
          if (v === undefined) return;
          cutKey = dKey; cutValue = v;
          update();
        }, function(err) { if (cutBusy === dKey) cutBusy = null; console.error("Tip search failed", err); });
      }
    }
    // A draft tip waits for the tap search that picks its marker.
    if (d && needsGuide(st) && !guideReady) {
      hide();
      if (guideBusy !== dKey) {
        guideBusy = dKey;
        computeGuide(d, s).then(function(v) {
          if (guideBusy === dKey) guideBusy = null;
          if (v === undefined) return;  // the draft changed meanwhile
          guideKey = dKey; guideValue = v;
          update();
        }, function(err) { if (guideBusy === dKey) guideBusy = null; console.error("Tip search failed", err); });
      }
      return;
    }
    if (st.away) { const bars = blockerRects(); st = offScreen(st, function(t) { return tileVisible(t, bars); }, s.touch); }
    if (!ensureCard()) return;
    card.style.display = "";
    const tk = tipKey(st);
    if (minimisedFor && minimisedFor !== tk) minimisedFor = null;  // a different tip opens in full
    const folded = minimisedFor === tk;
    card.classList.toggle("minimised", folded);
    // Folded, the map's status line and the game's notices come back.
    flagActive(!folded);
    if (textEl.textContent !== st.text) textEl.textContent = st.text;
    const detail = st.detail || "";
    if (detailEl.textContent !== detail) detailEl.textContent = detail;
    askBtn.textContent = st.ask || "";
    askBtn.style.display = st.ask ? "" : "none";
    actionBtn.textContent = st.finish ? "Done" : "\u00d7";
    actionBtn.setAttribute("aria-label", st.finish ? "Done" : "Hide this tip");
    actionBtn.title = st.finish ? "" : "Hide this tip; Settings turns tips off";
    shownId = st.id;
    shownStep = st;
    // Folded, the tip leaves the page alone: no markers, no outline, no
    // scrolling the route list to its control; reopening brings them back
    // (review of #350).
    if (folded) clearMarkers(); else mark(st);
    place();
  }

  // While a tip shows, it is the guidance: the game's own draft notice
  // (announceDraftStart) would only repeat it.
  function active() { return !off && !!card && card.style.display !== "none" && !card.classList.contains("minimised"); }

  // Settings: the Tips switch. On forgets an earlier "off" or finish and
  // shows the tips again on Levels 1-2; off stores it and hides them.
  function restart() {
    try { window.localStorage.removeItem(STORE_KEY); } catch (err) {}
    off = false;
    onePlaceShown = false;
    situation = null;
    minimisedFor = null;
    syncSwitch();
    update();
  }
  function turnOff() { store("skipped"); off = true; syncSwitch(); hide(); }
  function toggle() { if (off) restart(); else turnOff(); }
  function syncSwitch() {
    const btn = typeof document !== "undefined" && document.getElementById ? document.getElementById("tutorialRestartBtn") : null;
    if (!btn) return;
    btn.textContent = off ? "Tips: off" : "Tips: on";
    btn.setAttribute("aria-pressed", off ? "false" : "true");
    btn.classList.toggle("active", !off);
  }

  // shown(): the tip on screen, for checks (read-only copy).
  function shown() { return shownStep ? JSON.parse(JSON.stringify(shownStep)) : null; }
  function minimised() { return !!card && card.style.display !== "none" && card.classList.contains("minimised"); }
  // running(): the tips are neither switched off nor finished. Where they do
  // not run, the lesson notes and the help for a stuck player take their
  // place (maps/route-notes.js, maps/hint-ladder.js).
  function running() { return !off; }
  window.GoodServiceTutorial = { step: step, offScreen: offScreen, update: update, active: active, restart: restart, turnOff: turnOff, toggle: toggle,
    minimised: minimised, shown: shown, running: running, STALL_MS: STALL_MS,
    // For regression_tutorial_steps.js only: the off-route stop search.
    reachableStop: reachableStop,
    // For regression_tutorial_stuck_cut.js only: the stops the stuck tip marks.
    cutBackStops: cutBackStops };

  if (typeof window.addEventListener !== "function") return;
  // layout-shell.js mounts the shell on load in a setTimeout(0); start after it.
  window.addEventListener("load", function() { setTimeout(start, 0); });
  function start() {
    syncSwitch();
    if (typeof renderControls !== "function") return;
    // Every change of routes, buses, drawing or score ends in renderControls,
    // which is async (scoring): update now, and again once it settles.
    const original = renderControls;
    renderControls = function() {
      const out = original.apply(this, arguments);
      update();
      if (out && typeof out.then === "function") out.then(update, update);
      return out;
    };
    // Showing or hiding lines changes which drags can start: refresh the tip.
    ["refreshRouteDisplay", "toggleRouteVisibility"].forEach(function(fn) {
      if (typeof window[fn] !== "function") return;
      const original = window[fn];
      window[fn] = function() { const out = original.apply(this, arguments); update(); return out; };
    });
    // A level change shows nothing until the new level is drawn.
    if (typeof loadLevel === "function") {
      const load = loadLevel;
      loadLevel = function() {
        hide();
        lastCover = null; lastCoverSig = null; lastLost = null; situation = null;
        scoreSig = null; scoreAsked = 0; redoIntent = null; redoPending = null; busIntent = null; redrawAsked = null;
        const out = load.apply(this, arguments);
        if (out && typeof out.then === "function") out.then(update, update); else update();
        return out;
      };
    }
    // Panning, zooming and resizing move stops on and off screen and move the
    // markers, without a redraw of the controls: refresh, at most once a frame.
    let pending = false;
    const later = function() {
      if (pending || off) return;
      pending = true;
      (typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout)(function() { pending = false; update(); });
    };
    // A panel opening or closing (its "hidden" class) hides and brings back the tip.
    if (typeof MutationObserver === "function" && typeof document.querySelectorAll === "function") {
      const watch = new MutationObserver(later);
      Array.prototype.forEach.call(document.querySelectorAll("#mapWrap .info-panel"), function(el) {
        watch.observe(el, { attributes: true, attributeFilter: ["class"] });
      });
    }
    window.addEventListener("mapcamerachange", later);
    window.addEventListener("resize", later);
    update();
  }
})();
