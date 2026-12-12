/* Route-drag browser/pathfinder support: road-tile snapping for the drag
   overlay, and the detour search behind every drag (routeDragFindDetour /
   routeDragFindDetourAsync), which maps/route-drag-edit.js drives.
   See docs/ROUTE_DRAG_EDIT.md. */
(function() {
  "use strict";

  if (typeof window.clientToSvgPoint !== "function") {
    window.clientToSvgPoint = function(svg, clientX, clientY) {
      if (!svg || typeof svg.getScreenCTM !== "function") return null;
      const m = svg.getScreenCTM();
      if (!m) return null;
      const a = Number(m.a), b = Number(m.b), c = Number(m.c), d = Number(m.d);
      const e = Number(m.e) || 0, f = Number(m.f) || 0;
      const det = a * d - b * c;
      const x = Number(clientX), y = Number(clientY);
      if (![a, b, c, d, det, x, y].every(Number.isFinite) || Math.abs(det) < 1e-12) return null;
      const dx = x - e, dy = y - f;
      return {
        x: (d * dx - c * dy) / det,
        y: (-b * dx + a * dy) / det
      };
    };
  }

  let baseClientToTile = null;
  let snappedClientToTile = null;
  let cachedCityTiles = null;
  let cachedRoadTiles = [];

  function resolveBaseClientToTile() {
    if (baseClientToTile) return baseClientToTile;
    const fn = window.clientToTile;
    if (typeof fn === "function" && fn !== snappedClientToTile) baseClientToTile = fn;
    return baseClientToTile;
  }

  function currentRoadTiles() {
    let city = null;
    try { city = CITY_TILES; } catch (_) {}
    if (!city || !Number.isFinite(city.minCol) || !Number.isFinite(city.maxCol) ||
        !Number.isFinite(city.minRow) || !Number.isFinite(city.maxRow)) return null;
    if (city === cachedCityTiles) return cachedRoadTiles;

    const roads = [];
    for (let row = city.minRow; row <= city.maxRow; row++) {
      for (let col = city.minCol; col <= city.maxCol; col++) {
        let cell = null;
        try { cell = cellAt(col, row); } catch (_) {}
        if (cell && cell.surfaceType === SURFACE_ROAD) roads.push([col, row]);
      }
    }
    cachedCityTiles = city;
    cachedRoadTiles = roads;
    return roads;
  }

  window.routeDragNearestRoadTile = function(svg, clientX, clientY, maxDistanceTiles) {
    const base = resolveBaseClientToTile();
    if (!base) return null;
    const raw = base(svg, clientX, clientY);
    const point = window.clientToSvgPoint(svg, clientX, clientY);
    if (!point) return raw;

    const roads = currentRoadTiles();
    if (!roads || !roads.length) {
      if (!raw) return null;
      let cell = null;
      try { cell = cellAt(raw[0], raw[1]); } catch (_) {}
      return cell && cell.surfaceType === SURFACE_ROAD ? raw : null;
    }

    let best = null, bestD2 = Infinity;
    roads.forEach(function(tile) {
      // Measure the drawing limit from the road tile's edge, in map units,
      // so it stays two tiles at every zoom and includes diagonal distance.
      if (Number.isFinite(maxDistanceTiles)) {
        const dx = Math.max(tile[0]*TILE-point.x, 0, point.x-(tile[0]+1)*TILE);
        const dy = Math.max(tile[1]*TILE-point.y, 0, point.y-(tile[1]+1)*TILE);
        if (Math.hypot(dx,dy) > (maxDistanceTiles+1e-6)*TILE) return;
      }
      const center = cellCenter(tile[0], tile[1]);
      const dx = center.x - point.x, dy = center.y - point.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2 - 1e-9 ||
          (Math.abs(d2 - bestD2) <= 1e-9 && best &&
           (tile[1] < best[1] || (tile[1] === best[1] && tile[0] < best[0])))) {
        best = [tile[0], tile[1]];
        bestD2 = d2;
      }
    });
    return best;
  };

  function installRoadSnap() {
    if (window.__routeDragRoadSnapInstalled) return;
    const base = resolveBaseClientToTile();
    if (!base) return;
    snappedClientToTile = function(svg, clientX, clientY) {
      let drawingNow = false;
      try { drawingNow = !!drawing; } catch (_) {}
      // Drag editing and active new-route drawing share the same road snap.
      // Before a route has started, ordinary map clicks keep their original
      // exact tile semantics so starting a route still requires clicking a
      // real stop rather than snapping an arbitrary nearby point onto one.
      if (svg && svg.id === "map" && drawingNow) {
        if (window.mapViewIsPanning && window.mapViewIsPanning()) return null;
        return window.routeDragNearestRoadTile(svg, clientX, clientY, 2);
      }
      if (svg && svg.id === "mapRouteEdit") {
        return window.routeDragNearestRoadTile(svg, clientX, clientY);
      }
      return base.apply(this, arguments);
    };
    try { clientToTile = snappedClientToTile; } catch (_) {}
    window.clientToTile = snappedClientToTile;
    window.__routeDragRoadSnapInstalled = true;
  }

  window.addEventListener("load", installRoadSnap);

  // ---------------------------------------------------------------------
  // Detour search.
  //
  // A drag asks for the old route, changed as little as possible and as
  // close to the grabbed point as possible, so that it passes the dropped
  // tile T. Every result is the old loop with one new arc spliced in: the arc
  // leaves the old route at one tile, passes T, and rejoins the old route at
  // a later tile; the old route between those two tiles is dropped. The
  // search finds the two tiles and the arc together. It minimises
  //
  //   cost = driving time of the new arc
  //        + driving time of the old route across the "span": the shortest
  //          stretch of old route that holds both the grabbed edge and the
  //          part being dropped
  //
  // So a short arc that swaps out the grabbed street, and a short side trip
  // from the next junction that drops nothing, compete on the same scale,
  // and a change far along the route from the grab pays for that distance.
  // Driving time is the route time model itself (cycleTimeHead/cycleTimeTail).
  //
  // It is one best-first search (A*). Every old-route tile is a place to
  // leave from, charged for the span behind it, and a place to rejoin,
  // charged for the span ahead. Complete results therefore pop cheapest
  // first; each goes through the full route legality check (plan.validate)
  // and the first that passes is the answer.
  //
  // Moves come from validNextTilesFor, the same rule ordinary drawing uses.
  // The new arc may not drive an old-route step or serve an old-route stop:
  // where it would follow the old route it leaves or rejoins at a different
  // tile instead. (T already on the route is the exception, below.)
  // ---------------------------------------------------------------------

  // Two limits at which a search gives up and reports no route. Results are
  // checked cheapest first, so neither changes which legal result wins.
  // MAX_VALIDATIONS: the first 64 results were all refused by the full
  // legality check. MAX_EXPANSIONS: a backstop on total work; the largest
  // search on the shipped maps is a fifth of it.
  const MAX_VALIDATIONS = 64;
  const MAX_EXPANSIONS = 100000;

  function detourSearchAvailable() {
    return typeof validNextTilesFor === "function" &&
      typeof advanceConnectionCommitment === "function" &&
      typeof distanceSinceLastTurn === "function" &&
      typeof cycleTimeHead === "function" && typeof cycleTimeTail === "function" &&
      typeof MIN_TURN_SPACING_TILES === "number";
  }

  function tileKey(t) { return t[0] + "," + t[1]; }
  function stepKey(a, b) { return a[0] + "," + a[1] + ">" + b[0] + "," + b[1]; }
  function sameTile(a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1]; }
  function stopAt(t) { return STOP_TILE_TO_NAME[t[0] + "," + t[1]] || null; }

  // Route time added by turning at v (coming from u, leaving to w), and by
  // driving v -> w after that turn, including any stop at w.
  function turnTime(u, v, w) { return cycleTimeTail(0, u, v, w) - cycleTimeTail(0, u, v, null); }
  function stepTime(u, v, w) {
    return turnTime(u, v, w) + cycleTimeHead(0, v, w) + cycleTimeTail(0, v, w, null);
  }

  // plan: { cycle, edgeIndex, target, targets, removedStop, validate }
  //   cycle      the old route's tiles, once round (no repeated closing tile)
  //   edgeIndex  the grabbed edge is cycle[edgeIndex] -> cycle[edgeIndex + 1]
  //   validate   function({leftIdx, rightIdx, arc}) -> candidate or null;
  //              arc is the new tiles after cycle[leftIdx], ending on
  //              cycle[rightIdx]
  // Returns { step, hasWork, stats }, or null when there is nothing to
  // search. step() returns { done, value }.
  function makeDetourSearch(plan) {
    if (!detourSearchAvailable() || !plan || !plan.cycle || plan.cycle.length < 3 || !plan.target) return null;
    const cycle = plan.cycle, n = cycle.length, e = ((plan.edgeIndex % n) + n) % n;
    const target = plan.target;
    // A drop that aims at a street gives several tiles the arc may pass
    // instead of one (targets, the dropped tile first). None is on the route.
    const targets = plan.targets && plan.targets.length > 1 ? plan.targets : [target];

    // Positions along the old route, counted from the grabbed edge: 0 and
    // below run backwards from its first tile, 1 and above forwards from its
    // second. The loop is cut opposite the grab, so that tile never moves.
    const posMin = -Math.floor((n - 2) / 2), posMax = posMin + n - 1;
    function idxAt(pos) { return (((e + pos) % n) + n) % n; }
    const posOfTile = new Map();
    for (let pos = posMin; pos <= posMax; pos++) posOfTile.set(tileKey(cycle[idxAt(pos)]), pos);

    // Junction-connection state of the old route on arrival at each tile.
    const connAt = new Array(n);
    let active = [];
    for (let i = 0; i < n; i++) {
      active = advanceConnectionCommitment(active, cycle[i], cycle[(i + 1) % n]);
      if (active === null) return null;
      connAt[(i + 1) % n] = active;
    }

    // Old-route driving time from posMin to each position.
    const oldTime = new Map(), stopPos = new Map();
    let total = 0;
    for (let pos = posMin; pos <= posMax; pos++) {
      const i = idxAt(pos);
      if (pos > posMin) total += stepTime(cycle[(i - 2 + n) % n], cycle[(i - 1 + n) % n], cycle[i]);
      oldTime.set(pos, total);
      const stop = stopAt(cycle[i]);
      if (stop) stopPos.set(stop, pos);
    }
    // The span runs from the leaving tile, or the grabbed edge if that comes
    // first, to the rejoining tile, or the grabbed edge if that comes last.
    // leaveCost + joinCost is its old driving time (plus the constant total).
    function leaveCost(pos) { return total - oldTime.get(Math.min(pos, 1)); }
    function joinCost(pos) { return oldTime.get(Math.max(pos, 0)); }
    // The least any arc that left at pos still has to pay to rejoin.
    function joinBound(pos) { return oldTime.get(Math.max(Math.min(pos + 1, posMax), 0)); }
    // Every step costs at least the plain driving time of one tile.
    const minStep = typeof TILES_PER_SIM_MINUTE === "number" && TILES_PER_SIM_MINUTE > 0
      ? 1 / TILES_PER_SIM_MINUTE : 0;

    // With several tiles to aim at, two things must not decide which the
    // arc passes, so a finished arc is charged for them:
    //  - a stop on one of them. Stopping takes time the tile across the road
    //    does not, so an arc that serves no aimed stop is charged the longest
    //    aimed stop's time, and one that serves a shorter one the difference;
    //  - a near tie, which goes to the dropped tile. An arc that does not
    //    pass the dropped tile is charged what one junction can cost (the
    //    wait at a signal, the largest single delay in the time model).
    // What counts is what the whole arc passes, so each node carries whether
    // its arc has passed the dropped tile (onDropped) and the longest aimed
    // stop it has served (stopServed), and the charge is added at the end.
    function stoppingTime(tile) {
      if (!stopAt(tile)) return 0;
      const next = typeof tileNeighborsOut === "function" ? tileNeighborsOut(tile[0], tile[1])[0] : null;
      return cycleTimeTail(0, tile, tile, null) +
        (next ? cycleTimeHead(0, tile, next) - cycleTimeHead(0, next, next) : 0);
    }
    const aimed = new Map();  // tile -> its place in targets
    if (targets.length > 1) targets.forEach(function(t, i) { aimed.set(tileKey(t), i); });
    const stopTimes = targets.map(stoppingTime);
    const longestStop = Math.max.apply(null, stopTimes);
    const nearTie = typeof CITY_SIGNAL_DELAY === "number" ? CITY_SIGNAL_DELAY : 0;
    function aimCharge(node) {
      if (!aimed.size) return 0;
      return (node.onDropped ? 0 : nearTie) + longestStop - node.stopServed;
    }
    // The least of that charge an arc can still end up with: it only falls
    // by driving on to an aimed tile it has not yet passed.
    function aimChargeBound(node) {
      const now = aimCharge(node);
      if (now <= 0) return 0;
      let nearest = Infinity;
      targets.forEach(function(t, i) {
        if ((i === 0 && !node.onDropped) || stopTimes[i] > node.stopServed) {
          nearest = Math.min(nearest, Math.abs(node.tile[0] - t[0]) + Math.abs(node.tile[1] - t[1]));
        }
      });
      return Math.min(now, nearest * minStep);
    }

    const removedPos = plan.removedStop ? stopPos.get(plan.removedStop) : null;
    if (plan.removedStop && removedPos === undefined) return null;

    // T already on the old route: the route is cut short at T. T is then the
    // fixed end of the dropped part on its own side of the grab, and the new
    // arc may use the old route between the grab and T to reach or leave it
    // (those steps are part of what is being replaced).
    const targetPos = posOfTile.has(tileKey(target)) ? posOfTile.get(tileKey(target)) : null;
    let pinned = null;
    if (targetPos !== null) {
      if (targetPos === 0 || targetPos === 1) return null;  // still on the grabbed edge
      pinned = targetPos > 0 ? "right" : "left";
    }
    function stepOpen(pos) {  // the old step from pos to pos + 1
      return (pinned === "right" && pos >= 1 && pos < targetPos) ||
             (pinned === "left" && pos >= targetPos && pos < 0);
    }
    function stopOpen(pos) {
      return (pinned === "right" && pos >= 1 && pos <= targetPos) ||
             (pinned === "left" && pos > targetPos && pos <= 0);
    }

    const closedSteps = new Set(), closedStops = new Set();
    for (let pos = posMin; pos <= posMax; pos++) {
      const i = idxAt(pos), stop = stopAt(cycle[i]);
      if (!stepOpen(pos)) closedSteps.add(stepKey(cycle[i], cycle[(i + 1) % n]));
      if (stop && !stopOpen(pos)) closedStops.add(stop);
    }
    if (plan.removedStop) closedStops.add(plan.removedStop);

    // A removed stop must lie in the dropped part; with T on the route, the
    // dropped part must also hold the grabbed edge.
    function sourceAllowed(pos) {
      if (removedPos !== null && pos >= removedPos) return false;
      if (pinned === "left") return pos === targetPos;
      return pinned !== "right" || pos <= 0;
    }
    function finishAllowed(pos, sourcePos) {
      if (pos <= sourcePos) return false;
      if (removedPos !== null && pos <= removedPos) return false;
      if (pinned === "right") return pos === targetPos;
      return pinned !== "left" || pos >= 1;
    }

    // Binary heap on rank (cost so far + least possible cost to come), ties
    // in insertion order.
    const heap = [];
    let pushed = 0;
    function before(a, b) { return a.rank < b.rank || (a.rank === b.rank && a.order < b.order); }
    function push(node) {
      node.order = pushed++;
      heap.push(node);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (before(heap[p], heap[i])) break;
        const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p;
      }
    }
    function pop() {
      const out = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && before(heap[l], heap[m])) m = l;
          if (r < heap.length && before(heap[r], heap[m])) m = r;
          if (m === i) break;
          const t = heap[i]; heap[i] = heap[m]; heap[m] = t; i = m;
        }
      }
      return out;
    }

    // A node is one tile of a new arc: { tile, parent, step, stop, sourceIdx,
    // sourcePos, conn, cost, rank, arrival }. arrival is 0 until the arc has
    // passed T, then the number of that arrival at T.
    function pushArc(node) {
      let toTarget = 0;
      if (!node.arrival) {
        toTarget = Infinity;
        for (let t = 0; t < targets.length; t++) {
          toTarget = Math.min(toTarget, Math.abs(node.tile[0] - targets[t][0]) + Math.abs(node.tile[1] - targets[t][1]));
        }
        toTarget *= minStep;
      } else {
        toTarget = aimChargeBound(node);
      }
      node.rank = node.cost + toTarget + joinBound(node.sourcePos);
      push(node);
    }
    // The path history validNextTilesFor needs: the last tiles of the arc,
    // far enough back for the turn spacing rule (MIN_TURN_SPACING_TILES
    // steps, not counting lane changes). Before its first tile the arc is
    // the old route itself.
    const tailSteps = Math.max(1, Math.ceil(MIN_TURN_SPACING_TILES));
    function tailOf(node) {
      const out = [node.tile];
      let x = node, oldIdx = node.sourceIdx;
      for (let steps = 0; steps < tailSteps && out.length <= n;) {
        let earlier;
        if (x.parent) { x = x.parent; earlier = x.tile; }
        else { oldIdx = (oldIdx - 1 + n) % n; earlier = cycle[oldIdx]; }
        if (typeof isLaneChangeHop !== "function" || !isLaneChangeHop(earlier, out[out.length - 1])) steps++;
        out.push(earlier);
      }
      return out.reverse();
    }
    // An arc may not drive a step or serve a stop twice. Each node holds the
    // step that reached it and the stop on its tile, so the arc's own path is
    // its chain of parents. These return the node where the arc already has
    // that step or stop, or null.
    function ownStep(node, step) {
      for (let x = node; x.parent; x = x.parent) if (x.step === step) return x;
      return null;
    }
    function ownStop(node, stop) {
      for (let x = node; x.parent; x = x.parent) if (x.stop === stop) return x;
      return null;
    }
    function mayNotRepeat(a, b) {
      return typeof directedTileStepReuseForbidden !== "function" || directedTileStepReuseForbidden(a, b);
    }
    // what is "s:<stop>" or "e:<step>".
    function ownHas(node, what) {
      return what.charAt(0) === "s" ? ownStop(node, what.slice(2)) : ownStep(node, what.slice(2));
    }

    // The drawing state validNextTilesFor reads. rejoinTile opens the old
    // step onto that tile (and its stop), to ask whether the arc may rejoin
    // the old route here. inTheWay collects the cases, described below,
    // where the arc's own path stopped a move: { at: the node there, what }.
    const inTheWay = [];
    function stateOf(node, tail, rejoinTile) {
      const openStep = rejoinTile ? stepKey(node.tile, rejoinTile) : null;
      const openStop = rejoinTile ? stopAt(rejoinTile) : null;
      return {
        tileSeq: tail,
        usedDirectedTileEdges: { has: function(k) {
          if (k === openStep) return false;
          if (closedSteps.has(k)) return true;
          const at = ownStep(node, k);
          // A step inside a junction may be driven twice; validNextTilesFor
          // lets that move through, so it is not in the way.
          if (at && node.arrival && !at.arrival && !node.secondChance && mayNotRepeat(at.parent.tile, at.tile)) {
            inTheWay.push({ at: at, what: "e:" + k });
          }
          return !!at;
        } },
        // size 0: an arc never "closes the loop" onto its own history.
        stopsVisited: { size: 0, has: function(stop) {
          if (stop === openStop) return false;
          if (closedStops.has(stop)) return true;
          const at = ownStop(node, stop);
          if (at) inTheWay.push({ at: at, what: "s:" + stop });
          return !!at;
        } },
        connectionState: node.conn
      };
    }
    // Two arcs at the same tile with the same key have the same moves ahead
    // of them, as far as the rule state validNextTilesFor reads goes. Arcs
    // past T are also kept apart by which arrival at T they continue.
    function keyOf(node, tail) {
      const prev = tail[tail.length - 2];
      const clearance = Math.min(MIN_TURN_SPACING_TILES, distanceSinceLastTurn(tail));
      return node.arrival + "|" + node.tile[0] + "," + node.tile[1] + "|" +
        prev[0] + "," + prev[1] + "|" + clearance + "|" + connKey(node.conn);
    }

    // An arc must rejoin after the tile it left from, so of two arcs with the
    // same key, one is redundant only if the other is no dearer AND left no
    // later (it can rejoin everywhere the first can).
    //
    // That holds for what the key covers. Two things it does not cover can
    // stop one arc where another with the same key would get through:
    //  - the full legality check looks at the whole route (it can refuse a
    //    copy of another route, say);
    //  - an arc may not repeat a step or a stop of its own path.
    // So a redundant arc is shelved, not thrown away, and comes back when the
    // arc it was shelved behind turns out to have been stopped by something
    // the shelved one does not share:
    //  - a refused result (refuse): every arc on the way to that result
    //    stops making others redundant, and all shelved behind them return;
    //  - a stop of its own (stuck): the arcs from the stopped one back to
    //    that stop are marked with it. They no longer make an arc without
    //    that stop redundant, and those shelved behind them return;
    //  - a step of its own way to T, met on the way back from T (stuck, the
    //    same): another way to T need not hold that step.
    //
    // The last case is limited on purpose. Finding the cheapest loop through
    // T that repeats no step is not a problem a search like this can solve
    // exactly in bounded time, and bringing arcs back for every repeated
    // step tries every way round every block. So an arc brought back for a
    // step is a second chance and does not earn one for the arcs behind it,
    // and an arc that meets its own step on the same side of T earns none.
    const settled = new Map(), shelved = new Map();
    function redundant(node) {
      const seen = settled.get(node.key);
      return !!seen && seen.some(function(other) {
        if (other.refused || other.cost > node.cost || other.sourcePos > node.sourcePos) return false;
        // An arc that has passed fewer of the aimed tiles has more to pay.
        if ((node.onDropped && !other.onDropped) || other.stopServed < node.stopServed) return false;
        // Arcs continuing the same arrival share their way to T, and with it
        // every step that can be in stuckOn.
        const sameWayToTarget = node.arrival !== 0 && node.arrival === other.arrival;
        if (other.stuckOn) {
          for (const what of other.stuckOn) {
            if (sameWayToTarget && what.charAt(0) === "e") continue;
            if (!ownHas(node, what)) return false;
          }
        }
        return true;
      });
    }
    function file(map, node) {
      const list = map.get(node.key);
      if (list) list.push(node); else map.set(node.key, [node]);
    }
    function refuse(arc) {
      for (let x = arc; x; x = x.parent) {
        if (x.refused) continue;
        x.refused = true;
        const behind = shelved.get(x.key);
        if (behind) { shelved.delete(x.key); behind.forEach(push); }
      }
    }
    // arc was stopped by `what`, which its own path has at node `at`.
    function stuck(arc, at, what) {
      // A step is always one of the way to T, which every arc past T on the
      // same arrival shares: start from the arrival at T itself.
      if (what.charAt(0) === "e") while (arc.parent && arc.parent.arrival) arc = arc.parent;
      const todo = [[arc, at]];
      while (todo.length) {
        const pair = todo.pop();
        for (let x = pair[0]; x && x !== pair[1]; x = x.parent) {
          if (!x.stuckOn) x.stuckOn = new Set();
          if (x.stuckOn.has(what)) continue;
          x.stuckOn.add(what);
          const behind = shelved.get(x.key);
          if (!behind) continue;
          const stay = [];
          behind.forEach(function(other) {
            const there = ownHas(other, what);
            if (!there) {
              if (what.charAt(0) === "e") other.secondChance = true;
              push(other);
              return;
            }
            // It holds the same step or stop, so it would be stopped the same
            // way and stays shelved. What is shelved behind its own path from
            // there on is in the position just handled.
            stay.push(other);
            if (there !== other) todo.push([other.parent, there]);
          });
          if (stay.length) shelved.set(x.key, stay); else shelved.delete(x.key);
        }
      }
    }

    // Whether an arc that ends on old tile cycle[i] can carry on along the
    // old route: every old step from there must fit the junction connection
    // the arc is in, until its state is the old route's own again.
    function connKey(conn) {
      return conn.map(function(st) { return st[0] + ":" + st[1]; }).sort().join(",");
    }
    function connectsOnward(node, i) {
      let conn = node.conn;
      for (let k = 0; k < n && connKey(conn) !== connKey(connAt[i] || []); k++) {
        conn = advanceConnectionCommitment(conn, cycle[i], cycle[(i + 1) % n]);
        if (conn === null) return false;
        i = (i + 1) % n;
      }
      return true;
    }

    const stats = { expansions: 0, validations: 0, arrivals: 0, gaveUp: false };
    function arcOf(node) {
      const out = [];
      for (let x = node; x && x.parent; x = x.parent) out.push([x.tile[0], x.tile[1]]);
      return out.reverse();
    }

    for (let pos = posMin; pos <= posMax; pos++) {
      if (!sourceAllowed(pos)) continue;
      const i = idxAt(pos);
      pushArc({ tile: cycle[i], parent: null, step: null, stop: null, onDropped: false, stopServed: 0,
                sourceIdx: i, sourcePos: pos,
                conn: connAt[i] || [], cost: leaveCost(pos),
                arrival: pinned === "left" ? ++stats.arrivals : 0 });  // pinned left: it starts on T
    }

    function step() {
      if (!heap.length) return { done: true, value: null };
      const node = pop();

      if (node.finish) {
        if (++stats.validations > MAX_VALIDATIONS) return { done: true, value: null };
        const candidate = plan.validate({
          leftIdx: node.from.sourceIdx, rightIdx: node.rightIdx, arc: arcOf(node.from),
          target: node.from.onDropped ? target : node.from.passed || target, cost: node.cost
        });
        if (candidate) return { done: true, value: candidate };
        refuse(node.from);
        return { done: false, value: null };
      }

      const tail = tailOf(node);
      node.key = keyOf(node, tail);
      if (redundant(node)) { file(shelved, node); return { done: false, value: null }; }
      file(settled, node);
      if (++stats.expansions > MAX_EXPANSIONS) { stats.gaveUp = true; return { done: true, value: null }; }

      // Arcs are continued past T in the order of the least they can still
      // cost, so the first to arrive need not give the cheapest result:
      // every arrival is continued, each searched on its own from T on.
      if (!node.arrival && node.parent) {
        const passed = targets.findIndex(function(t) { return sameTile(t, node.tile); });
        if (passed >= 0) {
          node.arrival = ++stats.arrivals;
          node.passed = targets[passed];
        }
      }
      const prev = tail[tail.length - 2];
      inTheWay.length = 0;

      // Past T and back on an old-route tile: the arc can end here if the
      // old route's next step is a legal move from it.
      if (node.arrival) {
        const pos = posOfTile.get(tileKey(node.tile));
        if (pos !== undefined && finishAllowed(pos, node.sourcePos)) {
          const i = idxAt(pos), nextOld = cycle[(i + 1) % n];
          const joins = validNextTilesFor(stateOf(node, tail, nextOld));
          if (joins.some(function(t) { return sameTile(t, nextOld); }) && connectsOnward(node, i)) {
            const cost = node.cost + turnTime(prev, node.tile, nextOld) + joinCost(pos) + aimCharge(node);
            push({ finish: true, from: node, rightIdx: i, cost: cost, rank: cost });
          }
        }
      }
      // With T on the route further on, T is where the arc ends.
      const moves = pinned === "right" && node.arrival ? [] : validNextTilesFor(stateOf(node, tail, null));
      inTheWay.forEach(function(blocker) { stuck(node, blocker.at, blocker.what); });
      for (let m = 0; m < moves.length; m++) {
        const next = moves[m];
        const conn = advanceConnectionCommitment(node.conn, node.tile, next);
        if (conn === null) continue;
        const aim = aimed.get(tileKey(next));
        pushArc({ tile: next, parent: node, step: stepKey(node.tile, next), stop: stopAt(next),
                  secondChance: node.secondChance, passed: node.passed,
                  onDropped: node.onDropped || aim === 0,
                  stopServed: aim === undefined ? node.stopServed : Math.max(node.stopServed, stopTimes[aim]),
                  sourceIdx: node.sourceIdx, sourcePos: node.sourcePos,
                  conn: conn, cost: node.cost + stepTime(prev, node.tile, next), arrival: node.arrival });
      }
      return { done: false, value: null };
    }

    return { step: step, hasWork: function() { return heap.length > 0; }, stats: stats };
  }

  function noteStats(search) {
    // Read by the "no legal reconnection found" trace in
    // maps/route-drag-edit.js.
    try { window.__routeDragLastSearchStats = search.stats; } catch (_) {}
  }

  // The whole search in one call, for tests and tools.
  window.routeDragFindDetour = function(plan) {
    const search = makeDetourSearch(plan);
    if (!search) return null;
    let value = null;
    while (search.hasWork()) {
      const result = search.step();
      if (result.done) { value = result.value; break; }
    }
    noteStats(search);
    return value;
  };

  // The same search in short slices, so the browser keeps drawing frames;
  // it stops as soon as isCancelled() says the drag has moved on.
  window.routeDragFindDetourAsync = function(plan, isCancelled) {
    const search = makeDetourSearch(plan);
    if (!search) return Promise.resolve(null);
    return new Promise(function(resolve) {
      function now() {
        return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      }
      function runSlice() {
        if (typeof isCancelled === "function" && isCancelled()) { resolve(null); return; }
        const started = now();
        let steps = 0;
        while (search.hasWork()) {
          const result = search.step();
          if (result.done) { noteStats(search); resolve(result.value); return; }
          if (++steps >= 250 || now() - started >= 6) { setTimeout(runSlice, 0); return; }
        }
        noteStats(search);
        resolve(null);
      }
      setTimeout(runSlice, 0);
    });
  };
})();
