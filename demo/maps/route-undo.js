/* Undo the last route edit (RELEASE_PLAN M1; early playtest: a misfired drag
   broke a route with no way back). One step: drawing a route, reshaping one
   by dragging, deleting one, or adding or taking off a bus. No scoring
   change: undo replays the difference through the game's own edits, so the
   network scores, re-times and moves its buses exactly as after any edit.

   - Before each committed edit the game calls record(kind, route): a
     snapshot of the routes (their ids, colours, route objects and bus
     counts) on this map.
   - undo() puts that snapshot back:
     - a route drawn since is removed (removeRoute: its buses finish in grey);
     - a route deleted since comes back with its number and colour, and gets
       its buses back through changeBuses (which may take a grey bus still
       on its way back); if the fleet has fewer free, it gets those;
     - a reshaped route takes its old shape back, its buses moving over as
       after a drag (beginBusRouteTransition);
     - a bus count goes back one bus at a time through changeBuses.
   - Applying a suggested network (Explore Networks) is one edit: recorded
     once before it replaces the network, its own reset and automatic bus
     allocations run quietly (review of #371).
   - Restoring a tried network (the Solution space chart's Restore) is one
     edit the same way ("Undo restoring a tried network"; maps/network-replace.js).
   - Not while a route is being drawn (the draft has its own ×), while a
     route is being dragged (its release would commit a shape for the route
     undo just replaced: review of #371), or while the planner's check runs. A level load clears it (clearLevelGuiForLoad), the
     same map loaded again included. */
(function() {
  "use strict";
  let snap = null, replaying = false;

  function level() { try { return sessionLevelPicks[currentLevelIndex]; } catch (e) { return null; } }
  function number(r) { try { return routeNumberOf(r); } catch (e) { return ""; } }
  const WORDS = { draw: "drawing route ", reshape: "reshaping route ", remove: "deleting route ",
    busAdd: "adding a bus to route ", busRemove: "taking a bus off route " };
  // Edits of the whole network, named without a route number.
  const WHOLE = { apply: "Undo applying the suggested network", restore: "Undo restoring a tried network" };

  // Called by the game just before it changes the network.
  function record(kind, routeWrapper) {
    if (replaying) return;
    const lv = level();
    if (!lv || typeof routes === "undefined") return;
    if (WHOLE[kind]) {
      snap = { level: lv, label: WHOLE[kind], routes: routes.map(function(r) { return { id: r.id, color: r.color, route: r.route, buses: r.buses, visible: r.visible }; }) };
      update();
      return;
    }
    const n = kind === "draw" ? (function() { try { return ROUTE_COLORS.indexOf(draftRouteColor()) + 1; } catch (e) { return ""; } })() : number(routeWrapper);
    snap = { level: lv, label: "Undo " + (WORDS[kind] || "the last change to route ") + n,
      routes: routes.map(function(r) { return { id: r.id, color: r.color, route: r.route, buses: r.buses, visible: r.visible }; }) };
    update();
  }

  // Why a network edit cannot be undone (or a tried network restored) now,
  // or null: a route being drawn, the planner's check, a route drag.
  function blockedReason() {
    try {
      if (drawing) return "finish or cancel the route being drawn first";
      if (parCheckInProgress) return "wait for the planner's check to finish";
      if (typeof window.routeDragInProgress === "function" && window.routeDragInProgress()) return "finish the drag first";
      return null;
    } catch (e) { return "the game is not ready"; }
  }
  function blocked() { return blockedReason() !== null; }
  function available() { return !!snap && snap.level === level() && !blocked(); }

  function undo() {
    if (!available()) return false;
    const s = snap;
    if (typeof window.flushSimulationStep === "function") window.flushSimulationStep();  // a whole step first (game: nextAnimationFrame)
    snap = null;
    replaying = true;
    let short = 0;
    try {
      // Routes drawn since: gone again.
      routes.filter(function(r) { return !s.routes.some(function(x) { return x.id === r.id; }); })
        .forEach(function(r) { removeRoute(r.id); });
      s.routes.forEach(function(x, i) {
        let r = routes.find(function(r) { return r.id === x.id; });
        if (!r) {
          // Deleted since: back in its place, with its number and colour.
          r = { id: x.id, color: x.color, route: x.route, buses: 0, visible: x.visible };
          routes.splice(Math.min(i, routes.length), 0, r);
        } else if (r.route !== x.route) {
          // Reshaped since: the old shape, the buses moving over as after a drag.
          const old = r.route;
          r.route = x.route;
          r.lastDeallocatedDists = [];
          if ((r.busStates || []).length && typeof beginBusRouteTransition === "function") beginBusRouteTransition(r, old);
        }
        while (r.buses > x.buses) changeBuses(r.id, -1);
        while (r.buses < x.buses) {
          const before = r.buses;
          changeBuses(r.id, 1);
          if (r.buses === before) { short += x.buses - r.buses; break; }
        }
      });
    } finally {
      replaying = false;
    }
    render();
    if (short && typeof showBlockedActionHint === "function")
      showBlockedActionHint("Undone, but " + short + (short === 1 ? " bus is" : " buses are") + " still on another route. Take one off there to add it back.");
    else notice(s.label.replace(/^Undo /, "Undone: "));
    update();
    return true;
  }

  // What was undone, said briefly on the map: the button's name for it is a
  // tooltip, which touch never shows (GUI backlog A6). Not a refusal, so not
  // showBlockedActionHint (its sound); the same place and look.
  function notice(text) {
    const host = document.getElementById("mapWrap");
    if (!host) return;
    let el = document.getElementById("undoNotice");
    if (!el) {
      el = document.createElement("div");
      el.id = "undoNotice";
      el.setAttribute("role", "status");
      el.style.cssText = "position:absolute;left:50%;top:16%;transform:translateX(-50%);z-index:70;max-width:min(340px,calc(100% - 32px));padding:10px 14px;background:var(--panel);color:var(--text);border:1px solid var(--border);font:12px/1.5 var(--sans);box-shadow:0 6px 18px #0008;pointer-events:none;transition:opacity .3s linear;";
      host.appendChild(el);
    }
    const hint = document.getElementById("blockedActionHint");
    if (hint) hint.style.opacity = "0";   // one notice at a time
    clearTimeout(el._fade); clearTimeout(el._remove);
    el.textContent = text;
    el.style.opacity = "1";
    el._fade = setTimeout(function() { el.style.opacity = "0"; }, 2200);
    el._remove = setTimeout(function() { el.remove(); }, 2600);
  }

  function update() {
    const btn = document.getElementById("undoBtn");
    if (!btn) return;
    const ok = available();
    btn.disabled = !ok;
    let busy = "finish or cancel the route being drawn first";
    try { if (!drawing && typeof window.routeDragInProgress === "function" && window.routeDragInProgress()) busy = "finish the drag first"; } catch (e) {}
    const label = ok ? snap.label : snap && snap.level === level() ? "Undo \u2014 " + busy : "Nothing to undo";
    if (btn.getAttribute("title") !== label) { btn.setAttribute("title", label); btn.setAttribute("aria-label", label); }
  }

  function keydown(e) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
    const t = e.target, tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || (t && t.isContentEditable)) return;
    const d = document.querySelector("dialog[open]");
    if (d) return;
    e.preventDefault();
    undo();
  }

  function clear() { snap = null; update(); }
  // Runs edits that belong to one already recorded (Explore Networks: its
  // reset and its automatic bus allocations, some on a timer; review of #371).
  function quiet(fn) {
    const was = replaying;
    replaying = true;
    try { return fn(); } finally { replaying = was; }
  }

  window.GoodServiceUndo = { record: record, undo: undo, clear: clear, quiet: quiet, available: available, blockedReason: blockedReason, label: function() { return snap && snap.label; } };
  if (typeof window.addEventListener === "function") {
    window.addEventListener("keydown", keydown);
    window.addEventListener("load", function() {
      const btn = document.getElementById("undoBtn");
      if (btn) btn.addEventListener("click", function() { undo(); });
      // Drawing starts and ends, and checks finish, without an edit: keep the
      // button's state current.
      setInterval(update, 250);
      update();
    });
  }
})();
