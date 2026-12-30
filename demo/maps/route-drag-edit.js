/* Drag-to-reroute editing for completed routes.
   Dropping a grabbed part of a route on a road tile asks for the old route,
   changed as little as possible, so that it passes that tile. The search
   that answers this is routeDragFindDetour in
   maps/route-drag-pathfinder-gate.js; this file turns each result it
   proposes into a checked candidate route (candidateForArc), and owns the
   pointer flow, the preview and the commit. Every stop tile the new route
   drives over is served, as on any route; the search has no other stop
   rule except the one every route has: a platform is served once per loop.
   See docs/ROUTE_DRAG_EDIT.md. */
(function() {
  "use strict";

  const DRAG_THRESHOLD_PX = 5;
  // A finger lifting off the screen often slides a little first (playtest
  // 2026-11-23): a player who held still until the preview showed could slip
  // into the next tile on release, which started a new search and left
  // nothing to apply. A preview that was on screen at least this long and
  // was left less than this long before release is the one released on
  // (docs/ROUTE_DRAG_EDIT.md, "Pointer-release lifecycle").
  const RELEASE_SLIP_MS = 250;
  const HIT_STROKE_PX = 12;
  const STOP_GRAB_R_PX = 9;
  // Must match drawStopNode()'s .node-hit radius in the main map. When the
  // route-edit overlay overlaps that visible stop target, a click belongs to
  // the stop, not to route dragging.
  const STOP_CLICK_R_USER = 15;
  const TARGET_R_PX = 7;
  const ORIGIN_R_PX = 9;
  const DEBUG_ANCHOR_R_PX = 4;
  const DEBUG_ARC_STROKE_PX = 1.5;
  const DEBUG_ARC_COLOR = "#e06c75";
  // showRouteDragAnchors is declared by game_with_real_city-8.html, which
  // this file always loads alongside in production -- but several
  // regression tests load this file standalone via vm, with no such
  // global, so this can never assume it exists.
  function debugAnchorsEnabled() {
    return typeof showRouteDragAnchors !== "undefined" && !!showRouteDragAnchors;
  }

  function sameTile(a, b) {
    return !!a && !!b && a[0] === b[0] && a[1] === b[1];
  }

  function cloneTile(t) { return [t[0], t[1]]; }
  function tileKey(t) { return t[0] + "," + t[1]; }
  function edgeKey(a, b) { return tileKey(a) + ">" + tileKey(b); }

  function uniqueCycle(tileSeq) {
    if (!Array.isArray(tileSeq) || tileSeq.length < 3) return [];
    const seq = tileSeq.map(cloneTile);
    if (seq.length > 1 && sameTile(seq[0], seq[seq.length - 1])) seq.pop();
    return seq;
  }

  function stopNameAt(tile) {
    try { return STOP_TILE_TO_NAME[tileKey(tile)] || null; }
    catch (_) { return null; }
  }

  function stopSequence(tileSeq) {
    const out = [];
    const seq = tileSeq || [];
    const end = seq.length > 1 && sameTile(seq[0], seq[seq.length - 1])
      ? seq.length - 1 : seq.length;
    for (let i = 0; i < end; i++) {
      const stop = stopNameAt(seq[i]);
      if (stop) out.push(stop);
    }
    return out;
  }

  // routeTrafficLegal/buildRoute both require tileSeq[0] to literally BE a
  // named stop -- correct for a route as normally drawn (always starts from
  // a clicked stop), but a drag candidate's array starts where its new arc
  // rejoins the old route, usually not a stop, even though the SAME cyclic
  // route, unrotated, is exactly as legal. Rotates the closed cycle
  // (tileSeq[0] === tileSeq[last]) to start at the first stop found,
  // re-closing it the same way; a cycle with no stop at all is left alone
  // for the existing checks to reject on their own terms.
  function rotateClosedSeqToStop(finalSeq) {
    if (!finalSeq || finalSeq.length < 2) return finalSeq;
    const cyc = finalSeq.slice(0, -1);
    const stopIdx = cyc.findIndex(function(t) { return !!stopNameAt(t); });
    if (stopIdx <= 0) return finalSeq;
    const rotated = cyc.slice(stopIdx).concat(cyc.slice(0, stopIdx));
    rotated.push(cloneTile(rotated[0]));
    return rotated;
  }

  function cyclicPath(cycle, startIdx, endIdx) {
    if (!cycle.length) return [];
    const n = cycle.length;
    let idx = ((startIdx % n) + n) % n;
    const end = ((endIdx % n) + n) % n;
    const out = [cloneTile(cycle[idx])];
    for (let guard = 0; idx !== end && guard < n; guard++) {
      idx = (idx + 1) % n;
      out.push(cloneTile(cycle[idx]));
    }
    return idx === end ? out : [];
  }

  function legForEdge(tileSeq, edgeIndex) {
    const cycle = uniqueCycle(tileSeq);
    const n = cycle.length;
    if (n < 2) return null;
    const edge = ((edgeIndex % n) + n) % n;

    // prevStop/nextStop are informational only (status text, tests) -- they
    // are no longer used to anchor where a reconnection is allowed to start
    // or end. Requiring both to resolve to distinct stops is still a sanity
    // gate: dragging only makes sense on a route that actually serves at
    // least two stops.
    let prev = edge, prevFound = false;
    for (let step = 0; step < n; step++) {
      if (stopNameAt(cycle[prev])) { prevFound = true; break; }
      prev = (prev - 1 + n) % n;
    }

    let next = (edge + 1) % n, nextFound = false;
    for (let step = 0; step < n; step++) {
      if (stopNameAt(cycle[next])) { nextFound = true; break; }
      next = (next + 1) % n;
    }

    if (!prevFound || !nextFound || prev === next) return null;

    return {
      cycle: cycle,
      edgeIndex: edge,
      prevStop: stopNameAt(cycle[prev]),
      nextStop: stopNameAt(cycle[next])
    };
  }

  // The tile the drag was pulled from: whichever end of the grabbed edge is
  // nearer the pointer. Only used to mark that point for the whole gesture.
  function originTileForGrab(leg, point) {
    if (!leg || !leg.cycle || leg.cycle.length < 2) return null;
    const cycle = leg.cycle, n = cycle.length;
    const aTile = cycle[leg.edgeIndex], bTile = cycle[(leg.edgeIndex + 1) % n];
    if (!point) return cloneTile(aTile);
    const a = cellCenter(aTile[0], aTile[1]), b = cellCenter(bTile[0], bTile[1]);
    const da = (point.x - a.x) * (point.x - a.x) + (point.y - a.y) * (point.y - a.y);
    const db = (point.x - b.x) * (point.x - b.x) + (point.y - b.y) * (point.y - b.y);
    return cloneTile(db < da ? bTile : aTile);
  }

  function duplicateStopInClosedSeq(tileSeq) {
    const seen = new Set();
    const seq = stopSequence(tileSeq);
    for (let i = 0; i < seq.length; i++) {
      if (seen.has(seq[i])) return true;
      seen.add(seq[i]);
    }
    return false;
  }

  function containsTile(tileSeq, target) {
    return (tileSeq || []).some(function(t) { return sameTile(t, target); });
  }

  function directedEdgeSet(tileSeq) {
    const set = new Set();
    for (let i = 0; i + 1 < (tileSeq || []).length; i++) {
      set.add(edgeKey(tileSeq[i], tileSeq[i + 1]));
    }
    return set;
  }

  function symmetricDifferenceSize(a, b) {
    let n = 0;
    a.forEach(function(k) { if (!b.has(k)) n++; });
    b.forEach(function(k) { if (!a.has(k)) n++; });
    return n;
  }

  // A built route's tile sequence is never edited in place (an edit installs
  // a new route), so its signature is worked out once and remembered.
  const routeSignatures = new WeakMap();
  function routeSignature(tileSeq) {
    let signature = routeSignatures.get(tileSeq);
    if (signature === undefined) {
      signature = canonicalClosedTilePathSignature(tileSeq);
      routeSignatures.set(tileSeq, signature);
    }
    return signature;
  }

  // What every proposal for one search is compared against.
  function signatureContext(routeWrapper) {
    return {
      oldSignature: routeSignature(routeWrapper.route.tileSeq),
      oldEdges: directedEdgeSet(routeWrapper.route.tileSeq),
      others: routes.filter(function(r) { return r.id !== routeWrapper.id && r.route; }).map(function(r) {
        return { id: r.id, signature: routeSignature(r.route.tileSeq) };
      })
    };
  }

  // Turns one proposal from the detour search into a candidate route, or
  // null if the whole loop is not a legal route. A proposal replaces the old
  // route between cycle[leftIdx] and cycle[rightIdx] with `arc`: the new
  // tiles after cycle[leftIdx], ending on cycle[rightIdx]. This is the only
  // place a dragged route is judged legal; the search may propose anything.
  function candidateForArc(routeWrapper, leg, target, proposal, context, forcedRemovedStop) {
    const cycle = leg.cycle, n = cycle.length;
    const kept = cyclicPath(cycle, proposal.rightIdx, proposal.leftIdx);
    const arc = proposal.arc || [];
    if (!kept.length || !arc.length || !sameTile(arc[arc.length - 1], kept[0])) return null;

    // The closed loop, starting and ending on cycle[rightIdx].
    const finalSeq = kept.concat(arc.map(cloneTile));
    // T must be on the replaced part, not merely somewhere on the kept part.
    const editedArc = finalSeq.slice(kept.length - 1);
    if (!containsTile(editedArc, target)) return null;

    // routeTrafficLegal and buildRoute need the loop to start on a stop.
    const rootedSeq = rotateClosedSeqToStop(finalSeq);
    if (!routeTrafficLegal(rootedSeq) || routeHasTightTurn(rootedSeq)) return null;
    if (duplicateStopInClosedSeq(rootedSeq)) return null;

    const signature = canonicalClosedTilePathSignature(rootedSeq);
    const grabbedA = cycle[leg.edgeIndex], grabbedB = cycle[(leg.edgeIndex + 1) % n];
    const targetOnGrabbedEdge = sameTile(target, grabbedA) || sameTile(target, grabbedB);
    // The unchanged route is a result only while the pointer is still on
    // the grabbed edge itself (commitCandidate then leaves the route alone).
    if (signature === context.oldSignature && !targetOnGrabbedEdge) return null;

    const conflicting = context.others.find(function(r) { return r.signature === signature; });
    if (conflicting) {
      routeWrapper.__blockedDuplicateId = conflicting.id;
      return null;
    }

    let roundTime;
    try { roundTime = Number(positionsFromTiles(rootedSeq).baseCycleTime); }
    catch (_) { return null; }
    if (!Number.isFinite(roundTime)) return null;

    const newStops = stopSequence(rootedSeq);
    if (forcedRemovedStop && newStops.indexOf(forcedRemovedStop) >= 0) return null;

    return {
      tileSeq: rootedSeq.map(cloneTile),
      signature: signature,
      target: cloneTile(target),
      leftIdx: proposal.leftIdx,
      rightIdx: proposal.rightIdx,
      // How many old-route edges the edit replaces.
      oldArcEdgeCount: (proposal.rightIdx - proposal.leftIdx + n) % n,
      stopSequence: newStops,
      removedStop: forcedRemovedStop || null,
      targetOnGrabbedEdge: targetOnGrabbedEdge,
      edgeEditCost: symmetricDifferenceSize(context.oldEdges, directedEdgeSet(rootedSeq)),
      // What the search minimised, in minutes (plus a constant per drag).
      dragCost: proposal.cost,
      roundTime: roundTime,
      // From cycle[leftIdx] through T to cycle[rightIdx]: what the developer
      // anchor overlay draws, and what commitCandidate rechecks T against.
      editedArc: editedArc.map(cloneTile),
      editedTileKeys: new Set(editedArc.map(tileKey))
    };
  }

  // What both the blocking and the cooperative search share: the checks
  // before any search, the plan handed to the detour search, and the result
  // when the pointer is still on the grabbed edge. tiles are the tiles the
  // drop aims at, the dropped tile first.
  function prepareDetourSearch(routeWrapper, leg, tiles, forcedRemovedStop, onProgress) {
    const target = tiles && tiles[0];
    if (!routeWrapper || !routeWrapper.route || !leg || !target) return null;
    let road;
    try { road = cellAt(target[0], target[1]); }
    catch (_) { return null; }
    if (!road || road.surfaceType !== SURFACE_ROAD) return null;

    const cycle = leg.cycle, n = cycle.length;
    const context = signatureContext(routeWrapper);
    const rightIdx = (leg.edgeIndex + 1) % n;
    if (sameTile(target, cycle[leg.edgeIndex]) || sameTile(target, cycle[rightIdx])) {
      if (forcedRemovedStop) return null;
      return { unchanged: candidateForArc(routeWrapper, leg, target,
        { leftIdx: leg.edgeIndex, rightIdx: rightIdx, arc: [cycle[rightIdx]] }, context, null) };
    }
    return { plan: {
      cycle: cycle, edgeIndex: leg.edgeIndex, target: target, targets: tiles, removedStop: forcedRemovedStop || null,
      validate: function(proposal) {
        if (typeof onProgress === "function") {
          onProgress({ leftTile: cloneTile(cycle[proposal.leftIdx]), rightTile: cloneTile(cycle[proposal.rightIdx]) });
        }
        return candidateForArc(routeWrapper, leg, proposal.target || target, proposal, context, forcedRemovedStop);
      }
    } };
  }

  function searchResult(best) { return { best: best || null, candidates: best ? [best] : [] }; }

  // A drop off the route aims at its street, not at one lane of it, as a tap
  // does when drawing (laneSnapCandidates): the dropped tile, or the tile
  // across the road that runs the other way, or for a junction tile any tile
  // of its junction. One search covers them all and its cheapest result
  // wins, whichever of those tiles it passes. A drop on a tile the route
  // already uses keeps its own meaning, and a tile the route already uses is
  // never aimed at instead.
  function aimTiles(leg, target) {
    const onRoute = function(tile) { return containsTile(leg.cycle, tile); };
    if (typeof laneSnapCandidates !== "function" || onRoute(target)) return [target];
    const aims = [target];
    laneSnapCandidates(target[0], target[1]).forEach(function(tile) {
      if (!sameTile(tile, target) && !onRoute(tile)) aims.push(tile);
    });
    return aims;
  }

  function searchTiles(routeWrapper, leg, tiles, forcedRemovedStop) {
    const prepared = prepareDetourSearch(routeWrapper, leg, tiles, forcedRemovedStop, null);
    if (!prepared || typeof window.routeDragFindDetour !== "function") return null;
    return prepared.plan ? window.routeDragFindDetour(prepared.plan) : prepared.unchanged;
  }
  // The result for one tile exactly, with no aiming. Blocking.
  function searchTile(routeWrapper, leg, tile, forcedRemovedStop) {
    return searchTiles(routeWrapper, leg, [tile], forcedRemovedStop);
  }

  // Blocking search, for tests and tools. Play uses the cooperative one.
  function searchCandidatesThroughTarget(routeWrapper, leg, target, forcedRemovedStop) {
    if (!leg || !target) return searchResult(null);
    return searchResult(searchTiles(routeWrapper, leg, aimTiles(leg, target), forcedRemovedStop));
  }

  function candidateThroughTarget(routeWrapper, leg, target, forcedRemovedStop) {
    return searchCandidatesThroughTarget(routeWrapper, leg, target, forcedRemovedStop).best;
  }

  function nowMs() {
    return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  }

  // The search play uses: it yields to the browser between slices and stops
  // once isCancelled() reports that the drag has moved on or ended.
  async function searchCandidatesThroughTargetAsync(routeWrapper, leg, target, forcedRemovedStop, isCancelled, onProgress) {
    if (!leg || !target) return searchResult(null);
    const startedAt = nowMs();
    let proposalsChecked = 0;
    const prepared = prepareDetourSearch(routeWrapper, leg, aimTiles(leg, target), forcedRemovedStop, function(progress) {
      proposalsChecked++;
      if (typeof onProgress === "function") onProgress(progress);
    });
    if (!prepared || typeof window.routeDragFindDetourAsync !== "function") return searchResult(null);
    if (!prepared.plan) return searchResult(prepared.unchanged);

    const best = await window.routeDragFindDetourAsync(prepared.plan, isCancelled);
    if (typeof isCancelled === "function" && isCancelled()) return searchResult(null);

    // "The dot went red and nothing happened" is what a player reports when
    // no route is found; leave a trace so it can be diagnosed from devtools.
    // Silent on every drag that finds a route.
    if (!best) {
      try {
        console.warn("[route-drag] no legal reconnection found", {
          target: target.slice(), removeStop: forcedRemovedStop || null,
          proposalsChecked: proposalsChecked, elapsedMs: Math.round(nowMs() - startedAt),
          lastSearchStats: (typeof window !== "undefined" && window.__routeDragLastSearchStats) || null
        });
      } catch (_) {}
    }
    return searchResult(best);
  }

  function distanceSqToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const rawT = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
    const t = Math.max(0, Math.min(1, rawT));
    const x = a.x + dx * t, y = a.y + dy * t;
    const ex = p.x - x, ey = p.y - y;
    return { d2: ex * ex + ey * ey, t: t };
  }

  function nearestEdgeIndex(tileSeq, point) {
    const cycle = uniqueCycle(tileSeq);
    if (cycle.length < 2 || !point) return -1;
    let best = -1, bestD2 = Infinity;
    for (let i = 0; i < cycle.length; i++) {
      const a = cellCenter(cycle[i][0], cycle[i][1]);
      const bTile = cycle[(i + 1) % cycle.length];
      const b = cellCenter(bTile[0], bTile[1]);
      const d = distanceSqToSegment(point, a, b).d2;
      if (d < bestD2) { bestD2 = d; best = i; }
    }
    return best;
  }

  function commitCandidate(routeWrapper, candidate) {
    if (!routeWrapper || !candidate) return false;
    const oldRoute = routeWrapper.route;
    const oldSignature = canonicalClosedTilePathSignature(oldRoute.tileSeq);
    // A same-signature candidate means the route geometry is unchanged --
    // candidateForArc() only ever lets this through when the drop target
    // lands back on the originally-grabbed edge, so there's no case where
    // rejecting it unconditionally loses a real edit. Bail out before
    // building a route or starting a transition so a no-op drag is a
    // true no-op instead of resetting bus dwell/give-way/red-light state.
    if (candidate.signature === oldSignature) return false;
    if (candidate.target && !containsTile(candidate.tileSeq, candidate.target)) return false;
    if (candidate.target && candidate.editedTileKeys &&
        !candidate.editedTileKeys.has(tileKey(candidate.target))) return false;

    const built = buildRoute(candidate.tileSeq);
    if (!built) return false;
    if (candidate.target && !containsTile(built.tileSeq, candidate.target)) return false;
    if (duplicateStopInClosedSeq(built.tileSeq)) return false;
    if (candidate.removedStop && stopSequence(built.tileSeq).indexOf(candidate.removedStop) >= 0) return false;
    chooseDisplayDwellPoint(built);

    if (typeof window.flushSimulationStep === "function") window.flushSimulationStep();  // a whole step first (game: nextAnimationFrame)
    if (window.GoodServiceUndo) window.GoodServiceUndo.record("reshape", routeWrapper);  // maps/route-undo.js
    routeWrapper.route = built;
    reshapeRouteBuses(routeWrapper, oldRoute);  // the game's entry: its buses move over

    render();
    return true;
  }

  // Perpendicular projection of the live mouse position onto a tileSeq's
  // polyline -- purely so the target marker can slide along the actual
  // candidate route toward wherever the cursor is, instead of always
  // sitting at the snapped-to tile's centre. The snapped tile (drag.target)
  // still drives the search; this only changes where the marker is drawn.
  function closestPointOnPath(point, tileSeq) {
    if (!point || !tileSeq || tileSeq.length < 2) return null;
    const segments = [];
    for (let i = 0; i < tileSeq.length - 1; i++) {
      const p1 = cellCenter(tileSeq[i][0], tileSeq[i][1]);
      const p2 = cellCenter(tileSeq[i + 1][0], tileSeq[i + 1][1]);
      segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
    return closestPointOnSegments(point, segments);
  }
  // The same projection onto drawn segments ({x1, y1, x2, y2}): the schematic
  // preview's lanes, which are not the tile centres (review of #452).
  function closestPointOnSegments(point, segments) {
    if (!point || !segments || !segments.length) return null;
    let best = null, bestDist = Infinity;
    for (let i = 0; i < segments.length; i++) {
      const p1 = { x: segments[i].x1, y: segments[i].y1 }, p2 = { x: segments[i].x2, y: segments[i].y2 };
      const vx = p2.x - p1.x, vy = p2.y - p1.y;
      const len2 = vx * vx + vy * vy;
      let t = len2 > 0 ? ((point.x - p1.x) * vx + (point.y - p1.y) * vy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const px = p1.x + vx * t, py = p1.y + vy * t;
      const dist = Math.hypot(point.x - px, point.y - py);
      if (dist < bestDist) {
        bestDist = dist;
        best = { x: px, y: py };
      }
    }
    return best;
  }

  // Shared with ordinary route drawing: both drag and draw handles project
  // the raw pointer onto the exact route polyline they are about to apply.
  if (typeof window !== "undefined") window.routeEditClosestPointOnPath = closestPointOnPath;

  if (typeof window !== "undefined" && window.__ROUTE_DRAG_EDIT_TEST__) {
    window.__routeDragEditTestApi = {
      uniqueCycle: uniqueCycle,
      stopSequence: stopSequence,
      cyclicPath: cyclicPath,
      legForEdge: legForEdge,
      directedEdgeSet: directedEdgeSet,
      signatureContext: signatureContext,
      candidateForArc: candidateForArc,
      aimTiles: aimTiles,
      searchTile: searchTile,
      searchCandidatesThroughTarget: searchCandidatesThroughTarget,
      candidateThroughTarget: candidateThroughTarget,
      searchCandidatesThroughTargetAsync: searchCandidatesThroughTargetAsync,
      originTileForGrab: originTileForGrab,
      nearestEdgeIndex: nearestEdgeIndex,
      commitCandidate: commitCandidate,
      closestPointOnPath: closestPointOnPath
    };
  }

  // A line can be grabbed only while it is shown: the route is visible and
  // the Lines setting is on. Shared by the gesture and GoodServiceDrag.
  function routeLineDraggable(route) {
    return !!route && route.visible !== false && typeof ROUTE_DISPLAY !== "undefined" && !!ROUTE_DISPLAY.showLines;
  }

  // For the first-run tips (maps/tutorial.js): what a drag of a route's line
  // would do, from the gesture's own search, so a tip only suggests a drag
  // that works. Read-only: nothing is committed.
  //   grabs(routeId): the edges a drag can start from without grabbing a stop
  //     (neither end is a stop), each { edgeIndex, a, b } with its two tiles;
  //     none while the line cannot be grabbed (hidden, or Lines off: review
  //     of #348).
  //   resultAsync(routeId, edgeIndex, target, isCancelled): the closed tile
  //     sequence a drop on `target` gives when the line is grabbed at that
  //     edge, or null when the drag finds no route.
  if (typeof window !== "undefined") {
    window.GoodServiceDrag = {
      grabs: function(routeId) {
        const r = typeof routes !== "undefined" ? routes.find(function(x) { return x.id === routeId; }) : null;
        if (!r || !r.route || !routeLineDraggable(r)) return [];
        const cycle = uniqueCycle(r.route.tileSeq), out = [];
        for (let i = 0; i < cycle.length; i++) {
          const a = cycle[i], b = cycle[(i + 1) % cycle.length];
          if (!stopNameAt(a) && !stopNameAt(b)) out.push({ edgeIndex: i, a: cloneTile(a), b: cloneTile(b) });
        }
        return out;
      },
      resultAsync: function(routeId, edgeIndex, target, isCancelled) {
        const r = typeof routes !== "undefined" ? routes.find(function(x) { return x.id === routeId; }) : null;
        const leg = r && r.route ? legForEdge(r.route.tileSeq, edgeIndex) : null;
        if (!leg || !target) return Promise.resolve(null);
        // A shallow copy: the search writes gesture state on the wrapper it is
        // given (__blockedDuplicateId), which a real drag of the same route
        // would then read on release (review of #348).
        const probe = Object.assign({}, r);
        return searchCandidatesThroughTargetAsync(probe, leg, target, null, isCancelled).then(function(result) {
          return result && result.best ? result.best.tileSeq.map(cloneTile) : null;
        });
      }
    };
  }

  window.addEventListener("load", function() { setTimeout(initRouteDragEdit, 0); });

  function initRouteDragEdit() {
    const wrap = document.getElementById("mapWrap");
    const map = document.getElementById("map");
    if (!wrap || !map || document.getElementById("mapRouteEdit")) return;

    const NS = "http://www.w3.org/2000/svg";
    let drag = null;
    let pendingStopClick = null;
    // Read by undo (maps/route-undo.js): no undo while a drag holds a leg and
    // a candidate for the route as it is now (review of #371).
    window.routeDragInProgress = function() { return !!drag; };
    // Read by the served-stop rings (maps/route-served-rings.js): the route
    // being dragged and its preview, once the pointer has moved. Read-only.
    window.routeDragPreview = function() {
      return drag && drag.moved ? { route:drag.route, candidate:drag.candidate } : null;
    };

    // overflow:hidden (not visible) so this overlay clips to the same
    // viewBox-mapped area the real map (svg#map) clips its own content to
    // by default. Real bug this regresses against: a widen-lookahead
    // candidate whose search reaches an edge-of-grid tile, or whose rounded
    // corner (roundRenderedRouteTurns) bulges slightly past it, drew
    // visibly past the crisp edge of the map in realistic mode -- every
    // element this overlay ever draws (hit-shapes, markers, the candidate
    // preview, debug arcs) is meant to sit on-grid within the visible map
    // anyway, so nothing here relies on the old unclipped behaviour.
    const style = document.createElement("style");
    style.textContent = `
      #mapRouteEdit{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;overflow:hidden;touch-action:none}
      #mapRouteEdit .route-edit-hit{fill:none;stroke:rgba(0,0,0,.001);stroke-width:${HIT_STROKE_PX}px;vector-effect:non-scaling-stroke;pointer-events:stroke;cursor:grab;touch-action:none}
      #mapRouteEdit.route-edit-dragging .route-edit-hit{cursor:grabbing}
      #mapRouteEdit .route-edit-hit.route-edit-grabbed{stroke-opacity:.5;stroke-linecap:round;stroke-linejoin:round}
      /* No invisible drag surface when the player hides completed lines. */
      #mapWrap.route-lines-hidden #mapRouteEdit .route-edit-hit{pointer-events:none}
      #mapRouteEdit .route-edit-target{fill:var(--bg,#111310);vector-effect:non-scaling-stroke;stroke-width:2px;pointer-events:none}
      #mapRouteEdit .route-edit-origin{fill-opacity:.25;vector-effect:non-scaling-stroke;stroke-width:2.5px;pointer-events:none}
      #mapRouteEdit .route-edit-debug-anchor{fill:#ffffff;fill-opacity:.85;stroke:#000000;stroke-opacity:.6;vector-effect:non-scaling-stroke;stroke-width:1px;pointer-events:none}
      #mapRouteEdit .route-edit-debug-arc{fill:none;stroke-width:${DEBUG_ARC_STROKE_PX}px;stroke-opacity:.85;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
    `;
    document.head.appendChild(style);

    const overlay = document.createElementNS(NS, "svg");
    overlay.id = "mapRouteEdit";
    overlay.setAttribute("aria-hidden", "true");
    wrap.appendChild(overlay);

    function syncViewBox() {
      const vb = map.getAttribute("viewBox");
      if (vb) overlay.setAttribute("viewBox", vb);
      const pa = map.getAttribute("preserveAspectRatio");
      if (pa) overlay.setAttribute("preserveAspectRatio", pa);
    }

    function screenScale() {
      try {
        const ctm = (typeof cachedScreenCTM === "function" ? cachedScreenCTM(overlay) : overlay.getScreenCTM());
        if (!ctm) return 1;
        const s = (Math.hypot(ctm.a, ctm.b) + Math.hypot(ctm.c, ctm.d)) / 2;
        return s > 0 && Number.isFinite(s) ? s : 1;
      } catch (_) { return 1; }
    }

    function routeById(id) {
      return routes.find(function(r) { return String(r.id) === String(id); }) || null;
    }

    function routePathD(tileSeq) {
      if (!tileSeq || tileSeq.length < 2) return "";
      return tileSeq.map(function(t, i) {
        const p = cellCenter(t[0], t[1]);
        return (i ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1);
      }).join(" ");
    }

    // Drawn exactly like a committed route on the real map (drawRouteLines'
    // own .route-line class -- butt caps, width 2.5, opacity .95 -- rounded
    // through the same corner pass ready routes go through, no direction
    // arrow), not a distinct "preview" style, so a candidate reads as what
    // it actually is: the route this drag would produce if released right
    // now. Appends raw per-edge lines first, then hands them to
    // maps/index.js's roundRenderedRouteTurns (exposed on window) to merge
    // them into the same rounded path ready routes render as -- duplicating
    // that corner-rounding geometry here would drift from it over time.
    //
    // In schematic mode, though, a COMMITTED route doesn't look like this at
    // all -- maps/schematic-mode.js redraws every route as a thick
    // background casing plus a colour line (.schematic-route-casing /
    // .schematic-route-line), not this thin physical stroke. A candidate
    // previewed in the physical style there read as some other, unrelated
    // kind of line floating over the schematic map instead of "the route
    // this drag would produce." Once the physical-style elements above are
    // built and rounded, restyle them in place into the same casing+line
    // pair schematic mode already uses for every other route, so the
    // candidate matches whichever visual language the map is currently
    // showing. Only this call's own elements exist in `overlay` at this
    // point (rebuildOverlay() clears it before every appendPreviewPath
    // call), so this can't catch anything left over from a previous frame.
    //
    // In the schematic look (the schematic view, and the zoom blend's
    // schematic end: schematicDragLook) the candidate also lies where the
    // committed route would be drawn there: on its lane among the other
    // routes (routeSeparatedGeometry, the committed lines' own layout; the
    // schematic lanes are far wider apart than the realistic ones, and a
    // preview down the street's middle read as another route), at the
    // committed lines' widths, and under the stops it passes (owner,
    // bucket list 9: "dragging in schematic view should look similar to
    // realistic view").
    function schematicLook() {
      return typeof window.schematicDragLook === "function" && !!window.schematicDragLook();
    }
    function laneSegments(tileSeq, routeId) {
      if (typeof routeSeparatedGeometry !== "function" || typeof routes === "undefined") return null;
      try {
        const edges = [];
        for (let i = 0; i < tileSeq.length - 1; i++) edges.push({ u: tileSeq[i], v: tileSeq[i + 1] });
        const preview = { route: { edges: edges } };
        const set = routes.filter(function(r) { return r.visible !== false && r.route; }).map(function(r) {
          return String(r.id) === String(routeId) ? preview : r;
        });
        if (set.indexOf(preview) < 0) set.push(preview);
        const item = routeSeparatedGeometry(set).find(function(it) { return it.route === preview; });
        return item && item.segments && item.segments.length ? item.segments : null;
      } catch (_) { return null; }
    }
    // Returns the lane segments it drew the candidate on, or null when it
    // drew it through the tile centres.
    function appendPreviewPath(tileSeq, color, routeId) {
      if (!tileSeq || tileSeq.length < 2) return null;
      const schematic = schematicLook();
      let segments = schematic && routeId !== undefined ? laneSegments(tileSeq, routeId) : null;
      const lanes = segments;
      if (!segments) {
        segments = [];
        for (let i = 0; i < tileSeq.length - 1; i++) {
          const p1 = cellCenter(tileSeq[i][0], tileSeq[i][1]);
          const p2 = cellCenter(tileSeq[i + 1][0], tileSeq[i + 1][1]);
          segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        }
      }
      segments.forEach(function(seg) {
        const line = document.createElementNS(NS, "line");
        line.setAttribute("class", "route-line");
        line.setAttribute("x1", seg.x1.toFixed(1)); line.setAttribute("y1", seg.y1.toFixed(1));
        line.setAttribute("x2", seg.x2.toFixed(1)); line.setAttribute("y2", seg.y2.toFixed(1));
        line.setAttribute("stroke", color);
        // The committed realistic line's width at this zoom.
        if (!schematic && typeof window.realisticRouteLineUnits === "function" && line.style) line.style.strokeWidth = Number(window.realisticRouteLineUnits()).toFixed(3);
        overlay.appendChild(line);
      });
      if (typeof window.roundRenderedRouteTurns === "function") window.roundRenderedRouteTurns(overlay);
      // The corners the rounding replaced with arcs (maps/index.js keeps them
      // on each path it draws), for the target ring (review of #452).
      if (lanes) {
        lanes.turns = [];
        Array.from(overlay.querySelectorAll(".route-line")).forEach(function(el) {
          (el.__routeTurns || []).forEach(function(t) { lanes.turns.push(t); });
        });
      }
      if (schematic) {
        const widths = typeof window.schematicDragStyle === "function" ? window.schematicDragStyle() : null;
        Array.from(overlay.querySelectorAll(".route-line")).forEach(function(el) {
          const casing = el.cloneNode(true);
          casing.setAttribute("class", "schematic-route-casing");
          overlay.insertBefore(casing, el);
          el.setAttribute("class", "schematic-route-line");
          if (widths && el.style) {
            if (widths.casing) casing.style.setProperty("--schematic-casing-w", widths.casing);
            if (widths.line) el.style.setProperty("--schematic-line-w", widths.line);
          }
        });
        if (typeof window.schematicStopMarks === "function") {
          const stops = [];
          tileSeq.forEach(function(t) { const s = stopNameAt(t); if (s && stops.indexOf(s) < 0) stops.push(s); });
          window.schematicStopMarks(stops).forEach(function(el) {
            if (widths && el.style) {
              if (widths.stopActive) el.style.setProperty("--schematic-stop-active-w", widths.stopActive);
              if (widths.stopInactive) el.style.setProperty("--schematic-stop-inactive-w", widths.stopInactive);
            }
            overlay.appendChild(el);
          });
        }
      }
      return lanes;
    }
    // The candidate, and where the target ring goes: the point of the line as
    // drawn nearest the pointer (on its lane in the schematic look).
    function appendPreviewWithMarker(tileSeq, color, routeId, mousePoint) {
      const lanes = appendPreviewPath(tileSeq, color, routeId);
      return lanes ? closestPointOnSegments(mousePoint, roundedSegments(lanes, lanes.turns)) : closestPointOnPath(mousePoint, tileSeq);
    }
    // The lane segments as drawn after the rounding: each rounded corner's two
    // legs end where its arc starts and ends, and the arc itself is added as
    // short chords (ARC_STEPS per quarter turn: under 0.1 unit from the arc).
    const ARC_STEPS = 12;
    function roundedSegments(segments, turns) {
      if (!turns || !turns.length) return segments;
      const near = function(x, y, p) { return Math.hypot(x - p.x, y - p.y) < 1; };
      const out = segments.map(function(sg) { return { x1: sg.x1, y1: sg.y1, x2: sg.x2, y2: sg.y2 }; });
      turns.forEach(function(t) {
        let cut = false;
        out.forEach(function(sg) {
          const len = Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1);
          if (!(len > 0)) return;
          const ux = (sg.x2 - sg.x1) / len, uy = (sg.y2 - sg.y1) / len;
          if (near(sg.x2, sg.y2, t.corner) && ux * t.inX + uy * t.inY > .99) { sg.x2 = t.before.x; sg.y2 = t.before.y; cut = true; }
          if (near(sg.x1, sg.y1, t.corner) && ux * t.outX + uy * t.outY > .99) { sg.x1 = t.after.x; sg.y1 = t.after.y; cut = true; }
        });
        if (!cut) return;
        // The arc's centre is a radius from both ends, inside the turn.
        const cx = t.before.x + t.outX * t.radius, cy = t.before.y + t.outY * t.radius;
        const a0 = Math.atan2(t.before.y - cy, t.before.x - cx);
        let da = Math.atan2(t.after.y - cy, t.after.x - cx) - a0;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const steps = Math.max(2, Math.ceil(ARC_STEPS * Math.abs(da) / (Math.PI / 2)));
        let px = t.before.x, py = t.before.y;
        for (let i = 1; i <= steps; i++) {
          const a = a0 + da * i / steps;
          const x = i === steps ? t.after.x : cx + t.radius * Math.cos(a), y = i === steps ? t.after.y : cy + t.radius * Math.sin(a);
          out.push({ x1: px, y1: py, x2: x, y2: y });
          px = x; py = y;
        }
      });
      return out;
    }

    // Three-state target marker: while a search is still in flight the
    // marker used to read identically to a confirmed failure (both drawn in
    // "bad" red, since no candidate exists yet either way) -- exactly the
    // "the dot went red and nothing happened" experience a still-searching
    // drag produces. "pending" now gets its own colour so a player can tell
    // "still working" apart from "confirmed no route" at a glance.
    // posOverride, when given, is the closest point on the live candidate
    // route to the cursor -- draws there instead of the snapped tile centre.
    function appendTargetMarker(tile, state, color, posOverride) {
      if (!tile) return;
      const p = posOverride || cellCenter(tile[0], tile[1]);
      const marker = document.createElementNS(NS, "circle");
      marker.setAttribute("class", "route-edit-target");
      marker.setAttribute("cx", p.x.toFixed(1));
      marker.setAttribute("cy", p.y.toFixed(1));
      marker.setAttribute("r", (TARGET_R_PX / Math.max(.01, screenScale())).toFixed(2));
      const stroke = state === "valid" ? color : state === "pending" ? "var(--accent,#ddb44f)" : "#f06e69";
      marker.setAttribute("stroke", stroke);
      const title = document.createElementNS(NS, "title");
      title.textContent = state === "valid" ? "Legal route found"
        : state === "pending" ? "Still searching for a legal route…"
        : "No legal route found through this tile";
      marker.appendChild(title);
      overlay.appendChild(marker);
    }

    // Marks the exact tile the drag started from -- "the point being pulled
    // from" -- so it stays visible for the whole gesture. Purely
    // informational: it never moves and has no effect on the search.
    function appendOriginMarker(tile, color) {
      if (!tile) return;
      const p = cellCenter(tile[0], tile[1]);
      const marker = document.createElementNS(NS, "circle");
      marker.setAttribute("class", "route-edit-origin");
      marker.setAttribute("cx", p.x.toFixed(1));
      marker.setAttribute("cy", p.y.toFixed(1));
      marker.setAttribute("r", (ORIGIN_R_PX / Math.max(.01, screenScale())).toFixed(2));
      marker.setAttribute("fill", color);
      marker.setAttribute("stroke", color);
      const title = document.createElementNS(NS, "title");
      title.textContent = "Dragged from here";
      marker.appendChild(title);
      overlay.appendChild(marker);
    }

    // While actively dragging, the route being edited stays drawn at full
    // strength on the real map underneath this overlay -- fading it well
    // down keeps it as a spatial reference without it competing with the
    // live candidate preview (appendPreviewPath), which is drawn at full
    // strength in the exact same style (as of this change, the two are
    // rendered identically apart from opacity, so a faint old route is the
    // only remaining cue that it's the "before" and the preview is the
    // "after"). Only the ONE route being dragged is affected; any other
    // route on the map stays untouched. Set once per drag (not rebuilt on
    // every candidate update, unlike the overlay itself) since renderMap()
    // doesn't re-run mid-drag.
    //
    // Two selectors, not one combined string: .route-line and .route-arrow
    // (drawRouteLines' own direction arrow, drawRouteArrows' repeated
    // route arrows) are separate element kinds that both carry the same
    // data-route-id marking. Real bug this regresses against: only the line
    // was ever dimmed, so a route's arrows stayed at full opacity as the
    // one remaining "before" cue that didn't fade with the rest of it.
    //
    // Also tells schematic mode (maps/schematic-mode.js, a separate
    // script/closure) to dim its own clone of this route, if that mode is
    // active -- its redrawn casing+line layer is rebuilt only on
    // renderMap(), which doesn't run mid-drag, so nothing else keeps it in
    // sync with an in-progress edit; see schematicModeSetRouteDimmed's own
    // comment for why that can't just be another dataset-routeId sweep here.
    function setOldRouteDimmed(routeId, dimmed) {
      const opacity = dimmed ? "0.25" : "";
      [".route-line", ".route-arrow"].forEach(function(selector) {
        const elements = map.querySelectorAll(selector);
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (el.dataset.routeId === String(routeId)) el.style.opacity = opacity;
        }
      });
      if (typeof window.schematicModeSetRouteDimmed === "function") {
        window.schematicModeSetRouteDimmed(routeId, dimmed);
      }
    }

    // Debug-only (showRouteDragAnchors toggle in the UI): one small square
    // at each end of every replacement the search proposed -- the tiles
    // where the new arc would leave and rejoin the old route.
    function appendDebugAnchorMarker(tile, label) {
      if (!tile) return;
      const p = cellCenter(tile[0], tile[1]);
      const r = DEBUG_ANCHOR_R_PX / Math.max(.01, screenScale());
      const marker = document.createElementNS(NS, "rect");
      marker.setAttribute("class", "route-edit-debug-anchor");
      marker.setAttribute("x", (p.x - r).toFixed(2));
      marker.setAttribute("y", (p.y - r).toFixed(2));
      marker.setAttribute("width", (r * 2).toFixed(2));
      marker.setAttribute("height", (r * 2).toFixed(2));
      const title = document.createElementNS(NS, "title");
      title.textContent = label;
      marker.appendChild(title);
      overlay.appendChild(marker);
    }

    // Debug-only: the replacement arc of the chosen candidate, between the
    // two tiles where it leaves and rejoins the old route -- not the whole
    // route.
    function appendDebugArc(entry) {
      const d = routePathD(entry.tileSeq);
      if (!d) return;
      const path = document.createElementNS(NS, "path");
      path.setAttribute("class", "route-edit-debug-arc");
      path.setAttribute("d", d);
      path.setAttribute("stroke", entry.color);
      overlay.appendChild(path);
    }

    function routeDraggable(route) { return routeLineDraggable(route); }

    function finishHitShape(hit, route, edgeIndex) {
      hit.setAttribute("class", "route-edit-hit");
      hit.dataset.routeId = String(route.id);
      if (Number.isInteger(edgeIndex) && edgeIndex >= 0) hit.dataset.edgeIndex = String(edgeIndex);
      hit.addEventListener("pointerdown", beginDrag);
      // Pointing at a route's line brings it in front of the others, and it
      // stays there (owner bucket list 7; setFrontRoute in the game).
      hit.addEventListener("pointerenter", function() {
        if (!drag && typeof window.setFrontRoute === "function") window.setFrontRoute(route.id);
      });
      hit.addEventListener("click", function(event) {
        if (!routeDraggable(route)) return;
        event.preventDefault();
        event.stopPropagation();
        // If this route hit stroke was sitting over a stop marker, beginDrag
        // deliberately declined to capture it. Forward the click by stop ID,
        // not by raw pointer->tile conversion, because the marker is centred
        // on a two-tile platform footprint and either tile may lie under the
        // cursor even though only one is the canonical stop tile.
        forwardStopClick(event);
      });
      overlay.appendChild(hit);
    }

    function installHitShape(sourceShape, route, edgeIndex) {
      const tag = String(sourceShape && sourceShape.tagName || "").toLowerCase();
      if (tag === "path") {
        const d = sourceShape.getAttribute("d");
        if (!d) return;
        const hitPath = document.createElementNS(NS, "path");
        hitPath.setAttribute("d", d);
        finishHitShape(hitPath, route, edgeIndex);
        return;
      }
      if (tag !== "line") return;
      const attrs = ["x1", "y1", "x2", "y2"];
      const values = attrs.map(function(name) { return sourceShape.getAttribute(name); });
      if (values.some(function(value) { return value === null || !Number.isFinite(Number(value)); })) return;
      const hitLine = document.createElementNS(NS, "line");
      attrs.forEach(function(name, i) { hitLine.setAttribute(name, values[i]); });
      finishHitShape(hitLine, route, edgeIndex);
    }

    function rebuildOverlay() {
      overlay.innerHTML = "";
      syncViewBox();
      if (typeof window.syncRouteServedRings === "function") window.syncRouteServedRings();
      if (drag) {
        if (debugAnchorsEnabled()) {
          (drag.debugBestArcs || []).forEach(appendDebugArc);
          (drag.debugAnchorsTried || []).forEach(function(pair, i) {
            appendDebugAnchorMarker(pair.leftTile, "leaves the old route here, proposal " + (i + 1));
            appendDebugAnchorMarker(pair.rightTile, "rejoins the old route here, proposal " + (i + 1));
          });
        }
        appendOriginMarker(drag.originTile, drag.route.color);
        const markerPos = drag.candidate ? appendPreviewWithMarker(drag.candidate.tileSeq, drag.route.color, drag.route.id, drag.mousePoint) : null;
        const state = drag.candidate ? "valid" : drag.pending ? "pending" : "invalid";
        appendTargetMarker(drag.target, state, drag.route.color, markerPos);
        return;
      }

      let drawingNow = false;
      try { drawingNow = !!drawing; } catch (_) {}
      if (drawingNow || !ROUTE_DISPLAY.showLines) return;

      const sourceShapes = Array.from(map.querySelectorAll(".route-line"));
      routes.forEach(function(route) {
        if (!routeDraggable(route)) return;
        // By the route's id, not its stroke colour: muted routes (the default
        // in realistic view, 2026-11-23) and a lit route draw in colours
        // other than route.color, and a colour match then fell back to
        // tile-centre hit lines that missed the drawn, lane-offset line.
        const matching = sourceShapes.filter(function(shape) {
          return !!shape.dataset && shape.dataset.routeId === String(route.id) &&
            !shape.hasAttribute("stroke-dasharray");
        });
        const cycle = uniqueCycle(route.route && route.route.tileSeq);
        const lines = matching.filter(function(shape) {
          return String(shape.tagName || "").toLowerCase() === "line";
        });
        if (lines.length === cycle.length) {
          lines.forEach(function(line, i) { installHitShape(line, route, i); });
          return;
        }
        const paths = matching.filter(function(shape) {
          return String(shape.tagName || "").toLowerCase() === "path" && !!shape.getAttribute("d");
        });
        if (paths.length) {
          paths.forEach(function(path) { installHitShape(path, route, null); });
          return;
        }
        if (lines.length) {
          lines.forEach(function(line) {
            const midpoint = {
              x:(Number(line.getAttribute("x1")) + Number(line.getAttribute("x2"))) / 2,
              y:(Number(line.getAttribute("y1")) + Number(line.getAttribute("y2"))) / 2
            };
            installHitShape(line, route, nearestEdgeIndex(route.route.tileSeq, midpoint));
          });
          return;
        }
        for (let i = 0; i < cycle.length; i++) {
          const a = cellCenter(cycle[i][0], cycle[i][1]);
          const bTile = cycle[(i + 1) % cycle.length];
          const b = cellCenter(bTile[0], bTile[1]);
          const fake = document.createElementNS(NS, "line");
          fake.setAttribute("x1", a.x); fake.setAttribute("y1", a.y);
          fake.setAttribute("x2", b.x); fake.setAttribute("y2", b.y);
          installHitShape(fake, route, i);
        }
      });
      if (typeof window.raiseFrontRoute === "function") window.raiseFrontRoute(overlay);
    }

    function status(text) {
      const el = document.getElementById("statusLine");
      if (el) el.textContent = text;
    }

    function stopHitAtPointer(point) {
      if (!point) return null;
      let best = null, bestD2 = Infinity;
      try {
        Object.keys(GRID_NODES || {}).forEach(function(nodeId) {
          if (typeof isStop === "function" && !isStop(nodeId)) return;
          const gp = GRID_NODES[nodeId];
          const fp = typeof stopFootprintRect === "function" ? stopFootprintRect(nodeId) : null;
          if (!gp || !fp) return;
          const dx = point.x - fp.cx, dy = point.y - fp.cy;
          const d2 = dx * dx + dy * dy;
          // The visible marker is a narrow rectangle spanning two tiles,
          // not just the central circular hit area. A route drag stroke can
          // overlay its far end; give the entire visible marker precedence.
          const long = Math.min(VEHICLE_LENGTH + 8, 2 * TILE - 8);
          const short = VEHICLE_WIDTH + 8;
          const horizontal = stopOrientation(nodeId) === "h";
          const withinMarker = Math.abs(dx) <= (horizontal ? long : short) / 2 &&
                               Math.abs(dy) <= (horizontal ? short : long) / 2;
          if ((d2 <= STOP_CLICK_R_USER * STOP_CLICK_R_USER || withinMarker) && d2 < bestD2) {
            bestD2 = d2;
            best = { nodeId:nodeId, tile:[gp[0], gp[1]] };
          }
        });
      } catch (_) {}
      return best;
    }

    function forwardStopClick(event) {
      const pending = pendingStopClick;
      pendingStopClick = null;
      // The shape that was pressed; or, once a map redraw has replaced it
      // while the button was down, the same route's shape now there, which
      // the click is then given to (maps/map-view-controls.js).
      if (!pending || (pending.target !== event.currentTarget &&
          (pending.target.isConnected || pending.routeId !== event.currentTarget.dataset.routeId))) return false;
      const point = clientToSvgPoint(overlay, event.clientX, event.clientY);
      const stopHit = stopHitAtPointer(point);
      if (!stopHit || stopHit.nodeId !== pending.nodeId) return false;
      if (typeof handleMapTileClick === "function") {
        handleMapTileClick(pending.tile[0], pending.tile[1], map);
      } else {
        onTileClick(pending.tile[0], pending.tile[1], map);
      }
      return true;
    }

    function stopGrabbedAtPointer(route, edgeIndex, point) {
      if (!route || !route.route || !point) return null;
      const cycle = uniqueCycle(route.route.tileSeq);
      if (!cycle.length || edgeIndex < 0) return null;
      const aTile = cycle[edgeIndex % cycle.length];
      const bTile = cycle[(edgeIndex + 1) % cycle.length];
      const aStop = stopNameAt(aTile), bStop = stopNameAt(bTile);
      if (!aStop && !bStop) return null;
      const threshold = STOP_GRAB_R_PX / Math.max(.01, screenScale());
      const threshold2 = threshold * threshold;
      let best = null, bestD2 = Infinity;
      if (aStop) {
        const a = cellCenter(aTile[0], aTile[1]);
        const dx = point.x - a.x, dy = point.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= threshold2) { best = aStop; bestD2 = d2; }
      }
      if (bStop) {
        const b = cellCenter(bTile[0], bTile[1]);
        const dx = point.x - b.x, dy = point.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= threshold2 && d2 < bestD2) best = bStop;
      }
      return best;
    }

    function beginDrag(event) {
      // A second pointerdown (e.g. a simultaneous touch while a mouse drag
      // is already in progress) must not silently overwrite the active drag
      // session -- its own pointer capture and click-fallthrough would
      // otherwise be stranded, since finishDrag() only ever compares against
      // the single global `drag` object's pointerId.
      if (drag) return;
      let drawingNow = false;
      try { drawingNow = !!drawing; } catch (_) {}
      if (drawingNow || event.button !== 0 || event.isPrimary === false) return;
      const route = routeById(event.currentTarget.dataset.routeId);
      if (!routeDraggable(route) || !route.route) return;

      const point = clientToSvgPoint(overlay, event.clientX, event.clientY);
      // Stops win over route dragging. The route-edit hit stroke can overlap a
      // stop marker; do not capture that gesture as a drag because its click
      // handler will forward the exact stop tile instead. Remember this exact
      // pointerdown so a real drag that merely ends over a stop cannot forward
      // a synthetic stop click afterward.
      const stopHit = stopHitAtPointer(point);
      if (stopHit) {
        pendingStopClick = {
          target:event.currentTarget,
          routeId:event.currentTarget.dataset.routeId,
          nodeId:stopHit.nodeId,
          tile:stopHit.tile
        };
        return;
      }
      pendingStopClick = null;

      let edgeIndex = Number(event.currentTarget.dataset.edgeIndex);
      if (!Number.isInteger(edgeIndex) || edgeIndex < 0) {
        edgeIndex = point ? nearestEdgeIndex(route.route.tileSeq, point) : -1;
      }
      const leg = legForEdge(route.route.tileSeq, edgeIndex);
      if (!leg) return;

      const statusEl = document.getElementById("statusLine");
      drag = {
        pointerId:event.pointerId,
        route:route,
        leg:leg,
        removeStop:stopGrabbedAtPointer(route, edgeIndex, point),
        originTile:originTileForGrab(leg, point),
        startX:event.clientX,
        startY:event.clientY,
        moved:false,
        target:null,
        mousePoint:point,
        candidate:null,
        // The preview on screen now ({candidate, since}) and the last one
        // that was on screen long enough to be the player's choice
        // ({candidate, since, until}); see RELEASE_SLIP_MS.
        shown:null,
        held:null,
        pending:false,
        searchSerial:0,
        cache:new Map(),
        oldStatus:statusEl ? statusEl.textContent : "",
        // Debug-only (see showRouteDragAnchors): the two ends of every
        // replacement the search proposed for this target, and the arc of
        // the one it settled on. Never read unless the debug switch is on.
        debugAnchorsTried:[],
        debugBestArcs:[]
      };

      // Feedback at press, visible beyond the finger: the grabbed route's hit
      // shapes (its real on-screen geometry) show as a translucent band in
      // its colour. The first move, a release or a cancel rebuilds the
      // overlay, which replaces them with the drag preview or clears them.
      overlay.querySelectorAll(".route-edit-hit").forEach(function(hit) {
        if (hit.dataset.routeId !== String(route.id)) return;
        hit.classList.add("route-edit-grabbed");
        hit.style.stroke = route.color;
      });

      try { overlay.setPointerCapture(event.pointerId); } catch (_) {}
      event.preventDefault();
      event.stopPropagation();
    }

    function candidateStatus(current) {
      if (current.pending) return "Finding a legal route…";
      if (current.candidate) {
        return current.removeStop
          ? "Release to remove this stop and apply the route edit."
          : "Release to apply this route edit.";
      }
      return current.removeStop
        ? "No legal route can remove this stop through the selected tile. Try grabbing a different point on the route."
        : "No legal route can include this road tile. Try grabbing a different point on the route.";
    }

    function startCandidateSearch(current, tile) {
      const key = tileKey(tile);
      const serial = ++current.searchSerial;
      // Debug history is per-target, not per-drag: a fresh drop point means
      // a fresh search.
      current.debugAnchorsTried = [];
      current.debugBestArcs = [];
      current.route.__blockedDuplicateId = null;
      if (current.cache.has(key)) {
        current.pending = false;
        current.candidate = current.cache.get(key);
        markShown(current);
        rebuildOverlay();
        status(candidateStatus(current));
        return;
      }

      current.pending = true;
      current.candidate = null;
      rebuildOverlay();
      status(candidateStatus(current));

      const cancelled = function() {
        return drag !== current || current.searchSerial !== serial;
      };

      searchCandidatesThroughTargetAsync(
        current.route, current.leg, tile, current.removeStop, cancelled,
        function(progress) {
          if (cancelled() || !debugAnchorsEnabled()) return;
          current.debugAnchorsTried.push({ leftTile:progress.leftTile, rightTile:progress.rightTile });
          rebuildOverlay();
        }
      ).then(function(result) {
        if (cancelled()) return;
        current.pending = false;
        current.candidate = result.best;
        current.cache.set(key, current.candidate);
        markShown(current);
        if (debugAnchorsEnabled() && result.best) {
          current.debugBestArcs.push({ tileSeq: result.best.editedArc, color: DEBUG_ARC_COLOR });
        }
        rebuildOverlay();
        status(candidateStatus(current));
      }).catch(function(error) {
        if (cancelled()) return;
        current.pending = false;
        current.candidate = null;
        try { console.error("Route drag search failed", error); } catch (_) {}
        rebuildOverlay();
        status(candidateStatus(current));
      });
    }

    function markShown(current) {
      current.shown = current.candidate ? { candidate:current.candidate, since:nowMs() } : null;
    }

    // Leaving a tile: a preview shown long enough becomes the one a release
    // that follows at once still applies. A brief one does not displace it.
    function leaveShown(current) {
      const now = nowMs();
      if (current.shown && now - current.shown.since >= RELEASE_SLIP_MS) {
        current.held = { candidate:current.shown.candidate, since:current.shown.since, until:now };
      }
      current.shown = null;
    }

    // What a release applies: the preview on screen, unless it has only just
    // replaced (or been replaced by nothing after) one the player had been
    // looking at, in which case that one.
    function candidateAtRelease(current) {
      const now = nowMs(), held = current.held;
      const settled = current.shown && now - current.shown.since >= RELEASE_SLIP_MS;
      if (!settled && held && now - held.until < RELEASE_SLIP_MS) return held.candidate;
      return current.candidate;
    }

    function updateCandidate(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        drag.moved = true;
        overlay.classList.add("route-edit-dragging");
        setOldRouteDimmed(drag.route.id, true);
      }

      event.preventDefault();
      event.stopPropagation();
      drag.mousePoint = clientToSvgPoint(overlay, event.clientX, event.clientY);
      const tile = clientToTile(overlay, event.clientX, event.clientY);
      if (!tile || (drag.target && sameTile(tile, drag.target))) {
        // Snapped tile hasn't changed, so no new search is needed -- but the
        // marker still needs to keep tracking the cursor along the candidate
        // route (see closestPointOnPath), so redraw with the new mouse point.
        if (tile && drag.candidate) rebuildOverlay();
        return;
      }

      leaveShown(drag);
      drag.target = tile;
      drag.candidate = null;
      startCandidateSearch(drag, tile);
    }

    function finishDrag(event, cancelled) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const current = drag;
      try { overlay.releasePointerCapture(event.pointerId); } catch (_) {}

      if (cancelled) {
        current.searchSerial++;
        drag = null;
        overlay.classList.remove("route-edit-dragging");
        setOldRouteDimmed(current.route.id, false);
        status(current.oldStatus);
        rebuildOverlay();
        return;
      }

      if (!current.moved) {
        current.searchSerial++;
        drag = null;
        overlay.classList.remove("route-edit-dragging");
        rebuildOverlay();
        // A tap on a place's name, which lies over the lines, opened its board.
        if (window.placeNameTook && window.placeNameTook()) return;
        // A press on a bus, which drives on its route's line, follows the
        // bus (maps/bus-follow.js; it leaves stops and drawing their taps).
        if (window.GoodServiceBusFollow && window.GoodServiceBusFollow.tapAt(event.clientX, event.clientY)) return;
        const tile = (window.schematicTapStop && window.schematicTapStop(event.clientX, event.clientY, event.pointerType)) ||
          clientToTile(map, event.clientX, event.clientY);
        if (tile) {
          if (typeof handleMapTileClick === "function") handleMapTileClick(tile[0], tile[1], map);
          else onTileClick(tile[0], tile[1], map);
        }
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const candidate = candidateAtRelease(current);
      current.searchSerial++;
      drag = null;
      overlay.classList.remove("route-edit-dragging");
      setOldRouteDimmed(current.route.id, false);
      rebuildOverlay();

      if (!candidate) {
        const conflicting = routes.find(r => r.id === current.route.__blockedDuplicateId);
        if (conflicting && typeof explainDuplicateRoute === "function") explainDuplicateRoute(conflicting);
        current.route.__blockedDuplicateId = null;
        const reason = current.removeStop
          ? "That stop cannot be removed through the selected tile; the route was left unchanged."
          : "That drag cannot form a legal route through the selected tile; the route was left unchanged.";
        // The reason beside the release tile, and only there (DECISIONS.md
        // 2026-11-30); the status line shows what it did before the drag.
        // A duplicate route keeps its notice, and its status line as before.
        const tile = current.target;
        // Counted for playtests like the drawing refusals (maps/playtest-log.js).
        if (window.GoodServicePlaytestLog) window.GoodServicePlaytestLog.countRefusal(conflicting ? "dragDuplicate" : current.removeStop ? "dragRemoveStop" : "dragIllegal");
        if (!conflicting && tile && typeof showRefusalAt === "function" && showRefusalAt(tile[0], tile[1], reason)) {
          status(current.oldStatus);
          return;
        }
        if (!conflicting && typeof showBlockedActionHint === "function") { status(current.oldStatus); showBlockedActionHint(reason); return; }
        status(reason);
        return;
      }

      status(current.oldStatus);
      if (!commitCandidate(current.route, candidate)) {
        status("The dragged route is unchanged.");
        rebuildOverlay();
      }
    }

    overlay.addEventListener("pointermove", updateCandidate);
    overlay.addEventListener("pointerup", function(event) { finishDrag(event, false); });
    overlay.addEventListener("pointercancel", function(event) { finishDrag(event, true); });
    // Pointer capture can be revoked by the browser without a pointerup or
    // pointercancel ever firing (an interrupted touch gesture, another
    // element requesting capture, etc.) -- without this, that leaves `drag`,
    // the black target marker, and "route-edit-dragging" stuck forever.
    // finishDrag() already no-ops safely if `drag` was already cleared.
    overlay.addEventListener("lostpointercapture", function(event) { finishDrag(event, true); });

    new MutationObserver(function(mutations) {
      if (mutations.some(function(m) {
        return m.attributeName === "viewBox" || m.attributeName === "preserveAspectRatio";
      })) {
        syncViewBox();
        if (drag) rebuildOverlay();
      }
    }).observe(map, { attributes:true, attributeFilter:["viewBox", "preserveAspectRatio"] });

    if (typeof renderMap === "function") {
      const originalRenderMapForRouteEdit = renderMap;
      renderMap = function() {
        // Visibility can change while a pointer is captured (including via
        // keyboard or touch). Never commit an edit to a now-hidden route.
        if (drag && !routeDraggable(drag.route)) finishDrag({pointerId:drag.pointerId}, true);
        const result = originalRenderMapForRouteEdit.apply(this, arguments);
        // renderMap() wipes and rebuilds every child of #map from scratch
        // (see its own comment in game_with_real_city-8.html), including
        // whatever inline dimming setOldRouteDimmed applied -- and nothing
        // about an in-progress drag stops something else in the live game
        // (a bus event, a timetable refresh) from calling renderMap() while
        // the player is still dragging. Without re-applying it here, the
        // old route's fade was only ever visible until the next unrelated
        // render happened to run, sometimes within the same drag gesture.
        if (drag && drag.moved) setOldRouteDimmed(drag.route.id, true);
        if (!drag) rebuildOverlay();
        return result;
      };
    }

    // Test-only, mirrors the earlier __ROUTE_DRAG_EDIT_TEST__ exposure above
    // -- appendPreviewPath and the injected <style> text are only defined
    // inside THIS closure (built fresh per initRouteDragEdit() call), so a
    // test exercising them directly (rather than through a full simulated
    // drag) needs its own hook here.
    if (typeof window !== "undefined" && window.__ROUTE_DRAG_EDIT_TEST__) {
      window.__routeDragEditOverlayTestApi = {
        overlay: overlay,
        appendPreviewPath: appendPreviewPath,
        appendPreviewWithMarker: appendPreviewWithMarker,
        overlayStyleText: style.textContent
      };
    }

    syncViewBox();
    rebuildOverlay();
  }
})();
