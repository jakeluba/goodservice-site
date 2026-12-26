/* Passenger figures (docs/REALISTIC_PASSENGERS_PROPOSAL.md; owner, 2026-12-23: "Move into the game").
   On in the realistic view. ?figures=0 turns them off and the dots come back (remembered; ?figures=1
   turns them on again). The schematic view keeps its dots.

   In the realistic view each waiting passenger's dot is replaced by a little person in the game's camera,
   who moves by the mood of their stop (the crowd sound's happy, worried, annoyed), and two at each stop act
   the stop's voice phrase by phrase (maps/game-audio.js tells each phrase it schedules). Riders on a bus
   with its roof open and passengers walking between stops are figures too, and a passenger is the same
   person waiting, riding and walking. Between the stop and the seat they walk: on board from where they
   stood, and off to where they wait next, to their walk to another stop, or away. Each figure throws a shadow into the baked map's shadow group, as the cars
   and buses do (maps/vehicle-shadows.js), so it does not add up with a building's or a tree's. Visual only: it reads the waiting dots that maps/passenger-stop-layout.js
   lays out and the sound's watch of the crowds; nothing reads it back. */
(function() {
  "use strict";
  const KEY = "goodServiceFigures", DIR = "maps/";
  let on = true;
  try {
    const q = new URLSearchParams(location.search).get("figures");
    if (q === "0") localStorage.setItem(KEY, "0"); else if (q === "1") localStorage.removeItem(KEY);
    on = localStorage.getItem(KEY) !== "0";
  } catch (_) {}
  if (!on) return;
  window.passengerFigureRoom = 1.45;   // a figure is wider and taller than its dot (maps/passenger-stop-layout.js)
  for (const f of ["figure-rig.js", "figure-poses.js", "figure-people.js", "figure-sprites.js", "figure-moods.js"])
    document.write('<script src="' + DIR + f + '?v=figures-20261223f"><\/script>');

  const READ_EVERY = 5;        // frames: a track is read 12 times a second at 60 frames
  const BUILDS_A_FRAME = 2;    // outlines worked out in one frame at most (the proposal's rule)
  // Outlines worked out while playing were what cost frames (measured 2026-12-22). One a passenger cannot
  // be shown without (their first) is always built. Any other (a move's key pose, a further walk frame, a
  // rider's new direction) waits for a token: BUILDS_A_SECOND of them, at most BUILDS_SAVED saved up.
  // Until it gets one the passenger keeps the outline they have.
  const BUILDS_A_SECOND = 8, BUILDS_SAVED = 8;
  const FACE = 180, SPREAD = 110;  // facing the camera, give or take
  // A figure's shadow: its body from the waist up, thrown along the sun. It starts SHADOW_FROM map units
  // down the sun from the feet, where the figure's own picture ends: the shadow group lies over the
  // figures, and a passenger does not shade their own front. Heights in metres of the figure's scale.
  const SHADOW_FROM = 1.7, SHADOW_HEIGHTS = [0.25, 1.15], SHADOW_RADII = [1.5, 2.0], SHADOW_SOFT = [0.6, 0.55];   // soft edge: width, opacity
  const figures = new Map();   // dot key -> figure
  const talkers = new Map();   // stop -> the stop's talk (FigureMoods.talker), with its real phrases when voiced
  let shadows = null, shadowShapes = null, sunKey = "";
  let group = null, dotGroup = null, frame = 0, built = 0, needSync = true, lastCount = -1, serial = 0;
  const stats = { figures: 0, built: 0, phrases: 0, standIn: 0, timed: false, tickMs: 0, ridersMs: 0, ticks: 0, builtFirst: 0, putOff: 0,
    boards: { fromStop: 0, fromMemory: 0, noStart: 0 }, alights: { toWait: 0, toWalk: 0, away: 0 } };   // timed: set by a measuring tool

  window.addEventListener("load", function() { setTimeout(function() { setTimeout(function() { setTimeout(init, 0); }, 0); }, 0); });

  function init() {
    const wrap = document.getElementById("mapWrap");
    if (!wrap || !window.FigureMoods || typeof animate !== "function" || typeof drawWaitingTravelers !== "function") return;
    const M = window.FigureMoods, F = window.FigurePeople, S = window.FigureSprites, P = window.FigurePoses, hash = P.hash;
    const audio = window.GoodServiceAudio || null;
    const secs = function() { return performance.now() / 1000; };
    const schematic = function() { return wrap.classList.contains("zb-late"); };
    const seedOf = function(key) { let h = 2166136261; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619); return (h >>> 0) % 1000003 + 1; };

    // The sound: watch the crowds with Sound off too, and hear each phrase it schedules.
    if (audio) {
      audio.watchCrowds = true;
      audio.onPhrase = function(stop, mood, inSecs, len) {
        const tk = talkOf(String(stop)), from = secs() + Math.max(0, inSecs);
        tk.phrases = tk.phrases.filter(function(p) { return p.real || p.until <= from; });   // the voice takes over from the silent talk
        M.said(tk, { mood: mood, from: from, until: from + len, real: true }, Math.random());
        tk.realUntil = from + len; stats.phrases++;
      };
    }
    // A figure's outlines are kept with the figure and go when it goes. `make` is called at most
    // BUILDS_A_FRAME times a frame over all figures; past that the caller gets null and shows what it has.
    let tokens = BUILDS_SAVED, tokensAt = performance.now();
    function kept(f, id, make, must) {
      let q = f.cache.get(id);
      if (q) return q;
      if (must) { q = make(); built++; stats.built++; stats.builtFirst++; f.cache.set(id, q); return q; }
      if (built < BUILDS_A_FRAME && tokens >= 1) { tokens--; q = make(); built++; stats.built++; f.cache.set(id, q); } else stats.putOff++;
      return q || null;
    }
    const standing = function(f, k, d) { return kept(f, "s|" + (k || "") + "|" + (k ? d : 0), function() { return S.solid(f.c, M.pose(f.c, k, d), { heading: f.hd, scale: 1 }); }); };
    const person = function(travelerKey, fix) { return F.person(seedOf(String(travelerKey)), fix); };   // the same person at every stage of a trip
    const svg = function(tag) { return document.createElementNS("http://www.w3.org/2000/svg", tag); };
    function twoPaths(g) { const line = svg("path"), fill = svg("path"); line.setAttribute("fill", "#0E1A24"); g.appendChild(line); g.appendChild(fill); return [line, fill]; }
    function talkOf(stop) { let tk = talkers.get(stop); if (!tk) talkers.set(stop, tk = M.talker(seedOf(stop))); return tk; }

    // Where the shadows go (null: no baked shadows now, so none of ours), and the shape for a figure's size.
    function shadowHolder() {
      const bake = window.cityMapBake, sg = bake && bake.shadowGroup ? bake.shadowGroup() : null;
      if (sg && shadows && shadows.parentNode === sg) return shadows;
      if (shadows) shadows.remove();
      shadows = null;
      figures.forEach(function(f) { f.shadow = null; });
      if (!sg || typeof window.cityShadowColour !== "function" || typeof window.cityLight !== "function") return null;
      shadows = document.createElementNS("http://www.w3.org/2000/svg", "g");
      shadows.setAttribute("class", "figure-shadows");
      shadows.setAttribute("fill", window.cityShadowColour()); shadows.setAttribute("stroke", window.cityShadowColour()); shadows.setAttribute("stroke-linejoin", "round");
      sg.appendChild(shadows);
      return shadows;
    }
    function shadowShape(size) {
      const L = window.cityLight(), k = Math.hypot(L.dir[0], L.dir[1]), ux = L.dir[0] / k, uy = L.dir[1] / k, reach = L.len * TILE / 6, key = ux + "|" + uy + "|" + reach;
      if (key !== sunKey) { sunKey = key; shadowShapes = new Map(); }
      const id = Math.round(size * 20);
      let d = shadowShapes.get(id);
      if (d) return d;
      const z = id / 20, pts = [];
      SHADOW_HEIGHTS.forEach(function(h, i) { for (let a = 0; a < 12; a++) pts.push([ux * reach * h * 1.5 * z + SHADOW_RADII[i] * z * Math.cos(a * Math.PI / 6), uy * reach * h * 1.5 * z + SHADOW_RADII[i] * z * Math.sin(a * Math.PI / 6)]); });
      // Convex hull, then only what lies beyond SHADOW_FROM down the sun.
      pts.sort(function(a, b) { return a[0] - b[0] || a[1] - b[1]; });
      const cross = function(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
      const half = function(list) { const out = []; list.forEach(function(q) { while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); }); out.pop(); return out; };
      const hull = half(pts).concat(half(pts.slice().reverse())), along = function(q) { return q[0] * ux + q[1] * uy - SHADOW_FROM * z; };
      const kept = [];
      let cut = -1;                                   // the index in `kept` where the cut edge starts
      hull.forEach(function(q, i) { const n = hull[(i + 1) % hull.length], a = along(q), b = along(n);
        if (a >= 0) kept.push(q);
        if ((a >= 0) !== (b >= 0)) { const t = a / (a - b); kept.push([q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]); if (a >= 0) cut = kept.length - 1; } });
      const str = function(l) { return l.map(function(q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L"); };
      // The soft edge runs round the shadow but not along the cut, which is under the figure.
      const chain = cut < 0 ? kept.concat([kept[0]]) : kept.slice(cut + 1).concat(kept.slice(0, cut + 1));
      d = ["M" + str(kept) + "Z", "M" + str(chain)];
      shadowShapes.set(id, d);
      return d;
    }
    function shadowFor(f) {
      if (f.hidden || f.inCab) { if (f.shadow) { f.shadow.remove(); f.shadow = null; } return; }
      const holder = shadowHolder();
      if (!holder) return;
      if (!f.shadow) {
        const d = shadowShape(f.c.size), g = document.createElementNS("http://www.w3.org/2000/svg", "g"), body = document.createElementNS("http://www.w3.org/2000/svg", "path"), soft = document.createElementNS("http://www.w3.org/2000/svg", "path");
        body.setAttribute("d", d[0]); body.setAttribute("stroke", "none");
        soft.setAttribute("d", d[1]); soft.setAttribute("fill", "none"); soft.setAttribute("stroke-width", SHADOW_SOFT[0]); soft.setAttribute("stroke-opacity", SHADOW_SOFT[1]);
        g.appendChild(body); g.appendChild(soft); holder.appendChild(g);
        f.shadow = g; f.sx = NaN; f.sy = NaN;
      }
      // The shadow follows a slide over the ground, not a hop: a passenger in the air leaves theirs below.
      const x = Math.round((f.x + (f.slideX || 0)) * 10) / 10, y = Math.round((f.y + (f.slideY || 0)) * 10) / 10;
      if (x !== f.sx || y !== f.sy) { f.sx = x; f.sy = y; f.shadow.setAttribute("transform", "translate(" + x + " " + y + ")"); }
    }

    function clear() {
      clearWalkers(); clearMovers();
      if (shadows) { shadows.remove(); shadows = null; }
      figures.forEach(function(f) { f.shadow = null; f.g.remove(); if (f.dot && f.dot.style) f.dot.style.visibility = ""; });
      figures.clear(); stats.figures = 0;
    }

    // One figure for each waiting dot; made a few a frame, so a full stop does not stall a frame.
    function sync() {
      const tg = window.__travelerGroup;
      if (!tg) return;
      if (tg !== dotGroup || !group || !group.isConnected) {
        // The map was drawn again (a network edit): the people who still wait keep their figures, so nobody
        // vanishes and comes back a few a frame. Only what hangs in the old drawing is let go.
        clearWalkers(); clearMovers();
        if (shadows) { shadows.remove(); shadows = null; }
        figures.forEach(function(f) { if (f.shadow) { f.shadow.remove(); f.shadow = null; } f.g.remove(); });
        dotGroup = tg;
        group = document.createElementNS("http://www.w3.org/2000/svg", "g");
        group.setAttribute("class", "passenger-figures"); group.setAttribute("pointer-events", "none");
        tg.parentNode.insertBefore(group, tg.nextSibling);
      }
      const seen = new Set(), byStop = {};
      let pending = false;
      waitingBy.clear();
      tg.querySelectorAll("circle.waiting-passenger-dot").forEach(function(dot) {
        const key = dot.dataset.stopId + "|" + dot.dataset.travelerKey;
        seen.add(key);
        let f = figures.get(key);
        if (!f) {
          if (built >= BUILDS_A_FRAME) { pending = true; return; }
          const c = person(dot.dataset.travelerKey), hd = Math.round(FACE + (hash(c.seed + 4) - 0.5) * SPREAD), q = S.solid(c, M.pose(c, null, 1), { heading: hd, scale: 1 });
          built++; stats.built++;
          const g = document.createElementNS("http://www.w3.org/2000/svg", "g"), line = document.createElementNS("http://www.w3.org/2000/svg", "path"), fill = document.createElementNS("http://www.w3.org/2000/svg", "path");
          line.setAttribute("d", q.line); line.setAttribute("fill", "#0E1A24"); fill.setAttribute("d", q.fill);
          g.appendChild(line); g.appendChild(fill);
          f = { key: key, c: c, hd: hd, g: g, line: line, fill: fill, q: q, cache: new Map([["s||0", q]]), tf: "", busy: false, i: serial++, x: NaN, y: NaN, col: "" };
          figures.set(key, f);
        }
        waitingBy.set(String(dot.dataset.travelerKey), f);
        f.dot = dot; f.stop = dot.dataset.stopId; f.id = String(dot.dataset.travelerKey || "").replace(/^id:/, ""); f.index = Number(dot.dataset.waitingIndex) || 0;
        dot.style.visibility = "hidden";
        const x = Number(dot.getAttribute("cx")), y = Number(dot.getAttribute("cy")), col = dot.getAttribute("fill");
        if (x !== f.x || y !== f.y) { f.x = x; f.y = y; f.g.setAttribute("transform", "translate(" + x.toFixed(2) + " " + y.toFixed(2) + ")"); f.moved = true; }
        if (col !== f.col) { f.col = col; f.fill.setAttribute("fill", col); }
        (byStop[f.stop] || (byStop[f.stop] = [])).push(f);
      });
      const nowMs = performance.now();
      figures.forEach(function(f, key) { if (!seen.has(key)) { f.g.remove(); if (f.shadow) f.shadow.remove(); figures.delete(key); if (!f.gone) stood.set("id:" + f.id, { x: f.x, y: f.y, t: nowMs }); } });
      if (stood.size > 60) stood.forEach(function(p, who) { if (nowMs - p.t > STOOD_MS) stood.delete(who); });
      figures.forEach(shadowFor);
      // Drawn north to south, so a nearer passenger covers a farther one.
      const order = Array.from(figures.values()).sort(function(a, b) { return a.y - b.y || a.i - b.i; });
      let prev = null, same = true;
      for (const f of order) { if (f.g.parentNode !== group || f.g.previousSibling !== prev) { same = false; break; } prev = f.g; }
      if (!same) for (const f of order) group.appendChild(f.g);
      // The talkers of a stop: the two who have waited longest (the head of the queue), turned to each other.
      for (const stop in byStop) {
        const l = byStop[stop].sort(function(a, b) { return a.index - b.index; });
        l.forEach(function(f, k) { f.me = l.length >= 2 && k < 2 ? k : -1; f.n = l.length; });
        if (l.length >= 2) [[l[0], l[1]], [l[1], l[0]]].forEach(function(pair) {
          const a = pair[0], b = pair[1], bearing = Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI;
          a.turn = Math.max(-60, Math.min(60, ((bearing - a.hd + 540) % 360) - 180));
        });
      }
      stats.figures = figures.size;
      needSync = pending;
    }

    function show(f, a) {
      if (!a && !f.busy) return;
      f.busy = !!a;
      const k = a && a.k, d = a && a.d;
      // A pose not built yet waits for a frame with room: the move starts a moment late.
      let q = f.q;
      const q1 = standing(f, k, d);
      if (q1) q = q1; else if (k) return;
      if (q !== f.q) { f.q = q; f.fill.setAttribute("d", q.fill); f.line.setAttribute("d", q.line); }
      const tf = M.transform(a, f.hd, 1);
      if (tf !== f.tf) { f.tf = tf; f.fill.setAttribute("transform", tf); f.line.setAttribute("transform", tf);
        const h = f.hd * Math.PI / 180, x = a && a.x || 0, y = a && a.y || 0;
        f.slideX = x * Math.cos(h) + y * Math.sin(h); f.slideY = x * Math.sin(h) - y * Math.cos(h);
        shadowFor(f); }
    }

    // ---- Walking between stops -------------------------------------------------------------------
    // The game's walking dots (WALKING_DOTS: visual only, one for each transfer walk) drawn as people
    // who face the way they go and step as far as they move: four kept walk frames, a small bounce.
    const walkers = new Map();   // walking dot -> figure
    const STRIDE = 1 / (4 * P.STRIDE * 6.3);   // walk cycles to a map unit
    function walkersTick(now) {
      const wg = window.__walkingTravelerGroup;
      if (wg && wg.style.visibility !== "hidden") wg.style.visibility = "hidden";
      const seen = new Set();
      const anchor = function(stop) { const p = typeof window.waitingDotAnchorPoint === "function" ? window.waitingDotAnchorPoint(stop) : null; return p || travelerQueuePoint(stop); };
      (typeof WALKING_DOTS !== "undefined" ? WALKING_DOTS : []).forEach(function(d) {
        if (now < d.startedAt) return;
        const a = anchor(d.fromStop), b = anchor(d.toStop);
        if (!a || !b) return;
        let f = walkers.get(d);
        if (!f) {
          const c = person("id:" + d.travelerId), g = svg("g"), two = twoPaths(g);
          f = { c: c, g: g, line: two[0], fill: two[1], cache: new Map(), q: null, tf: "", x: 0, y: 0, hd: Math.round(Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI / 15) * 15, length: Math.hypot(b.x - a.x, b.y - a.y) };
          two[1].setAttribute("fill", PLACE_COLORS[d.destPlace] || "#9FB4C4");
          g.setAttribute("class", "figure-walker"); g.setAttribute("data-who", "id:" + d.travelerId); walkers.set(d, f); group.appendChild(g);
          // Straight off a bus: the walk starts where they got off, and joins its line within LEAD_MS.
          const m = movers.get("id:" + d.travelerId);
          if (m && m.leaving) {
            stats.alights.toWalk++; m.to = f;
            if (m.next.length) {   // still on the way to the door: the walk shows them from there
              m.next = []; f.hidden = true; g.style.visibility = "hidden";
              m.done = function() {   // drawn at the door at once: its own place came a frame later, and they flashed ahead on their way (owner's phone, 2026-12-25)
                f.hidden = false; g.style.visibility = ""; f.lead = [m.x - f.x, m.y - f.y, performance.now()];
                g.setAttribute("transform", "translate(" + m.x.toFixed(2) + " " + m.y.toFixed(2) + ") " + (f.rest || "")); };
            } else { f.lead = [m.x - a.x, m.y - a.y, performance.now()]; endMover(m); }
          }
        }
        seen.add(d);
        const t = Math.max(0, Math.min(1, (now - d.startedAt) / d.durationMs)), phase = (t * f.length * STRIDE + f.c.seed * 0.37) % 1, k = Math.floor(phase * 4) % 4;
        f.x = a.x + (b.x - a.x) * t; f.y = a.y + (b.y - a.y) * t;
        if (f.lead) { const u = 1 - (performance.now() - f.lead[2]) / LEAD_MS; if (u > 0) { f.x += f.lead[0] * u; f.y += f.lead[1] * u; } else f.lead = null; }
        const q = kept(f, "w|" + k, function() { return S.solid(f.c, F.walk(f.c, k / 4), { heading: f.hd, scale: 1 }); }, !f.q) || f.q;
        if (q && q !== f.q) { f.q = q; f.fill.setAttribute("d", q.fill); f.line.setAttribute("d", q.line); }
        f.rest = M.transform(M.stride(phase), f.hd, 1);
        f.g.setAttribute("transform", "translate(" + f.x.toFixed(2) + " " + f.y.toFixed(2) + ") " + f.rest);
        shadowFor(f);
      });
      walkers.forEach(function(f, d) { if (!seen.has(d)) { f.g.remove(); if (f.shadow) f.shadow.remove(); walkers.delete(d); } });
      stats.walkers = walkers.size;
    }
    function clearWalkers() {
      walkers.forEach(function(f) { f.g.remove(); if (f.shadow) f.shadow.remove(); });
      walkers.clear();
      const wg = window.__walkingTravelerGroup; if (wg && wg.style.visibility) wg.style.visibility = "";
    }

    // ---- Between the stop and the seat ----------------------------------------------------------
    // Visual only, like the walking dots: the game seats and unseats a passenger when it does, and a
    // figure walks the few steps in between. On board: from where they stood (or last stood, up to
    // STOOD_MS ago) to the seat, which shows them when they get there. Off: from the seat towards the
    // stop, then to where they wait next, into their walk to another stop, or, their trip done, on past
    // the stop, fading out.
    // They walk at the pace of a walk between stops, and through the door of the bus nearest their seat
    // (owner, 2026-12-23). The bus has three doors on its right side; DOORS is where each is along the body,
    // in the bus pictures' pixels from the body's middle (read off the side view), DOOR_OUT how far outside
    // the wall a passenger steps down, in map units.
    const WALK_SPEED = (typeof WALK_TILES_PER_MINUTE === "number" && typeof PAD_SECONDS_PER_MIN === "number" ? WALK_TILES_PER_MINUTE * TILE / PAD_SECONDS_PER_MIN : 25.4);   // map units a second
    const STOOD_MS = 2500, LEAD_MS = 700, AWAY = 12, DOORS = [-137.7, 20.7, 168.3], DOOR_OUT = 2.2, SIDE = 8;   // SIDE: the bus picture that looks east, where a seat's place along the body is its x
    function doorPoint(view, index, seat) {
      const data = window.cityCitaroData, frame = data && data.frames[index], side = data && data.frames[SIDE];
      if (!frame || !side || !side.slots[seat] || !group || !group.isConnected) return null;
      const a = group.getScreenCTM(), b = view.body.getScreenCTM();
      if (!a || !b) return null;
      const along0 = side.slots[seat][0], sc = VEHICLE_LENGTH / data.nominalLengthPixels, h = frame.heading * Math.PI / 180;
      let along = DOORS[0]; DOORS.forEach(function(d) { if (Math.abs(d - along0) < Math.abs(along - along0)) along = d; });
      const out = data.nominalLengthPixels * VEHICLE_WIDTH / VEHICLE_LENGTH / 2 + DOOR_OUT / sc;
      // On the ground: forward is (sin h, -cos h), the right side (cos h, sin h); the camera shortens y.
      const x = (along * Math.sin(h) + out * Math.cos(h)) * sc, y = (-along * Math.cos(h) + out * Math.sin(h)) * Math.sin(78 * Math.PI / 180) * sc, m = a.inverse().multiply(b);
      return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, far: Math.sin(h) < -0.05 };   // far: the doors are on the side away from the camera
    }
    const movers = new Map(), waitingBy = new Map(), stood = new Map();   // by "id:<passenger>"
    function seatPoint(r) {
      if (!group || !group.isConnected) return null;
      const a = group.getScreenCTM(), b = r.g.getScreenCTM();
      if (!a || !b) return null;
      const m = a.inverse().multiply(b);
      return { x: m.e, y: m.f };
    }
    // Where a walking passenger is drawn (owner, 2026-12-23: the roof edge we see is above the people).
    // "cab": inside the bus, with the riders, under the bus's upper body and cut to the cabin. "under":
    // on the ground behind the bus (its doors are on the far side), below the bus pictures. "over": in
    // front of it, with the waiting passengers.
    let under = null;
    function setLayer(m, layer, cab) {
      if (layer === "cab" && !(cab && cab.g.isConnected)) layer = "over";
      if (m.layer === layer) return;
      m.layer = layer; m.inCab = layer === "cab";
      if (m.wrap) { m.wrap.remove(); m.wrap = null; }
      if (layer === "cab") {
        const a = group.getScreenCTM(), b = cab.view.body.getScreenCTM(), k = a && b ? b.inverse().multiply(a) : null;
        m.wrap = svg("g");
        if (k) m.wrap.setAttribute("transform", "matrix(" + [k.a, k.b, k.c, k.d, k.e, k.f].map(function(v) { return v.toFixed(4); }).join(" ") + ")");
        m.wrap.appendChild(m.g); cab.g.appendChild(m.wrap);
      } else if (layer === "under" && window.__busGroup && window.__busGroup.parentNode === group.parentNode) {
        if (!under || !under.isConnected) { under = svg("g"); under.setAttribute("class", "passenger-figures-under"); under.setAttribute("pointer-events", "none"); }
        if (under.nextSibling !== window.__busGroup) group.parentNode.insertBefore(under, window.__busGroup);
        under.appendChild(m.g);
      } else group.appendChild(m.g);
    }
    function endMover(m) { m.g.remove(); if (m.wrap) m.wrap.remove(); if (m.shadow) m.shadow.remove(); if (movers.get(m.who) === m) movers.delete(m.who); }
    function clearMovers() { movers.forEach(function(m) { m.g.remove(); if (m.wrap) m.wrap.remove(); if (m.shadow) m.shadow.remove(); if (m.done) m.done(); }); movers.clear(); stood.clear(); if (under) { under.remove(); under = null; } }
    function aim(m, to) {
      setLayer(m, to.layer || m.layer || "over", to.cab);
      m.x0 = m.x; m.y0 = m.y; m.x1 = to.x; m.y1 = to.y; m.t0 = performance.now(); m.length = Math.hypot(to.x - m.x, to.y - m.y);
      m.ms = Math.max(1, m.length / WALK_SPEED * 1000);
      if (m.length > 0.5) m.hd = Math.round(Math.atan2(to.x - m.x, -(to.y - m.y)) * 180 / Math.PI / 45) * 45;
    }
    function startMover(who, from, to, colour, done) {
      const old = movers.get(who);
      if (old) { if (old.done) old.done(); endMover(old); }
      const g = svg("g"), two = twoPaths(g);
      const m = { who: who, c: person(who), g: g, line: two[0], fill: two[1], cache: new Map(), q: null, x: from.x, y: from.y, hd: 180, done: done || null, leaving: false, fade: 0, fadeLast: 0, next: [], bs: null, walked: 0 };
      two[1].setAttribute("fill", colour); g.setAttribute("class", "figure-mover"); g.setAttribute("data-who", who);
      aim(m, to); movers.set(who, m);
      return m;
    }
    function moversTick() {
      const now = performance.now();
      movers.forEach(function(m) {
        // Off a bus and now waiting here: go to that place, which shows them when they arrive.
        if (m.bs && !m.bs.dwelling) { if (m.done) m.done(); endMover(m); return; }   // the bus has left: they are on it
        if (m.leaving && !m.to) { const f = waitingBy.get(m.who); if (f && !f.gone) { m.to = f; m.fade = m.fadeLast = 0; m.g.removeAttribute("opacity"); m.hidden = false; f.hidden = true; f.g.style.visibility = "hidden"; shadowFor(f);
          if (m.next.length) m.next = [{ x: f.x, y: f.y, layer: m.outLayer }]; else { m.walked += Math.hypot(m.x - m.x0, m.y - m.y0); aim(m, { x: f.x, y: f.y }); }
          m.done = function() { f.hidden = false; f.g.style.visibility = ""; if (figures.get(f.key) === f) shadowFor(f); }; stats.alights.toWait++; } }
        const t = Math.min(1, (now - m.t0) / m.ms), ph = ((m.walked + t * m.length) * STRIDE + m.c.seed * 0.37) % 1, k = Math.floor(ph * 2) % 2;   // two walk frames, a stride each, and the step's bounce
        m.x = m.x0 + (m.x1 - m.x0) * t; m.y = m.y0 + (m.y1 - m.y0) * t;
        const id = "w|" + m.hd + "|" + k, make = function() { return S.solid(m.c, F.walk(m.c, k / 2 + 0.25), { heading: m.hd, scale: 1 }); };
        const q = kept(m, id, make, !m.q) || m.q;   // the first one is not put off: nobody walks unseen
        if (q !== m.q) { m.q = q; m.fill.setAttribute("d", q.fill); m.line.setAttribute("d", q.line); }
        m.g.setAttribute("transform", "translate(" + m.x.toFixed(2) + " " + m.y.toFixed(2) + ") " + M.transform(M.stride(ph), m.hd, 1));
        if (m.fade) { const o = t <= m.fade ? 1 : Math.max(0, 1 - (t - m.fade) / (1 - m.fade)); m.g.setAttribute("opacity", o.toFixed(2)); m.hidden = o < 0.5; }
        shadowFor(m);
        if (t >= 1 && m.next.length) { m.walked += m.length; aim(m, m.next.shift()); if (!m.next.length) m.fade = m.fadeLast; }
        else if (t >= 1) { if (m.leaving && !m.to) stats.alights.away++; if (m.done) m.done(); endMover(m); }
      });
      stats.movers = movers.size;
    }
    // A rider has just been given a seat on a bus at a stop.
    function boards(r, bs, view, index, seat, cab) {
      if (!bs.dwelling || r.who.slice(0, 3) !== "id:") return;
      const f = waitingBy.get(r.who), was = movers.get(r.who), mem = stood.get(r.who), to = seatPoint(r);
      let from = null;
      if (f && !f.gone) { from = { x: f.x, y: f.y }; f.gone = f.hidden = true; f.g.style.visibility = "hidden"; shadowFor(f); stats.boards.fromStop++; }
      else if (was) { from = { x: was.x, y: was.y }; stats.boards.fromStop++; }
      else if (mem && performance.now() - mem.t < STOOD_MS) { from = mem; stats.boards.fromMemory++; }
      else stats.boards.noStart++;
      stood.delete(r.who);
      if (!from || !to) return;
      r.g.style.visibility = "hidden";
      const door = doorPoint(view, index, seat);
      if (door) door.layer = door.far ? "under" : "over";
      const m = startMover(r.who, from, door || to, r.col, function() { r.g.style.visibility = ""; });
      if (door) m.next = [{ x: to.x, y: to.y, layer: "cab", cab: cab }];
      m.bs = bs;
    }
    // A rider's seat has just been emptied on a bus at a stop.
    function alights(r, bs, view, index, seat, cab) {
      if (!bs.dwelling || r.who.slice(0, 3) !== "id:" || bs.dwellStopNid == null) return;
      const from = seatPoint(r), q = typeof travelerQueuePoint === "function" ? travelerQueuePoint(bs.dwellStopNid) : null;
      if (!from || !q) return;
      const door = doorPoint(view, index, seat) || from, d = Math.hypot(q.x - door.x, q.y - door.y) || 1, out = door.far ? "under" : "over";
      const away = { x: q.x + (q.x - door.x) / d * AWAY, y: q.y + (q.y - door.y) / d * AWAY, layer: out };
      const m = startMover(r.who, from, door === from ? away : { x: door.x, y: door.y, layer: "cab", cab: cab }, r.col, null);
      m.leaving = true; m.outLayer = out; m.fadeLast = d / (d + AWAY); m.g.setAttribute("class", "figure-mover figure-leaving");
      if (door === from) m.fade = m.fadeLast; else m.next = [away];
    }

    // ---- Riding ----------------------------------------------------------------------------------
    // On a bus drawn with its roof open, each rider's dot becomes a person: seated by the windows facing
    // the way the bus goes, standing in the aisle. They are drawn under the bus's upper body, as the dots
    // are, so the roof edge we see covers them; the upper body's far wall is cut away where it would cover
    // a rider, and the riders are clipped to the cabin opening stretched away from the camera.
    const RIDER_SCALE = 0.85, RIDER_Z0 = 0.51, FAR_WALL = 1.6, STAND_TURNS = [0, 90, -90, 0, 90, -90, 180];
    const RIM_SHIFT = 36;   // bus picture pixels
    // The part of the cabin opening where the upper body shows the far wall's inside: the opening that is
    // also the opening moved RIM_SHIFT up. The roof edge beyond it stays, above the people.
    function farWall(opening) {
      let out = opening.map(function(q) { return [q[0], q[1] - RIM_SHIFT]; });
      const sign = opening.reduce(function(a, q, i) { const n = opening[(i + 1) % opening.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0) > 0 ? 1 : -1;
      opening.forEach(function(a, i) {   // cut by each edge of the opening in turn
        const b = opening[(i + 1) % opening.length], side = function(q) { return sign * ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])); }, next = [];
        out.forEach(function(q, k) { const n = out[(k + 1) % out.length], sq = side(q), sn = side(n);
          if (sq >= 0) next.push(q);
          if ((sq >= 0) !== (sn >= 0)) { const t = sq / (sq - sn); next.push([q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]); } });
        out = next;
      });
      return out.length >= 3 ? out : [[0, 0], [0, 0], [0, 0]];
    }
    function dropCab(cab) { cab.g.remove(); cab.clip.remove(); cab.rim.remove(); if (cab.view.foreground) cab.view.foreground.removeAttribute("clip-path"); }
    const openings = new Map();   // bus picture -> the clip's points
    function ridersDraw(bus, route, bs, index) {
      const view = bus.__citaroView, data = window.cityCitaroData;
      if (!view || !data) return;
      drawn.set(bs, [bus, route, bs, index]);
      if (off) return;
      let cab = view.figures;
      const firstCab = !cab || cab.g.parentNode !== view.body;   // a bus coming into the drawing: its riders are on board already
      if (view.kind !== "cutaway" || !PERF.passengerDots) { if (cab) { dropCab(cab); view.figures = null; } return; }
      const frame = data.frames[index], sc = VEHICLE_LENGTH / data.nominalLengthPixels;
      if (!cab || cab.g.parentNode !== view.body) {
        const clip = svg("clipPath"), poly = svg("polygon"), g = svg("g"), id = "figure-cabin-" + (++serial);
        clip.setAttribute("id", id); clip.setAttribute("clipPathUnits", "userSpaceOnUse"); clip.appendChild(poly);
        g.setAttribute("clip-path", "url(#" + id + ")"); g.setAttribute("class", "figure-cabin"); g.setAttribute("pointer-events", "none");
        // Under the bus's upper body, as the dots are, so the roof edge we see covers the people; the
        // upper body is cut where its far wall would cover them (the cabin opening moved RIM_SHIFT up).
        const rim = svg("clipPath"), rimPath = svg("path"), rimId = "figure-rim-" + serial;
        rim.setAttribute("id", rimId); rim.setAttribute("clipPathUnits", "userSpaceOnUse"); rimPath.setAttribute("clip-rule", "evenodd"); rim.appendChild(rimPath);
        view.body.insertBefore(clip, view.foreground); view.body.insertBefore(rim, view.foreground); view.body.insertBefore(g, view.foreground);
        view.foreground.setAttribute("clip-path", "url(#" + rimId + ")");
        cab = view.figures = { view: view, g: g, clip: clip, poly: poly, rim: rim, rimPath: rimPath, index: -1, riders: new Map(), order: "" };
      }
      if (cab.index !== index) {
        let pts = openings.get(index);
        if (!pts) { pts = window.FigureRig.hull(frame.opening.concat(frame.opening.map(function(q) { return [q[0], q[1] - FAR_WALL / sc]; })).map(function(q) { return [q[0] * sc, q[1] * sc, 0]; }), 1).map(function(q) { return q[0].toFixed(3) + "," + q[1].toFixed(3); }).join(" "); openings.set(index, pts); }
        cab.poly.setAttribute("points", pts);
        cab.rimPath.setAttribute("d", "M-300-300H300V300H-300Z M" + farWall(frame.opening).map(function(q) { return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L") + "Z");
      }
      const shown = bs.seatShown || [], travelers = bs.seatDisplayTraveler || bs.seatTraveler || [], t = secs();
      let order = "";
      for (let i = 0; i < NUM_DOTS; i++) {
        const dot = view.dots.get(i);
        let r = cab.riders.get(i);
        if (!dot || !shown[i] || !frame.slots[i]) { if (r) { if (!shown[i]) alights(r, bs, view, index, i, cab); r.g.remove(); cab.riders.delete(i); } continue; }
        if (dot.style.visibility !== "hidden") dot.style.visibility = "hidden";
        const who = travelers[i] && travelers[i].id != null ? "id:" + travelers[i].id : "seat:" + i, stand = i % 3 === 1;
        let isNew = false;
        if (!r || r.who !== who) {
          if (r) { alights(r, bs, view, index, i, cab); r.g.remove(); }
          isNew = true;
          const c = person(who, stand ? {} : { aid: "none" }), g = svg("g"), two = twoPaths(g);
          r = { who: who, c: c, g: g, line: two[0], fill: two[1], cache: new Map(), q: null, tf: "", col: "", dir: -1, i: serial++,
            turn: stand && c.aid !== "wheelchair" ? STAND_TURNS[Math.floor(hash(c.seed * 3 + 1) * STAND_TURNS.length)] : 0, side: stand ? (hash(c.seed + 3) < 0.5 ? -1 : 1) : (i % 3 === 0 ? -1 : 1) };
          cab.riders.set(i, r); cab.g.appendChild(g); cab.order = "";
        }
        const col = dot.getAttribute("fill");
        if (col !== r.col) { r.col = col; r.fill.setAttribute("fill", col); }
        r.stand = stand; riderOutline(r, cab, frame);
        if (cab.index !== index || !r.placed) { r.placed = true; r.g.setAttribute("transform", "translate(" + (frame.slots[i][0] * sc).toFixed(2) + " " + (frame.slots[i][1] * sc).toFixed(2) + ")"); }
        if (isNew && !firstCab) { if (col !== r.col) { r.col = col; r.fill.setAttribute("fill", col); } boards(r, bs, view, index, i, cab); }
        order += i + ",";
      }
      // Drawn from the far side of the cabin to the near one.
      if (cab.index !== index || cab.order !== order) {
        Array.from(cab.riders.keys()).sort(function(a, b) { return frame.slots[a][1] - frame.slots[b][1] || a - b; }).forEach(function(i) { cab.g.appendChild(cab.riders.get(i).g); });
        cab.order = order;
      }
      cab.index = index; cabins.add(cab);
    }
    // A rider's outline is for one of 8 directions of the bus, not each of its picture's 32, and a new
    // direction is built only once the bus has kept it for RIDER_SETTLE frames: through a turn the riders
    // keep the outline they had, and a passenger needs about one outline for each street they ride along.
    const RIDER_SETTLE = 20;
    function riderOutline(r, cab, art) {
      const dir = ((Math.round(art.heading / 45) % 8) + 8) % 8;
      if (r.dir === dir && r.q) return;
      if (cab.dir !== dir) { cab.dir = dir; cab.dirAt = frame; }
      if (r.q && frame - cab.dirAt < RIDER_SETTLE) return;
      const hd = dir * 45 + r.turn;
      const q = kept(r, "r|" + dir, function() { return S.solid(r.c, r.stand ? F.ride(r.c, r.i, r.side, 0) : F.sit(r.c, r.i, r.side), { heading: hd, scale: RIDER_SCALE, line: 0.9, z0: RIDER_Z0 }); }, !r.q);
      if (q) { r.q = q; r.dir = dir; r.hd = hd; r.tf = null; r.fill.setAttribute("d", q.fill); r.line.setAttribute("d", q.line); }
    }
    // A bus is drawn again only when what it shows changes, so each frame the cabins are gone over here:
    // outlines still owed, and the riding moves (rare, and never a new outline).
    const cabins = new Set(), drawn = new Map();   // drawn: each bus's last drawing, to give it riders when the trial is switched back on
    let off = false;                                // GoodServiceFigures.pause: the dots again, for a like-for-like measurement
    function pause(on) {
      off = !!on; needSync = true;
      if (off) { clear(); cabins.forEach(function(cab) { dropCab(cab); cab.view.figures = null; cab.view.dots.forEach(function(d) { d.style.visibility = ""; }); }); cabins.clear(); }
      else drawn.forEach(function(args, bs) { if (args[0].isConnected) ridersDraw.apply(null, args); else drawn.delete(bs); });
    }
    function ridersTick(t) {
      let n = 0;
      cabins.forEach(function(cab) {
        if (!cab.g.isConnected) { cabins.delete(cab); return; }
        const art = window.cityCitaroData.frames[cab.index];
        cab.riders.forEach(function(r) {
          n++;
          riderOutline(r, cab, art);
          if ((frame + r.i) % READ_EVERY && r.tf !== null) return;
          const a = M.at(r.c, "riding", t), tf = a ? M.transform(a, r.hd || 0, RIDER_SCALE) : "";
          if (tf !== r.tf) { r.tf = tf; r.fill.setAttribute("transform", tf); r.line.setAttribute("transform", tf); }
        });
      });
      stats.riders = n;
    }
    if (window.cityBusSprites && typeof window.cityBusSprites.draw === "function") {
      const drawBus = window.cityBusSprites.draw;
      window.cityBusSprites.draw = function(bus, route, bs, index) {
        const r = drawBus.apply(this, arguments);
        const t0 = stats.timed ? performance.now() : 0;
        try { ridersDraw(bus, route, bs, index); if (t0) stats.ridersMs += performance.now() - t0; } catch (e) { if (!stats.error) { stats.error = String(e && e.stack || e); console.error("passenger figures", e); } }
        return r;
      };
    }

    // Overdue passengers jump to be noticed (maps/passenger-patience.js makes their dots jump; the dots
    // are hidden here, so their figures do it: straight up and down, the shadow staying on the ground).
    // Returns how high they jump, in map units (0: nobody), for the cue that rides up with them.
    const jumping = new Set(), JUMP_UP = 4;   // map units
    window.passengerFiguresJump = function(dots, ms, stagger) {
      if (off || schematic()) return 0;
      const now = performance.now();
      let n = 0;
      dots.forEach(function(d, i) { const f = figures.get(d.dataset.stopId + "|" + d.dataset.travelerKey); if (f && !f.gone) { f.jumpAt = now + i * stagger; f.jumpMs = ms; jumping.add(f); n++; } });
      stats.jumps = (stats.jumps || 0) + n;
      return n ? JUMP_UP : 0;
    };
    // For the cue that stands over one passenger (maps/passenger-patience.js): the top of the head of a
    // waiting dot's figure, in map units, or null where the dot has none. Read once from the outline's own
    // points (a polygon: M, L and Z), not asked of the page, which would have to lay the map out to answer.
    window.passengerFigureHead = function(dot) {
      if (off || schematic()) return null;
      const f = figures.get(dot.dataset.stopId + "|" + dot.dataset.travelerKey);
      if (!f || f.gone || !(f.x === f.x) || !f.q) return null;
      if (f.q.top === undefined) {
        const n = String(f.q.line).match(/-?\d*\.?\d+/g) || [];
        let top = 0;
        for (let i = 1; i < n.length; i += 2) if (+n[i] < top) top = +n[i];
        f.q.top = top;
      }
      return { x: f.x, y: f.y + f.q.top };
    };
    function jumpsTick() {
      const now = performance.now();
      jumping.forEach(function(f) {
        const u = (now - f.jumpAt) / f.jumpMs, live = figures.get(f.key) === f;
        if (u < 0 && live) return;
        const up = live && u < 1 ? JUMP_UP * Math.sin(Math.PI * u) : 0;
        if (live) f.g.setAttribute("transform", "translate(" + f.x.toFixed(2) + " " + (f.y - up).toFixed(2) + ")");
        if (!live || u >= 1) jumping.delete(f);
      });
    }
    function tick() {
      frame++; built = 0;
      const nowT = performance.now(); tokens = Math.min(BUILDS_SAVED, tokens + (nowT - tokensAt) * BUILDS_A_SECOND / 1000); tokensAt = nowT;
      if (off) return;
      if (schematic()) { if (figures.size) { clear(); needSync = true; } clearWalkers(); return; }
      const tg = window.__travelerGroup, count = tg ? tg.childElementCount : 0;
      if (shadows && !shadows.isConnected) needSync = true;   // the map was drawn again
      if (needSync || tg !== dotGroup || count !== lastCount) { lastCount = count; sync(); }
      if (jumping.size) jumpsTick();
      ridersTick(secs());
      if (group && group.isConnected) { walkersTick(typeof gameClockMs === "function" ? gameClockMs() : performance.now()); moversTick(); }
      if (!figures.size) return;
      const t = secs();
      // A stop's talk without a voice (Sound off, out of hearing, more stops than voices): the same decisions, silently.
      if (frame % READ_EVERY === 0) {
        const stops = new Set();
        figures.forEach(function(f) { if (f.me === 0) stops.add(f.stop); });
        stops.forEach(function(stop) {
          const c = audio && audio.crowd(stop), tk = talkOf(stop);
          tk.r = c ? M.restless(c.u) : 0; tk.each = c ? c.each : null;
          if (c && c.voiced) return;
          if (tk.realUntil && t < tk.realUntil + 4) return;
          const before = tk.phrases.length ? tk.phrases[tk.phrases.length - 1].from : -1;
          tk.layers.forEach(function(L) { if (L.next < t - 5) L.next = t + tk.rnd(); });   // idle for a while: start afresh, not from then
          M.talkStep(tk, tk.r, t, 2);
          if (tk.phrases.length && tk.phrases[tk.phrases.length - 1].from !== before) stats.standIn++;
        });
        talkers.forEach(function(tk, stop) { if (!stops.has(stop) && !(tk.realUntil > t - 10)) talkers.delete(stop); });
      }
      // A bus that has just stopped: those it will take see it (once for each stop it makes).
      if (frame % READ_EVERY === 0) drawn.forEach(function(args, bs) {
        if (!args[0].isConnected) { drawn.delete(bs); return; }
        if (!bs.dwelling || !bs.boardTravelers || bs.__figuresSaw === bs.dwellStartedAt) return;
        bs.__figuresSaw = bs.dwellStartedAt;
        bs.boardTravelers.forEach(function(tr, n) { const f = tr && waitingBy.get("id:" + tr.id); if (f && !f.gone && f.busAt == null) { f.busAt = t + 0.12 * (n % 4); f.busMood = M.moodName(f.r || 0); stats.sawBus = (stats.sawBus || 0) + 1; } });
      });
      figures.forEach(function(f) {
        if ((frame + f.i) % READ_EVERY) return;
        const tk = talkers.get(f.stop);
        // Their bus has pulled in: one short move by the mood they were in, before anything else.
        let a = null;
        if (f.busAt != null && t >= f.busAt) { a = M.busAt(f.c, f.busMood, t - f.busAt); if (!a) f.busAt = null; }
        if (!a && f.me >= 0 && tk) a = M.talkAt(f.c, f.me, tk.phrases, t, f.turn || 0);
        if (!a) {
          const stopR = tk && tk.r != null ? tk.r : (function() { const c = audio && audio.crowd(f.stop); return c ? M.restless(c.u) : 0; })();
          const c1 = tk && tk.each ? tk.each : (function() { const c = audio && audio.crowd(f.stop); return c ? c.each : null; })();
          const own = c1 && c1[f.id] != null ? M.restless(c1[f.id]) : stopR;
          f.r = M.ownMood(stopR, own);
          a = M.at(f.c, f.r, t);
        }
        show(f, a);
      });
    }

    const drawWaiting = drawWaitingTravelers;
    drawWaitingTravelers = function() { const dirty = typeof travelersDirty !== "undefined" && travelersDirty; const r = drawWaiting.apply(this, arguments); if (dirty) needSync = true; return r; };
    const animateBefore = animate;
    animate = function() { const r = animateBefore.apply(this, arguments); const t0 = stats.timed ? performance.now() : 0; try { tick(); if (t0) { stats.tickMs += performance.now() - t0; stats.ticks++; } } catch (e) { if (!stats.error) { stats.error = String(e && e.stack || e); console.error("passenger figures", e); } } return r; };
    new MutationObserver(function() { needSync = true; }).observe(wrap, { attributes: true, attributeFilter: ["class"] });

    // For checks and the developer: what is drawn, and each stop's mood and talk.
    window.GoodServiceFigures = {
      stats: stats,
      shadows: function() { return shadows && shadows.isConnected ? shadows.childElementCount : 0; },
pause: pause,
      list: function() { return Array.from(figures.values()).map(function(f) { return { key: f.key, stop: f.stop, x: f.x, y: f.y, me: f.me, r: f.r, busy: f.busy, tf: f.tf }; }); },
      talk: function(stop) { const tk = talkers.get(String(stop)); return tk ? { r: tk.r, phrases: tk.phrases.slice(), real: !!tk.realUntil } : null; }
    };
  }
})();
