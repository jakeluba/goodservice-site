/* Replace the whole network as one edit, the way a player would (shared by
   Explore Networks' "draw" in maps/network-search.js and the Your networks
   panel's Restore of a tried network in maps/index.js; DECISIONS.md
   2026-11-30 "Restore a tried network").

   - Every route is built with buildRoute first, which re-checks legality; if
     any route cannot be built, nothing changes and false is returned.
   - One undo step (maps/route-undo.js) is recorded with the given kind; the
     reset and the automatic bus allocations run quietly inside it.
   - The old network's buses drive back in grey (resetAll).
   - Restore (options.atOnce): every new route gets its full allocation at
     once, a free bus or else a returning one (reassignReturningBus, the
     path + uses: owner, 2026-11-22), and the network is scored straight
     away; each grey bus still lets its riders off and then joins its new
     route. Owner feedback 2026-11-30.
   - Explore Networks' draw: each new route is given its buses as buses free
     up (allocateWhenFree), until all are given, no bus can free up any
     more, or the player edits the network.
   - Scoring is never touched: allocations go through changeBuses (or
     reassignReturningBus, as changeBuses does) and render(), so the network
     is scored as after any edit. */
(function () {
  "use strict";

  // specs: [{ tiles, buses, color? }]. A colour already in use (or none)
  // takes the first free one, as a drawn route does.
  let pendingAllocation = null;
  function replaceNetwork(specs, undoKind, tag, options) {
    if (typeof window.flushSimulationStep === "function") window.flushSimulationStep();  // a whole step first (game: nextAnimationFrame)
    const built = specs.map(function (s) { return buildRoute(s.tiles); });
    if (!built.length || built.some(function (r) { return !r; })) return false;
    // options.ids: [{ui, route}] the routes' ids, for a network put back with
    // the simulation saved with it, which knows its routes by them
    // (maps/sim-save.js). Free on this page: put back on a map just opened.
    const ids = options && Array.isArray(options.ids) && options.ids.length === built.length ? options.ids : null;
    if (ids) {
      built.forEach(function (route, k) { route.id = ids[k].route; });
      ROUTE_UID = Math.max(ROUTE_UID, 1 + Math.max.apply(null, ids.map(function (x) { return x.route; })));
    }
    const undo = window.GoodServiceUndo;
    if (undo) undo.record(undoKind);
    if (undo) undo.quiet(resetAll); else resetAll();
    const added = built.map(function (route, k) {
      chooseDisplayDwellPoint(route);
      const used = new Set(routes.map(function (r) { return r.color; }));
      const color = specs[k].color && !used.has(specs[k].color) ? specs[k].color
        : ROUTE_COLORS.find(function (c) { return !used.has(c); }) || ROUTE_COLORS[0];
      const entry = { id: ids ? ids[k].ui : nextRouteUiId++, color: color, route: route, buses: 0, visible: true };
      if (ids) nextRouteUiId = Math.max(nextRouteUiId, entry.id + 1);
      routes.push(entry);
      return { uiId: entry.id, want: specs[k].buses };
    });
    cancel();
    if (options && options.atOnce) {
      // One render, so only the whole network is scored (no part-allocated step).
      added.forEach(function (a) {
        const r = routes.find(function (x) { return x.id === a.uiId; });
        while (r.buses < a.want && (freeFleetCount() > 0 || reassignReturningBus(r.id))) r.buses++;
        resetLayoverScheduleForRoute(r.route.id);
      });
      render();
      return true;
    }
    render();
    // Buses of the old network drive back first (grey); assign each bus as it frees.
    pendingAllocation = { level: currentLevelIndex, routes: added, timer: null, kind: undoKind, tag: tag };
    allocateWhenFree();
    return true;
  }
  function allocateWhenFree() {
    const p = pendingAllocation;
    if (!p || p.level !== currentLevelIndex) { pendingAllocation = null; return; }
    // Any player edit to the network (buses moved, a route added or removed) takes over: stop assigning.
    const snapshot = function () { return routes.map(function (r) { return r.id + ":" + r.buses; }).join(" "); };
    if (p.snapshot !== undefined && snapshot() !== p.snapshot) { pendingAllocation = null; return; }
    let missing = 0;
    p.routes.forEach(function (a) {
      const r = routes.find(function (x) { return x.id === a.uiId; });
      while (r.buses < a.want && freeFleetCount() > 0 && !parCheckInProgress) {
        if (window.GoodServiceUndo) window.GoodServiceUndo.quiet(function() { changeBuses(r.id, +1); });
        else changeBuses(r.id, +1);
      }
      missing += Math.max(0, a.want - r.buses);
    });
    p.snapshot = snapshot();
    // Wait only while a bus can still free up (old buses driving back) or a check holds changes.
    if (missing > 0 && (freeFleetCount() > 0 || retiringBusCount() > 0 || parCheckInProgress)) {
      p.timer = setTimeout(allocateWhenFree, 400);
    } else pendingAllocation = null;
  }
  function cancel() {
    if (pendingAllocation) clearTimeout(pendingAllocation.timer);
    pendingAllocation = null;
  }
  // The replacement still giving out buses, if any: {kind, tag, wants}; wants
  // is each route's buses once all are given, by its id (maps/route-undo.js).
  function pending() {
    const p = pendingAllocation;
    return p && p.level === currentLevelIndex ? { kind: p.kind, tag: p.tag, wants: new Map(p.routes.map(function (a) { return [a.uiId, a.want]; })) } : null;
  }

  window.GoodServiceReplaceNetwork = { replace: replaceNetwork, cancel: cancel, pending: pending };
})();
