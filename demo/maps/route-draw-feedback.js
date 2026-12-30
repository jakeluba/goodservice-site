/* Immediate feedback while drawing a route (see CLAUDE.md, "Immediate
   feedback for every input" and "The game's state is always clear").

   - A tapped starting stop gets a marker on the next frame, in the colour
     the route will get (draftRouteColor), as do the draft line and rings,
     before the map redraw that starts the draft; the marker stays for as long
     as that route is being drawn.
   - A tap that extends the draft marks its tile with a pulsing ring until
     the path search and redraw finish.
   - A tap that closes the loop gets a wider pulsing ring round the start
     stop (the plain one would sit exactly on the start marker and show
     nothing) and "Closing route…", painted before the close itself runs:
     the close (path back, checks, the route, its bus, the redraw) is one
     long task on a slow phone (DECISIONS.md 2026-12-01, "The closing tap
     answers on the next frame").
   - A press on a stop is marked on the next frame after the pointerdown,
     before the click that acts on it: the start marker if no route is being
     drawn, else the pending ring. It is visual only (the click still does
     everything) and goes when the click arrives, when the press moves away
     (a pan) or is cancelled, or soon after a release with no click
     (DECISIONS.md 2026-12-13, "A stop tap answers on the press").
   - A short label beside the cancel button says that a route is being drawn,
     from which stop, and when a path is being found. On narrow screens the
     status line is hidden, so this is the only text cue there.

   Game rules and the search itself are unchanged: this wraps
   handleMapTileClick and onTileClickCooperative (every tap path calls them
   by their global names) and redraws only its own small group in
   #mapDynamic. */
(function() {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  let group = null, pending = null, startToken = 0, label = null, shownStart = null;
  // A pressed stop before its click: { col, row, x, y, id, draft }. Visual
  // only. `draft` is the draft (or null) the press was made in: a cue whose
  // draft has since been cancelled, closed or replaced is dropped (review of
  // #437: cancelling with a press held turned its ring into a start marker).
  let press = null;

  function css() {
    if (document.getElementById("routeDrawFeedbackCss")) return;
    const style = document.createElement("style");
    style.id = "routeDrawFeedbackCss";
    style.textContent = [
      "#routeDrawFeedback{pointer-events:none}",
      // The route's own colour (draftRouteColor); the start ring has the same
      // geometry as drawStopNode's, so the two read as one marked stop.
      "#routeDrawFeedback .draw-start{fill:var(--draw-color,#EAF2F5);fill-opacity:.22;stroke:var(--draw-color,#EAF2F5);stroke-width:2;transform-box:fill-box;transform-origin:center}",
      "#routeDrawFeedback .draw-start.pop{animation:draw-start-pop .18s ease-out}",
      "#routeDrawFeedback .draw-pending{fill:none;stroke:var(--draw-color,#EAF2F5);stroke-width:2;stroke-dasharray:6 5;animation:draw-pending .7s ease-in-out infinite alternate}",
      // Wider than the stop marker and its platform, so it reads as new.
      "#routeDrawFeedback .draw-closing{stroke-width:3;animation-name:draw-closing}",
      "@keyframes draw-closing{from{opacity:.6}to{opacity:1}}",
      "@keyframes draw-start-pop{from{transform:scale(.55)}to{transform:scale(1)}}",
      "@keyframes draw-pending{from{opacity:.35}to{opacity:1}}",
      "@media (prefers-reduced-motion:reduce){#routeDrawFeedback .draw-start.pop,#routeDrawFeedback .draw-pending{animation:none}}",
      "#drawStateLabel{display:none;align-items:center;gap:6px;white-space:nowrap;color:var(--text,#f2efe7);font:600 var(--ui-small-text-size,12px)/1 var(--sans,sans-serif)}",
      "#drawStateLabel.active{display:inline-flex}",
      // The route's badge as on the rail: its colour, the number it will get.
      "#drawStateLabel::before{content:attr(data-route);flex:none;width:22px;height:22px;border-radius:50%;background:var(--draw-color,#EAF2F5);color:#111310;font:700 13px/22px var(--sans,sans-serif);text-align:center}",
      "#drawStateLabel.searching{color:var(--muted,#a1a69c)}",
    ].join("\n");
    document.head.appendChild(style);
  }

  function layer() {
    const dyn = document.getElementById("mapDynamic");
    if (!dyn) return null;
    if (!group) {
      group = document.createElementNS(NS, "g");
      group.id = "routeDrawFeedback";
    }
    // Keep it above buses and passengers.
    if (group.parentNode !== dyn || dyn.lastChild !== group) dyn.appendChild(group);
    return group;
  }

  // The stop's node id and its platform's centre, as drawStopNode draws
  // them; other tiles use their own centre.
  function stopNode(col, row) { return stopName(col, row) || null; }
  function shortName(id) { return typeof window.stopPlaceLabel === "function" ? window.stopPlaceLabel(id) : id; }
  function centre(col, row) {
    const id = stopNode(col, row);
    const fp = id && typeof stopFootprintRect === "function" ? stopFootprintRect(id) : null;
    return fp ? { x: fp.cx, y: fp.cy } : cellCenter(col, row);
  }

  function circle(cls, col, row, r) {
    const c = centre(col, row);
    const el = document.createElementNS(NS, "circle");
    el.setAttribute("class", cls);
    el.setAttribute("cx", c.x.toFixed(1));
    el.setAttribute("cy", c.y.toFixed(1));
    el.setAttribute("r", String(r));
    return el;
  }

  function stopName(col, row) {
    try { return STOP_TILE_TO_NAME[col + "," + row] || ""; } catch (err) { return ""; }
  }

  function currentDrawing() {
    try { return drawing; } catch (err) { return null; }
  }

  // Redraws the feedback group and label from the current state.
  function update() {
    const g = layer();
    const color = typeof draftRouteColor === "function" ? draftRouteColor() : "#EAF2F5";
    if (g) g.style.setProperty("--draw-color", color);
    const d = currentDrawing();
    if (press && press.draft !== d) press = null;
    const start = d ? d.tileSeq[0] : pending && pending.kind === "start" ? [pending.col, pending.row] :
      press && !pending ? [press.col, press.row] : null;
    const startKey = start ? start[0] + "," + start[1] : null;
    const searching = !!(d && pending && (pending.kind === "target" || pending.kind === "close"));
    const closing = searching && pending.kind === "close";
    if (g) {
      while (g.firstChild) g.removeChild(g.firstChild);
      if (start) {
        // Pop once when a stop is first selected, not on every redraw.
        g.appendChild(circle(startKey === shownStart ? "draw-start" : "draw-start pop", start[0], start[1], 17));
      }
      if (closing) g.appendChild(circle("draw-pending draw-closing", start[0], start[1], 31));
      else if (searching) g.appendChild(circle("draw-pending", pending.col, pending.row, 17));
      else if (d && press && !pending) {
        g.appendChild(closesLoop(press.col, press.row) ? circle("draw-pending draw-closing draw-press", start[0], start[1], 31) :
          circle("draw-pending draw-press", press.col, press.row, 17));
      }
    }
    shownStart = startKey;
    if (!label) {
      const cancel = document.getElementById("cancelBtn");
      if (cancel && cancel.parentNode) {
        label = document.createElement("span");
        label.id = "drawStateLabel";
        label.setAttribute("role", "status");
        // One framed section with the ×, in the route's colour.
        const section = document.createElement("span");
        section.id = "drawStateSection";
        cancel.parentNode.insertBefore(section, cancel);
        section.append(label, cancel);
      }
    }
    if (label) {
      label.parentNode.style.setProperty("--draw-color", color);
      label.setAttribute("data-route", typeof routeNumberOf === "function" ? routeNumberOf({ color: color }) : "");
      const name = start ? shortName(stopName(start[0], start[1])) : "";
      label.classList.toggle("active", !!start);
      label.classList.toggle("searching", searching);
      label.textContent = !start ? "" : closing ? "Closing route…" : searching ? "Finding path…" : "New route";
      label.title = start ? "Drawing a route from " + name + ". Tap the next stop or road; × cancels." : "";
    }
  }

  function afterPaint(fn) {
    requestAnimationFrame(function() { setTimeout(fn, 0); });
  }

  // Would this tap close the loop (the game's own tapClosesLoop)? A tap on
  // the start with fewer than two stops is refused at once instead.
  function closesLoop(col, row) {
    const d = currentDrawing();
    try { return !!d && d.stopsVisited.size >= 2 && tapClosesLoop(col, row); } catch (err) { return false; }
  }

  window.addEventListener("load", function() {
    if (typeof handleMapTileClick !== "function" || typeof onTileClickCooperative !== "function" ||
        typeof renderMap !== "function") return;
    css();
    const original = handleMapTileClick, cooperative = onTileClickCooperative;
    // A close waiting for its cue to be painted. A later tap runs it first,
    // so taps keep their order; a cancel or a new level drops it.
    let deferredClose = null;
    const flushClose = function() { if (deferredClose) deferredClose(); };

    // The press cue. Only a stop the tap could act on: any stop while
    // drawing, else a stop when another route may still be drawn.
    const PRESS_SLOP_PX = 8;
    const clearPress = function(id) {
      if (!press || (id != null && press.id !== id)) return;
      press = null;
      update();
    };
    // A finger held on a stop becomes a peek at its place's board
    // (maps/timetable-overlay.js, DECISIONS.md 2026-12-25): the press no
    // longer starts a route, so its cue goes.
    window.routeDrawPressCancel = function() { clearPress(); };
    const mapWrap = document.getElementById("mapWrap"), mapSvg = document.getElementById("map");
    if (mapWrap && mapSvg) {
      mapWrap.addEventListener("pointerdown", function(e) {
        if (press) clearPress();
        if (!e.isPrimary || e.button !== 0) return;
        // A press on a place's name opens its board (maps/timetable-overlay.js).
        if (window.placeNameAt && window.placeNameAt(e.clientX, e.clientY, e.pointerType)) return;
        let tile = null;
        try {
          const marker = e.target && e.target.closest && e.target.closest("#map .stop-marker");
          const gp = marker ? GRID_NODES[marker.getAttribute("data-stop")] : null;
          if (gp) tile = [gp[0], gp[1]];
          else if (e.target && e.target.closest && e.target.closest("#mapWrap > svg")) {
            const t = (window.schematicTapStop && window.schematicTapStop(e.clientX, e.clientY, e.pointerType)) ||
              clientToTile(mapSvg, e.clientX, e.clientY);
            if (t && stopName(t[0], t[1])) tile = t;
          }
        } catch (err) { tile = null; }
        if (!tile || (!currentDrawing() && routes.length >= MAX_ROUTES)) return;
        press = { col: tile[0], row: tile[1], x: e.clientX, y: e.clientY, id: e.pointerId, draft: currentDrawing() };
        update();
      }, true);
      window.addEventListener("pointermove", function(e) {
        if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP_PX) clearPress();
      }, true);
      window.addEventListener("pointercancel", function(e) { clearPress(e.pointerId); }, true);
      // The click follows the release in the same input; a release with no
      // click on the map (a long press, a drag) clears the cue soon after.
      window.addEventListener("pointerup", function(e) {
        if (!press || e.pointerId !== press.id) return;
        const mine = press;
        setTimeout(function() { if (press === mine) clearPress(); }, 400);
      }, true);
    }

    window.handleMapTileClick = function(col, row, svgEl) {
      if (press) { press = null; update(); }  // the tap's own feedback takes over below
      let cell = null;
      try { cell = cellAt(col, row); } catch (err) {}
      const road = !!cell && cell.surfaceType === SURFACE_ROAD;
      if (!currentDrawing()) {
        // Starting a route: show the stop as selected first, then start the
        // draft (and its map redraw) once that frame has been painted.
        if (road && stopName(col, row) && routes.length < MAX_ROUTES) {
          const token = ++startToken;
          pending = { kind: "start", col: col, row: row };
          update();
          afterPaint(function() {
            if (token !== startToken) return;
            pending = null;
            if (!currentDrawing()) original(col, row, svgEl);
            update();
          });
          return;
        }
        return original(col, row, svgEl);
      }
      startToken++;
      flushClose();
      if (road) {
        const closing = closesLoop(col, row);
        pending = { kind: closing ? "close" : "target", col: col, row: row };
        update();
        if (closing) {
          const d = currentDrawing(), mine = pending;
          const run = function() {
            if (deferredClose !== run) return;
            deferredClose = null;
            if (currentDrawing() === d) return original(col, row, svgEl);
            if (pending === mine) { pending = null; update(); }
          };
          deferredClose = run;
          afterPaint(run);
          return;
        }
      }
      return original(col, row, svgEl);
    };

    // The tap's search and redraw: the pending ring stays until they finish.
    window.onTileClickCooperative = function() {
      const mine = pending && (pending.kind === "target" || pending.kind === "close") ? pending : null;
      const result = cooperative.apply(this, arguments);
      const done = function() { if (mine && pending === mine) { pending = null; update(); } };
      if (result && typeof result.then === "function") result.then(done, done); else done();
      return result;
    };

    // Cancelling, closing, level loads and resets all end with a map redraw.
    const originalRender = renderMap;
    renderMap = function() {
      const out = originalRender.apply(this, arguments);
      update();
      return out;
    };
    update();
  });
})();
