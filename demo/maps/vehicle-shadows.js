/* Shadows of what drives (owner, 2026-12-10; DECISIONS.md).

   A baked map's shadows are one group above the vehicles, faded once
   (maps/map-bake.js). A car or a bus adds its own shadow to that group, in
   the same solid colour: where it falls into a tree's or a building's shadow
   the two do not add up, and it darkens the car in the next lane as well as
   the road. The shadow is the body's footprint drawn out along the sun,
   without the footprint itself: the group lies over the vehicle, and a
   vehicle does not shade its own roof.

   Appearance only. The live drawing (no bake, or the schematic view) has no
   such group and no vehicle shadows. */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  // The footprint is cut out a little smaller than the body, so the shadow
  // starts under its rounded corners instead of leaving the road lit there.
  const INSET = .08;
  const sets = new Map();   // kind -> { tick, items: Map(owner -> shadow) }
  const shapes = new Map(); // length|width|metres|degrees -> path data
  let holder = null, sun = null;

  // Where the shadows go: a group of ours at the top of the baked shadows.
  function target() {
    const bake = window.cityMapBake, group = bake && bake.shadowGroup ? bake.shadowGroup() : null;
    if (group && holder && holder.parentNode === group) return holder;
    if (holder) holder.remove();
    holder = null;
    sets.forEach(function (set) { set.items.clear(); });
    if (!group || typeof window.cityShadowColour !== "function" || typeof window.cityLight !== "function") return null;
    const L = window.cityLight(), k = Math.hypot(L.dir[0], L.dir[1]), reach = L.len * TILE / 6;
    if (!sun || sun.x !== L.dir[0] / k * reach || sun.y !== L.dir[1] / k * reach) { sun = { x: L.dir[0] / k * reach, y: L.dir[1] / k * reach }; shapes.clear(); }
    holder = document.createElementNS(NS, "g");
    holder.setAttribute("class", "vehicle-shadows");
    holder.setAttribute("fill", window.cityShadowColour());
    holder.setAttribute("fill-rule", "evenodd");
    group.appendChild(holder);
    return holder;
  }

  // The outline of a set of points (convex hull, Andrew's chain).
  function hull(points) {
    const p = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    const cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    const half = function (list) {
      const out = [];
      list.forEach(function (q) { while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); });
      out.pop();
      return out;
    };
    return half(p).concat(half(p.reverse()));
  }
  const ring = function (points) { return "M" + points.map(function (q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L") + "Z"; };

  // A body `length` by `width` (map units) and `metres` high, heading
  // `degrees`, about its own middle.
  function shape(length, width, metres, degrees) {
    const key = length + "|" + width + "|" + metres + "|" + degrees;
    let d = shapes.get(key);
    if (d) return d;
    const a = degrees * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
    const box = function (l, w) { return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(function (s) { return [s[0] * l * ux - s[1] * w * uy, s[0] * l * uy + s[1] * w * ux]; }); };
    const body = box(length / 2, width / 2), ox = sun.x * metres, oy = sun.y * metres;
    d = ring(hull(body.concat(body.map(function (q) { return [q[0] + ox, q[1] + oy]; })))) + ring(box(length / 2 - width * INSET, width * (.5 - INSET)));
    shapes.set(key, d);
    return d;
  }

  window.cityVehicleShadows = {
    // Before a kind of vehicle is drawn. False: no shadows now.
    begin: function (kind) {
      if (!target()) return false;
      let set = sets.get(kind);
      if (!set) sets.set(kind, set = { tick: 0, items: new Map() });
      set.tick++;
      return true;
    },
    // One vehicle, its middle at x, y (map units), this frame.
    place: function (kind, owner, x, y, degrees, length, width, metres, opacity) {
      const set = sets.get(kind);
      if (!set || !holder) return;
      let s = set.items.get(owner);
      if (!s) {
        s = { el: document.createElementNS(NS, "path"), length: 0, width: 0, degrees: NaN, x: NaN, y: NaN, opacity: 1, seen: 0 };
        holder.appendChild(s.el);
        set.items.set(owner, s);
      }
      degrees = ((Math.round(degrees) % 360) + 360) % 360;
      if (s.degrees !== degrees || s.length !== length || s.width !== width) {
        s.degrees = degrees; s.length = length; s.width = width;
        s.el.setAttribute("d", shape(length, width, metres, degrees));
      }
      x = Math.round(x * 10) / 10; y = Math.round(y * 10) / 10;
      if (s.x !== x || s.y !== y) { s.x = x; s.y = y; s.el.setAttribute("transform", "translate(" + x + " " + y + ")"); }
      opacity = opacity === undefined ? 1 : opacity;
      if (s.opacity !== opacity) { s.opacity = opacity; s.el.setAttribute("opacity", opacity); }
      s.seen = set.tick;
    },
    // After the kind is drawn: the shadows of those that were not are gone.
    end: function (kind) {
      const set = sets.get(kind);
      if (!set) return;
      set.items.forEach(function (s, owner) { if (s.seen !== set.tick) { s.el.remove(); set.items.delete(owner); } });
    },
    inspect: function () {
      const out = { active: !!(holder && holder.isConnected), colour: holder ? holder.getAttribute("fill") : null };
      sets.forEach(function (set, kind) { out[kind] = set.items.size; });
      return out;
    },
  };
})();
