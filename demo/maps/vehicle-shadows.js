/* Shadows of what drives (owner, 2026-12-10; DECISIONS.md).

   A baked map's shadows are one group above the vehicles, faded once
   (maps/map-bake.js). A car or a bus adds its own shadow to that group, in
   the same solid colour: where it falls into a tree's or a building's shadow
   the two do not add up, and it darkens the car in the next lane as well as
   the road. The shadow is the body's footprint drawn out along the sun,
   without the footprint itself: the group lies over the vehicle, and a
   vehicle does not shade its own roof. Its edge is soft like the baked
   shadows' (owner, 2026-12-15).

   Appearance only. The live drawing (no bake, or the schematic view) has no
   such group and no vehicle shadows. */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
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
    holder.setAttribute("stroke", window.cityShadowColour());
    holder.setAttribute("stroke-linejoin", "round");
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
  const area = function (points) { let a = 0; points.forEach(function (q, i) { const n = points[(i + 1) % points.length]; a += q[0] * n[1] - n[0] * q[1]; }); return a; };
  // A closed ring wound the way `sign` says: the shadows are filled by
  // winding, so a footprint wound against its shadow cuts it out.
  const ring = function (points, sign) {
    if (area(points) * sign < 0) points = points.slice().reverse();
    return "M" + points.map(function (q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L") + "Z";
  };

  // What a vehicle is made of for its shadow: boxes with rounded corners,
  // each from `from` to `to` along the body (-.5 its back, .5 its front),
  // `wide` of its width, `high` of its height, corners rounded by `round` of
  // the width. A bus is one box. A car is a low body with its cabin on it,
  // set back: the shadow shows the bonnet and the boot lower than the roof,
  // and the cabin shades its own bonnet or boot.
  const PARTS = {
    buses: [{ from: -.5, to: .5, wide: 1, high: 1, round: .14 }],
    cars: [{ from: -.5, to: .5, wide: 1, high: .6, round: .3 }, { from: -.34, to: .13, wide: .86, high: 1, round: .22 }],
  };
  // The soft edge: two bands of the shadow's colour along its outline, so it
  // fades over about as far as the baked shadows' blur (maps/city-light.js
  // BLUR). [width in map units, opacity], each from the outline outwards.
  const FRINGE = [[.65, .62], [1.6, .3]];
  // The footprint is cut out a little smaller than the body, so that no lit
  // line shows between a body and its shadow.
  const INSET = .03;

  // A box with rounded corners about (cx, 0), half `l` long and `w` wide.
  function rounded(l, w, r, cx) {
    r = Math.min(r, l, w);
    const out = [];
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(function (c, n) {
      for (let k = 0; k <= 3; k++) {
        const t = (n * 90 + k * 30) * Math.PI / 180;
        out.push([cx + c[0] * (l - r) + r * Math.cos(t), c[1] * (w - r) + r * Math.sin(t)]);
      }
    });
    return out;
  }

  // A body `length` by `width` (map units) and `metres` high, heading
  // `degrees`, about its own middle: [the filled shape, its soft outline].
  // A line `by` outside the open chain `points` of an outline wound `sign`.
  function outside(points, by, sign) {
    const normal = function (a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], k = sign / (Math.hypot(dx, dy) || 1); return [dy * k, -dx * k]; };
    return points.map(function (q, i) {
      const n1 = normal(points[Math.max(i - 1, 0)], points[Math.max(i, 1)]), n2 = normal(points[Math.min(i, points.length - 2)], points[Math.min(i + 1, points.length - 1)]);
      const k = by / Math.max(.3, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
      return [q[0] + (n1[0] + n2[0]) * k, q[1] + (n1[1] + n2[1]) * k];
    });
  }
  const line = function (points) { return "M" + points.map(function (q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L"); };

  // A body `length` by `width` (map units) and `metres` high, heading
  // `degrees`, about its own middle, under the sun `light` (map units to a
  // metre of height): the filled shape, then the line of each soft band.
  // `parts`, when given, takes each part's footprint and chain (for checks).
  function shape(kind, length, width, metres, degrees, light, parts) {
    const a = degrees * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
    const turn = function (q) { return [q[0] * ux - q[1] * uy, q[0] * uy + q[1] * ux]; };
    const d = [""].concat(FRINGE.map(function () { return ""; }));
    (PARTS[kind] || PARTS.buses).forEach(function (part) {
      const l = length * (part.to - part.from) / 2, w = width * part.wide / 2, cx = length * (part.to + part.from) / 2, r = width * part.round;
      const foot = rounded(l, w, r, cx).map(turn), ox = light.x * metres * part.high, oy = light.y * metres * part.high;
      // 0: a point of the body itself; 1: of its top, thrown along the sun.
      const outline = hull(foot.map(function (q) { return [q[0], q[1], 0]; }).concat(foot.map(function (q) { return [q[0] + ox, q[1] + oy, 1]; })));
      const cut = width * INSET;
      d[0] += ring(outline, 1) + ring(rounded(l - cut, w - cut, Math.max(0, r - cut), cx).map(turn), -1);
      // The outline without the body's own sunny side: that is no shadow's edge.
      const n = outline.length, on = function (i) { return outline[i % n][2] || outline[(i + 1) % n][2]; };
      let first = 0;
      while (first < n && !(on(first) && !on(first + n - 1))) first++;
      const chain = [];
      if (first < n) { chain.push(outline[first]); for (let i = first; on(i) && i < first + n; i++) chain.push(outline[(i + 1) % n]); }
      // Each band lies wholly outside the outline, so none is on the part's
      // own top: about the outline, the bands lay on a car's roof (review of #464).
      if (chain.length > 1) FRINGE.forEach(function (band, i) { d[i + 1] += line(outside(chain, band[0] / 2, area(outline) > 0 ? 1 : -1)); });
      if (parts) parts.push({ foot: foot, outline: outline, chain: chain });
    });
    return d;
  }
  function cached(kind, length, width, metres, degrees) {
    const key = kind + "|" + length + "|" + width + "|" + metres + "|" + degrees;
    let d = shapes.get(key);
    if (!d) shapes.set(key, d = shape(kind, length, width, metres, degrees, sun));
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
      // What stands over it is drawn over it (maps/map-bake.js).
      if (window.cityMapBake && window.cityMapBake.cover) window.cityMapBake.cover(x, y);
      const set = sets.get(kind);
      if (!set || !holder) return;
      let s = set.items.get(owner);
      if (!s) {
        s = { el: document.createElementNS(NS, "g"), length: 0, width: 0, degrees: NaN, x: NaN, y: NaN, opacity: 1, seen: 0 };
        const body = document.createElementNS(NS, "path");
        body.setAttribute("stroke", "none");
        s.el.appendChild(body);
        FRINGE.forEach(function (band) {
          const soft = document.createElementNS(NS, "path");
          soft.setAttribute("fill", "none"); soft.setAttribute("stroke-width", band[0]); soft.setAttribute("stroke-opacity", band[1]);
          s.el.appendChild(soft);
        });
        holder.appendChild(s.el);
        set.items.set(owner, s);
      }
      degrees = ((Math.round(degrees) % 360) + 360) % 360;
      if (s.degrees !== degrees || s.length !== length || s.width !== width) {
        s.degrees = degrees; s.length = length; s.width = width;
        const d = cached(kind, length, width, metres, degrees);
        Array.prototype.forEach.call(s.el.childNodes, function (node, i) { node.setAttribute("d", d[i]); });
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
    // For tools/check-vehicle-shadows.cjs: the shapes, without a page.
    geometry: function (kind, length, width, metres, degrees, light) {
      const parts = [], d = shape(kind, length, width, metres, degrees, light, parts);
      return { d: d, parts: parts, bands: FRINGE.map(function (band) { return band[0]; }), kinds: Object.keys(PARTS) };
    },
    inspect: function () {
      const out = { active: !!(holder && holder.isConnected), colour: holder ? holder.getAttribute("fill") : null };
      sets.forEach(function (set, kind) { out[kind] = set.items.size; });
      return out;
    },
  };
})();
