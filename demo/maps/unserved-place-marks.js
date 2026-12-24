/* Unserved places marked on the map (backlog A10; DECISIONS.md 2026-11-30).
   Display only: nothing here changes which stops a route serves, what
   scoring requires, or the simulation.

   While the status line says "Missing places" (every bus given out, and some
   place has no stop on a route with a bus: computeScore's "incomplete"
   rule, read the same way here), each such place gets one small coral
   badge, a square with a "!" in it, just right of its name label (owner,
   2026-11-30: a badge on the name, not a frame round each stop). A shape,
   so colour-blind mode needs nothing more. Static: no animation.

   The badge sits in the label layer (#mapLabels, maps/map-labels.js), above
   buses, and follows its label: the schematic layout's moves (a translate
   on the <text>) and the screen-sized font. With map labels switched off,
   or a place with no label, it sits by the top-right corner of the place's
   first stop instead, in #mapDynamic.

   The badges are the one display of which places are missing; the status
   line says only what is wrong (owner, 2026-11-30: no fact twice on
   screen). Screen readers get the names from hidden text after the status
   line (#unservedPlacesSummary): #mapLabels is aria-hidden.

   They stay while a route is being drawn or dragged (owner, 2026-11-30):
   they show the committed network's missing places, which is what the
   player is drawing to fix.

   None show:
   - before every bus is given out, so also with no routes at all: the
     status then asks for the buses, not for places;
   - on a place the Levels 1-2 tip marks on the map at that moment (its
     gold markers or its drag arrow's end): one marker per place.

   One <g>, rebuilt only when the places or the labels' positions change.
   Synced from renderMap and renderControls (wrapped), the drag overlay's
   rebuild (window.syncRouteServedRings, wrapped), the tip's markers
   (window.syncUnservedMarks, from maps/tutorial.js), and a watch on the
   label layer (redraws, schematic moves, font size) and on #mapWrap's
   classes (labels off, schematic view). */
(function() {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const SIDE = 1.1;   // badge side, in label font sizes
  const GAP = 0.3;    // between the label's text and the badge, in font sizes
  let group = null, shownKey = "";

  function css() {
    if (document.getElementById("unservedPlaceMarksCss")) return;
    const style = document.createElement("style");
    style.id = "unservedPlaceMarksCss";
    style.textContent = "#unservedPlaceMarks{pointer-events:none}" +
      ".unserved-places-summary{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}" +
      "#unservedPlaceMarks .unserved-badge-box{fill:var(--bad,#f06e69);stroke:var(--bg,#111310);stroke-width:1.5px;vector-effect:non-scaling-stroke}" +
      "#unservedPlaceMarks .unserved-badge-mark{fill:var(--bg,#111310)}";
    document.head.appendChild(style);
  }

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

  // Places the tip marks on the map right now.
  function tipPlaces() {
    const tut = window.GoodServiceTutorial;
    if (!tut || !tut.active() || typeof tut.shown !== "function") return new Set();
    const st = tut.shown(), out = new Set();
    const t = st && st.target;
    if (!t) return out;
    const tiles = (t.tiles || []).concat(t.arrow && t.arrow.to ? [t.arrow.to] : []);
    tiles.forEach(function(tile) {
      const stop = read(function() { return STOP_TILE_TO_NAME[tile[0] + "," + tile[1]]; }, null);
      if (!stop) return;
      read(function() {
        Object.keys(GRAPH.places).forEach(function(p) { if (GRAPH.places[p].indexOf(stop) >= 0) out.add(p); });
      }, null);
    });
    return out;
  }

  function labelsOn() {
    const wrap = document.getElementById("mapWrap");
    return !!document.getElementById("mapLabels") && !(wrap && wrap.classList.contains("map-labels-off"));
  }
  function fontSize(svg) {
    const v = svg && svg.style ? parseFloat(svg.style.getPropertyValue("--map-text-user-size")) : NaN;
    return v > 0 ? v : 9;
  }
  // A place's name label: lifted into #mapLabels, or still in #map just
  // after a redraw (map-labels.js lifts it a microtask later, same place).
  function labelOf(place) {
    const sel = 'text.place-centre-label[data-place="' + place + '"]';
    return document.querySelector("#mapLabels " + sel) || document.querySelector("#map " + sel);
  }
  // Where each place's badge goes, in the parent layer's units:
  // {place, at:[x, y], transform, size}.
  function positions(places, onLabels, svg) {
    const size = fontSize(svg) * SIDE;
    return places.map(function(p) {
      const label = onLabels ? labelOf(p) : null;
      const box = label && read(function() { return label.getBBox(); }, null);
      if (box && box.width > 0) {
        const t = [label.parentNode && label.parentNode.getAttribute && label.parentNode.getAttribute("transform"),
          label.getAttribute("transform")].filter(Boolean).join(" ");
        return { place: p, at: [box.x + box.width + GAP * fontSize(svg) + size / 2, box.y + box.height / 2], transform: t, size: size };
      }
      // No visible label: by the top-right corner of the place's first stop.
      const stop = read(function() { return GRAPH.places[p][0]; }, null);
      const fp = stop && read(function() { return stopFootprintRect(stop); }, null);
      if (!fp) return null;
      const orient = read(function() { return stopOrientation(stop); }, "h");
      const long = Math.min(VEHICLE_LENGTH + 8, 2 * TILE - 8), short = VEHICLE_WIDTH + 8;
      const w = orient === "h" ? long : short, h = orient === "h" ? short : long;
      return { place: p, at: [fp.cx + w / 2 + size * 0.2, fp.cy - h / 2 - size * 0.2], transform: "", size: size, stop: stop };
    }).filter(Boolean);
  }
  function badge(g, b) {
    const f = function(n) { return n.toFixed(2); };
    const s = b.size, x = b.at[0], y = b.at[1];
    const el = document.createElementNS(NS, "g");
    el.setAttribute("class", "unserved-badge");
    el.setAttribute("data-place", b.place);
    // Screen readers get the names from the hidden summary by the status line
    // (summary()); #mapLabels is aria-hidden, so a label here would be lost.
    el.setAttribute("aria-hidden", "true");
    if (b.transform) el.setAttribute("transform", b.transform);
    const box = document.createElementNS(NS, "rect");
    box.setAttribute("class", "unserved-badge-box");
    box.setAttribute("x", f(x - s / 2)); box.setAttribute("y", f(y - s / 2));
    box.setAttribute("width", f(s)); box.setAttribute("height", f(s));
    el.appendChild(box);
    // "!" as two paths, not text: no font, and the label layout ignores it.
    const mark = document.createElementNS(NS, "path");
    mark.setAttribute("class", "unserved-badge-mark");
    const hw = s * 0.09;
    mark.setAttribute("d", "M" + f(x - hw) + " " + f(y - s * 0.34) + "H" + f(x + hw) + "V" + f(y + s * 0.1) + "H" + f(x - hw) + "Z" +
      "M" + f(x - hw) + " " + f(y + s * 0.2) + "H" + f(x + hw) + "V" + f(y + s * 0.36) + "H" + f(x - hw) + "Z");
    el.appendChild(mark);
    g.appendChild(el);
  }

  // The label layer when labels show, else #mapDynamic (under buses).
  function layer(onLabels) {
    const parent = document.getElementById(onLabels ? "mapLabels" : "mapDynamic");
    if (!parent) return null;
    if (!group) { group = document.createElementNS(NS, "g"); group.id = "unservedPlaceMarks"; }
    if (group.parentNode !== parent) parent.appendChild(group);
    return group;
  }

  // The missing places' names for screen readers, in visually hidden text
  // just after the status line (which now says only "Missing places"; PR
  // review). Every unserved place, tip-marked ones included.
  function summary(places) {
    const line = document.getElementById("statusLine");
    if (!line || !line.parentNode) return;
    let el = document.getElementById("unservedPlacesSummary");
    if (!el) {
      el = document.createElement("span");
      el.id = "unservedPlacesSummary";
      el.className = "unserved-places-summary";
    }
    if (el.previousSibling !== line) line.parentNode.insertBefore(el, line.nextSibling);
    const names = places.map(function(p) { return read(function() { return placeLabel(p); }, null) || p; });
    const text = names.length ? "Not on a route with a bus: " + names.join(", ") + "." : "";
    if (el.textContent !== text) el.textContent = text;
  }

  function sync() {
    const all = unservedPlaces();
    summary(all);
    const onLabels = labelsOn();
    const skip = tipPlaces();
    const places = all.filter(function(p) { return !skip.has(p); });
    // No badges, no group: an empty one left in the label layer by one sync
    // and not by the next made two drawings of the same state differ
    // (tools/check-edit-draws.cjs, a returning bus freed between redraws).
    if (!places.length) {
      if (group) { while (group.firstChild) group.removeChild(group.firstChild); if (group.parentNode) group.parentNode.removeChild(group); }
      shownKey = "";
      return;
    }
    const g = layer(onLabels);
    if (!g) return;
    const at = positions(places, onLabels, g.ownerSVGElement);
    const key = [read(function() { return currentLevelIndex; }, ""), onLabels].concat(at.map(function(b) {
      return [b.place, b.at[0].toFixed(1), b.at[1].toFixed(1), b.transform, b.size.toFixed(2)].join(":");
    })).join("|");
    if (key === shownKey && g.childNodes.length === at.length) return;
    shownKey = key;
    while (g.firstChild) g.removeChild(g.firstChild);
    g.setAttribute("data-places", places.join(","));
    at.forEach(function(b) { badge(g, b); });
  }
  window.syncUnservedMarks = sync;

  window.addEventListener("load", function() {
    // After map-labels.js has made #mapLabels (its load task is queued first).
    setTimeout(function() {
      if (typeof renderMap !== "function") return;
      css();
      const render = renderMap;
      renderMap = function() {
        const out = render.apply(this, arguments);
        sync();
        return out;
      };
      if (typeof renderControls === "function") {
        const controls = renderControls;
        renderControls = function() {
          const out = controls.apply(this, arguments);
          sync();
          return out;
        };
      }
      // The drag overlay's rebuild: a drag preview starts or ends.
      if (typeof window.syncRouteServedRings === "function") {
        const rings = window.syncRouteServedRings;
        window.syncRouteServedRings = function() {
          const out = rings.apply(this, arguments);
          sync();
          return out;
        };
      }
      // The labels move (a redraw lifts new ones, the schematic layout
      // translates them, a zoom resizes them), or labels/schematic switch.
      const labels = document.getElementById("mapLabels");
      let lastSize = labels ? fontSize(labels) : 0;
      const watch = function(records) {
        if (!shownKey && !(group && group.firstChild)) return;
        if (records.every(function(r) { return group && group.contains(r.target); })) return;
        // A pan moves the layer by its style: only a new text size counts.
        const size = labels ? fontSize(labels) : 0;
        if (size === lastSize && records.every(function(r) { return r.attributeName === "style" && r.target === labels; })) return;
        lastSize = size;
        sync();
      };
      if (labels) new MutationObserver(watch).observe(labels,
        { childList: true, subtree: true, attributes: true, attributeFilter: ["transform", "style"] });
      const wrap = document.getElementById("mapWrap");
      if (wrap) new MutationObserver(watch).observe(wrap, { attributes: true, attributeFilter: ["class"] });
      sync();
    }, 0);
  });
})();
