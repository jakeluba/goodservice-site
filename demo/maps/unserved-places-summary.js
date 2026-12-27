/* The missing places' names for screen readers (DECISIONS.md 2026-11-30;
   2026-12-26, "No unserved-place badge").
   Display only: nothing here changes which stops a route serves, what
   scoring requires, or the simulation.

   While the status line says "Missing places" (every bus given out, and some
   place has no stop on a route with a bus: computeScore's "incomplete"
   rule, read the same way here), visually hidden text just after the status
   line names those places (#unservedPlacesSummary). The line itself says
   only what is wrong. Sighted players see nothing more: the coral "!" badge
   that named them on the map was removed (owner, 2026-12-26). Under the
   happiness rule the waiting passengers of an unserved place get their
   stop's bubble (maps/passenger-patience.js), so the badge showed the same
   fact twice; a place with nobody waiting shows nothing until someone
   arrives.

   Synced from renderMap and renderControls (wrapped). */
(function() {
  "use strict";

  function read(fn, fallback) { try { return fn(); } catch (err) { return fallback; } }

  // The places computeScore reports as missing, or [] whenever the status
  // line would not say "Missing".
  function unservedPlaces() {
    return read(function() {
      if (parCheckInProgress) return [];
      if (budget - usedBuses() !== 0) return [];
      const active = routes.filter(function(r) { return r.buses > 0; });
      const covered = new Set(active.flatMap(function(r) { return stopsOn(r.route); }));
      return Object.keys(GRAPH.places).filter(function(p) {
        return !GRAPH.places[p].some(function(s) { return covered.has(s); });
      }).sort();
    }, []);
  }

  function sync() {
    const line = document.getElementById("statusLine");
    if (!line || !line.parentNode) return;
    let el = document.getElementById("unservedPlacesSummary");
    if (!el) {
      el = document.createElement("span");
      el.id = "unservedPlacesSummary";
      el.className = "unserved-places-summary";
    }
    if (el.previousSibling !== line) line.parentNode.insertBefore(el, line.nextSibling);
    const names = unservedPlaces().map(function(p) { return read(function() { return placeLabel(p); }, null) || p; });
    const text = names.length ? "Not on a route with a bus: " + names.join(", ") + "." : "";
    if (el.textContent !== text) el.textContent = text;
  }

  window.addEventListener("load", function() {
    setTimeout(function() {
      if (typeof renderMap !== "function") return;
      if (!document.getElementById("unservedPlacesSummaryCss")) {
        const style = document.createElement("style");
        style.id = "unservedPlacesSummaryCss";
        style.textContent = ".unserved-places-summary{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}";
        document.head.appendChild(style);
      }
      const render = renderMap;
      renderMap = function() { const out = render.apply(this, arguments); sync(); return out; };
      if (typeof renderControls === "function") {
        const controls = renderControls;
        renderControls = function() { const out = controls.apply(this, arguments); sync(); return out; };
      }
      sync();
    }, 0);
  });
})();
