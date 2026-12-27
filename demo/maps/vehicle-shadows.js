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
  // A closed ring, all wound one way: the shadows are filled by winding, so
  // where a car's two parts overlap they are one shadow.
  const ring = function (points) {
    if (area(points) < 0) points = points.slice().reverse();
    return "M" + points.map(function (q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L") + "Z";
  };

  // What a vehicle is made of for its shadow: boxes with rounded corners,
  // each from `from` to `to` along the body (-.5 its back, .5 its front),
  // `wide` of its width, `high` of its height, corners rounded by `round` of
  // the width. A bus is one box. A car is a low body with its cabin on it,
  // set back: the shadow shows the bonnet and the boot lower than the roof,
  // and the cabin shades its own bonnet or boot. A bus's picture is as wide
  // as the real bus, a little wider than the body the traffic uses.
  const PARTS = {
    buses: [{ from: -.5, to: .5, wide: 1.09, high: 1, round: .14 }],
    cars: [{ from: -.5, to: .5, wide: 1, high: .6, round: .3 }, { from: -.34, to: .13, wide: .86, high: 1, round: .22 }],
  };
  // The soft edge: two bands of the shadow's colour along its outline, so it
  // fades over about as far as the baked shadows' blur (maps/city-light.js
  // BLUR). [width in map units, opacity], each from the outline outwards.
  const FRINGE = [[.65, .62], [1.6, .3]];
  // How far up the map a picture's lower edge lies from the body's place on
  // the ground, map units (measured on every heading of the pictures): the
  // shadow starts there, so that no lit line shows between the two.
  const LIFT = { buses: 1, cars: .8 };
  // Where the outline of a vehicle's picture is known, the shadow starts at that
  // instead. What throws it is then the part of the body under the picture,
  // drawn in by this share so that it ends clear of the picture's edge.
  const UNDER = .003;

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

  // The parts of the convex outline `s` outside the convex outline `p`, both
  // wound alike, each as [its line outside p, p's line back]. More than one
  // where the sun lies along a side of the bus.
  function beyond(s, p) {
    const cuts = [], n = s.length, m = p.length, sign = area(p) > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const a = s[i], b = s[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1];
      let from = 0, to = 1, into = -1, out = -1;
      for (let k = 0; k < m && from <= to; k++) {
        const q = p[k], e = p[(k + 1) % m], ex = (e[0] - q[0]) * sign, ey = (e[1] - q[1]) * sign;
        // Inside this side of p while at + t * rate >= 0.
        const at = ex * (a[1] - q[1]) - ey * (a[0] - q[0]), rate = ex * dy - ey * dx;
        if (rate === 0) { if (at < 0) to = -1; continue; }
        const t = -at / rate;
        if (rate > 0) { if (t > from) { from = t; into = k; } } else if (t < to) { to = t; out = k; }
      }
      if (from > to) continue;
      const point = function (t) { return [a[0] + dx * t, a[1] + dy * t]; };
      if (into >= 0) cuts.push({ in: true, i: i, k: into, at: point(from) });
      if (out >= 0) cuts.push({ in: false, i: i, k: out, at: point(to) });
    }
    const parts = [];
    cuts.forEach(function (leave, j) {
      const enter = cuts[(j + 1) % cuts.length];
      if (leave.in || !enter.in) return;
      const chain = [leave.at], back = [];
      for (let i = leave.i; i !== enter.i; i = (i + 1) % n) chain.push(s[(i + 1) % n]);
      chain.push(enter.at);
      for (let k = enter.k; k !== leave.k; k = (k + m - 1) % m) back.push(p[k]);
      parts.push([chain, back]);
    });
    return parts;
  }
  // The part of the convex outline `s` inside the convex outline `p`.
  function common(s, p) {
    const sign = area(p) > 0 ? 1 : -1;
    p.forEach(function (q, k) {
      const e = p[(k + 1) % p.length], ex = (e[0] - q[0]) * sign, ey = (e[1] - q[1]) * sign, out = [];
      const side = function (c) { return ex * (c[1] - q[1]) - ey * (c[0] - q[0]); };
      s.forEach(function (a, i) {
        const b = s[(i + 1) % s.length], sa = side(a), sb = side(b);
        if (sa >= 0) out.push(a);
        if (sa * sb < 0) out.push([a[0] + (b[0] - a[0]) * sa / (sa - sb), a[1] + (b[1] - a[1]) * sa / (sa - sb)]);
      });
      s = out;
    });
    return s;
  }
  // The part of a footprint under the picture, clear of its edge.
  function under(foot, picture) {
    const s = common(foot, picture), n = s.length, mx = s.reduce(function (t, q) { return t + q[0] / n; }, 0), my = s.reduce(function (t, q) { return t + q[1] / n; }, 0);
    return s.map(function (q) { return [q[0] + (mx - q[0]) * UNDER, q[1] + (my - q[1]) * UNDER]; });
  }
  const soften = function (d, chain, sign) { FRINGE.forEach(function (band, i) { d[i + 1] += line(outside(chain, band[0] / 2, sign)); }); };

  // The shadow of a vehicle on its picture, about the rear axle: `ahead` is how
  // far its middle lies in front of that, `picture` the outline of the body on
  // the picture as it is turned now. Null: no such shape. A car's cabin throws
  // its own as in `shape`: that one lies on the car's bonnet or boot too.
  function pictured(kind, length, width, metres, degrees, light, ahead, picture) {
    const a = degrees * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), part = PARTS[kind][0], tall = metres * part.high;
    const body = rounded(length / 2, width * part.wide / 2, width * part.round, ahead).map(function (q) { return [q[0] * ux - q[1] * uy, q[0] * uy + q[1] * ux - LIFT[kind]]; });
    // Thrown by what is under the picture, not by the whole body: that is a
    // little wider in places, and its shadow came out on the sunny side.
    const near = under(body, picture);
    const cast = hull(near.concat(near.map(function (q) { return [q[0] + light.x * tall, q[1] + light.y * tall + LIFT[kind]]; }))), out = beyond(cast, picture);
    if (!out.length) return null;
    const d = [""].concat(FRINGE.map(function () { return ""; }));
    out.forEach(function (part) { d[0] += ring(part[0].concat(part[1])); soften(d, part[0], area(cast) > 0 ? 1 : -1); });
    PARTS[kind].slice(1).forEach(function (upper) { throwPart(d, kind, upper, length, width, metres, degrees, light, ahead, picture); });
    return d;
  }
  // The outline of picture `frame` of a bus, or of car `model`, heading `degrees`.
  function pictureOf(frame, model, length, degrees) {
    const all = window.cityVehicleOutlines, outlines = all && (model ? all.cars[model] : all.bus);
    const data = model ? window.cityCarSpriteData && window.cityCarSpriteData.models[model] : window.cityCitaroData;
    if (!outlines || !outlines[frame] || !data) return null;
    const k = length / (model ? data.length * data.ppm : data.nominalLengthPixels), a = (degrees - (data.frames[frame].heading - 90)) * Math.PI / 180, cos = Math.cos(a) * k, sin = Math.sin(a) * k;
    return hull(outlines[frame].map(function (q) { return [q[0] * cos - q[1] * sin, q[0] * sin + q[1] * cos]; }));
  }

  // A body `length` by `width` (map units) and `metres` high, heading
  // `degrees`, about its own middle, under the sun `light` (map units to a
  // metre of height): the filled shape, then the line of each soft band.
  // `parts`, when given, takes each part's footprint and chain (for checks).
  function shape(kind, length, width, metres, degrees, light, parts) {
    const d = [""].concat(FRINGE.map(function () { return ""; }));
    PARTS[kind].forEach(function (part) { const thrown = throwPart(d, kind, part, length, width, metres, degrees, light, 0); if (parts) parts.push(thrown); });
    return d;
  }
  // One part's shadow added to `d`, about a point `ahead` behind the middle;
  // on a `picture`, thrown by what of the part is on it.
  function throwPart(d, kind, part, length, width, metres, degrees, light, ahead, picture) {
    const a = degrees * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), lift = LIFT[kind];
    const turn = function (q) { return [q[0] * ux - q[1] * uy, q[0] * uy + q[1] * ux]; };
    const l = length * (part.to - part.from) / 2, w = width * part.wide / 2, cx = ahead + length * (part.to + part.from) / 2, r = width * part.round;
    const body = rounded(l, w, r, cx).map(turn).map(function (q) { return [q[0], q[1] - lift]; }), foot = picture ? under(body, picture) : body;
    const ox = light.x * metres * part.high, oy = light.y * metres * part.high + lift;
    // 0: a point of the body itself; 1: of its top, thrown along the sun.
    const outline = hull(foot.map(function (q) { return [q[0], q[1], 0]; }).concat(foot.map(function (q) { return [q[0] + ox, q[1] + oy, 1]; })));
    // The outline without the body's own sunny side: that is no shadow's edge.
    const n = outline.length, on = function (i) { return outline[i % n][2] || outline[(i + 1) % n][2]; };
    let first = 0;
    while (first < n && !(on(first) && !on(first + n - 1))) first++;
    const chain = [];
    if (first < n) { chain.push(outline[first]); for (let i = first; on(i) && i < first + n; i++) chain.push(outline[(i + 1) % n]); }
    // The shadow: along the chain, and back along the body's own shaded side.
    // It never goes round the sunny side: the whole outline with the
    // footprint cut out left a dark line there, on the vehicle.
    if (chain.length > 1) {
      const at = function (q) { return foot.findIndex(function (f) { return f[0] === q[0] && f[1] === q[1]; }); };
      const back = area(foot) * area(outline) > 0 ? foot.length - 1 : 1, end = at(chain[0]), shaded = [];
      for (let i = (at(chain[chain.length - 1]) + back) % foot.length; i !== end; i = (i + back) % foot.length) shaded.push(foot[i]);
      d[0] += ring(chain.concat(shaded));
    }
    // Each band lies wholly outside the outline, so none is on the part's
    // own top: about the outline, the bands lay on a car's roof (review of #464).
    if (chain.length > 1) soften(d, chain, area(outline) > 0 ? 1 : -1);
    return { foot: foot, outline: outline, chain: chain };
  }
  // With `art` (see place): the shape on that picture, null when there is none.
  function cached(kind, length, width, metres, degrees, art) {
    const key = kind + "|" + length + "|" + width + "|" + metres + "|" + degrees + (art ? "|" + art.frame + "|" + (art.model || "") : "");
    let d = shapes.get(key);
    if (d !== undefined) return d;
    if (!art) d = shape(kind, length, width, metres, degrees, sun);
    else { const picture = pictureOf(art.frame, art.model, length, degrees); d = picture && pictured(kind, length, width, metres, degrees, sun, art.ahead, picture); }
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
    // `art`, for a vehicle on one of its pictures: the picture's number (`frame`),
    // a car's `model`, its rear axle on the map (`x`, `y`) and how far ahead of
    // that its middle is.
    place: function (kind, owner, x, y, degrees, length, width, metres, opacity, art) {
      // What stands over it is drawn over it (maps/map-bake.js).
      if (window.cityMapBake && window.cityMapBake.cover) window.cityMapBake.cover(x, y);
      const set = sets.get(kind);
      if (!set || !holder) return;
      let s = set.items.get(owner);
      if (!s) {
        s = { el: document.createElementNS(NS, "g"), length: 0, width: 0, degrees: NaN, frame: -1, fits: false, turn: 0, x: NaN, y: NaN, opacity: 1, seen: 0 };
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
      // The shapes are kept per whole degree. On a picture the rest is turned
      // about the axle: half a degree is a gap of a third of a unit at the front.
      let turn = degrees - Math.round(degrees);
      degrees = ((Math.round(degrees) % 360) + 360) % 360;
      const frame = art ? art.frame : -1;
      if (s.degrees !== degrees || s.frame !== frame || s.length !== length || s.width !== width) {
        s.degrees = degrees; s.frame = frame; s.length = length; s.width = width;
        let d = art ? cached(kind, length, width, metres, degrees, art) : null;
        s.fits = !!d;
        d = d || cached(kind, length, width, metres, degrees);
        Array.prototype.forEach.call(s.el.childNodes, function (node, i) { node.setAttribute("d", d[i]); });
      }
      if (s.fits) { x = art.x; y = art.y; turn = Math.round(turn * 20) / 20; } else turn = 0;
      x = Math.round(x * 10) / 10; y = Math.round(y * 10) / 10;
      if (s.x !== x || s.y !== y || s.turn !== turn) { s.x = x; s.y = y; s.turn = turn; s.el.setAttribute("transform", "translate(" + x + " " + y + ")" + (turn ? " rotate(" + turn + ")" : "")); }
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
    // The same for a bus, or a car of `model`, on picture `frame`.
    picturedGeometry: function (kind, length, width, metres, degrees, light, ahead, frame, model) {
      const picture = pictureOf(frame, model, length, degrees), cabin = PARTS[kind][1];
      return { d: pictured(kind, length, width, metres, degrees, light, ahead, picture), picture: picture,
        cabin: cabin ? throwPart(["", "", ""], kind, cabin, length, width, metres, degrees, light, ahead, picture).outline : null };
    },
    inspect: function () {
      const out = { active: !!(holder && holder.isConnected), colour: holder ? holder.getAttribute("fill") : null };
      sets.forEach(function (set, kind) { out[kind] = set.items.size; });
      return out;
    },
  };
})();
