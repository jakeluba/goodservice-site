/* The network picture (owner, 2026-12-23 and 2026-12-24; DECISIONS.md): the
 * player's network as a poster without the interface, to look at and to save.
 *
 * Once the map is passed, a camera button beside Next opens a full-window dialog (the
 * rail had one too until the owner found it unnecessary, 2026-12-24). The
 * poster is a portrait sheet: the map's baked
 * overview with its colour taken out and darkened, so that only the routes
 * carry colour; the lines of the routes with a bus on them (one without is
 * left out, 2026-12-27), bold, laid by the game's own lane rules
 * (routeSeparatedGeometry) at the poster's width; a light dot where a route
 * serves a stop and a bar where routes share one; the place names in one
 * quiet colour, moved clear of the lines; and a title block with the level,
 * the result, three plain facts and the route colours. No stop codes, no
 * arrows, no stops left unserved. Round it, the card (2026-12-26 and
 * 2026-12-27): a frame in the tier's colour, the map's number in the course
 * in the top margin, and a window with a painted portrait of one building
 * that stands by the network (none until the paintings come; see PORTRAITS).
 * It is drawn on a canvas of its own from the
 * network itself, never from the screen, so the panels, the camera, the
 * window's size and the view shown do not matter.
 *
 * Display only: nothing here touches routes, scoring or the simulation.
 *
 * Opened from a file (file://), the browser lets a page show a canvas that
 * holds a picture read from disk, here the map's overview, but not turn it
 * into an image file. The canvas itself is then shown, and Save image stays
 * off with the reason beside it (owner, 2026-12-23: "It shows 'The picture
 * could not be drawn.'").
 */
(function() {
  "use strict";
  if (typeof document === "undefined") return;
  const BG = "#111310", INK = "#f2efe7", MUTED = "#a1a69c", RULE = "#3a4037", GOLD = "#ddb44f";
  // The sheet, in its own pixels: 1600 wide, the map in a field of 1380 at
  // most 1.25 times as high, a margin of 110 around.
  const SHEET_W = 1600, MARGIN = 110, FIELD = SHEET_W - 2 * MARGIN, FIELD_MAX_H = Math.round(FIELD * 1.25);
  const TITLE_GAP = 70, TITLE_H = 250, FOOT = 60;
  const LINE = 14, CASING = 3, LANE = LINE + 2 * CASING, CORNER = 16;   // a route line, its dark edge, lane to lane
  const DOT = 4.6, NAME = 21;               // a stop's dot (radius), a place name's size
  const CITY_DIM = 0.38;                    // how far the grey city is darkened towards the sheet
  // The card (owner, 2026-12-26 and 2026-12-27; DECISIONS.md): a frame in the
  // tier's colour round the sheet, the map's number in the course in the top
  // margin, and a window in the title block with a painted portrait of one
  // building that stands by the network.
  const FRAME = 42, PORTRAIT_W = 330, PORTRAIT_H = 220, NEAR = 4;
  // The buildings that have a portrait, or will: rare, or a fine sight, and
  // together on every course map. Rarest first (how many plots of the 19
  // course maps show each, census of 2026-12-27; then the family's count,
  // then the name). A network shows the first of these that stands within
  // NEAR tiles of a stop it serves.
  const PORTRAITS = ["civic-court", "kiosk-glass", "long-factory", "long-school", "long-terrace", "ref-civic-04",
    "ref-industrial-wide-02", "ref-unique-01", "ref-com-wide-02", "civic-e-01", "commercial-parking", "ref-pavilion-01",
    "sawtooth-workshop", "terrace-wide", "civic-e-02", "civic-s-02", "civic-n-01", "civic-n-02", "civic-w-03", "kiosk-slate",
    "shops-n-01", "civic-w-01", "shops-s-01", "kiosk-w-01", "civic-s-01",
    // Added 2026-12-29, last so that no other card changes: with the
    // buildings' distances, gardens and roof looks, 1004 shows none of the
    // others any more (DECISIONS.md, "The card's buildings after the city's
    // new order").
    "store-s-01"];
  // The portraits painted so far (art-requests/card-portraits-18), by building.
  const PORTRAIT_FILES = {};
  let dialog = null, blobUrl = null, blob = null, taking = 0, laid = null;
  // Each showing of the dialog has a number; closing it moves the number on,
  // so a picture still being drawn for a dialog since closed is thrown away
  // (review of #496: it filled the closed dialog and enabled Save).
  let showing = 0;

  function css() {
    if (document.getElementById("networkPictureCss")) return;
    const style = document.createElement("style");
    style.id = "networkPictureCss";
    style.textContent = [
      "#networkPicture{box-sizing:border-box;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;",
      "background:var(--bg,#111310);color:var(--text,#f2efe7);font-family:var(--sans)}",
      "#networkPicture[open]{display:flex;flex-direction:column}",
      "#networkPicture .np-head{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;flex:none}",
      "#networkPicture h2{font:620 18px var(--display,var(--sans));margin:0}",
      "#networkPicture .np-body{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;padding:0 18px}",
      "#networkPicture img,#networkPicture canvas{max-width:100%;max-height:100%;display:block;border:1px solid var(--border-soft,#2c312a)}",
      "#networkPicture .np-note{font:14px var(--sans);color:var(--muted,#a1a69c)}",
      "#networkPicture .np-foot{display:flex;gap:12px;justify-content:flex-end;align-items:center;padding:14px 18px;flex:none}",
      "#networkPicture .np-why{margin-right:auto}",
      "#networkPicture button{font:600 14px var(--sans);min-height:40px;padding:0 16px;color:var(--text,#f2efe7);background:var(--surface,#191c18);",
      "border:1px solid var(--border,#3a4037);border-radius:0;cursor:pointer;white-space:nowrap;flex:none}",
      "#networkPicture button.primary{background:var(--accent,#ddb44f);border-color:var(--accent,#ddb44f);color:#1a1a1a}",
      "#networkPicture button:disabled{opacity:.5;cursor:default}",
      // Beside Next once the map is passed: a quiet square with a camera (owner,
      // 2026-12-25). The panel is a column, so the button is drawn up into
      // Next's row and Next leaves it the room.
      "#networkPicturePassBtn{display:flex;align-items:center;justify-content:center;flex:none;align-self:flex-end;box-sizing:border-box;",
      "width:var(--ui-control-size,36px);height:var(--ui-control-size,36px);margin:calc(-12px - var(--ui-control-size,36px)) 14px 12px 0;padding:0;",
      "border:1px solid var(--border,#3a4037);border-radius:0;background:transparent;color:var(--text,#f2efe7);cursor:pointer}",
      "#networkPicturePassBtn[hidden]{display:none}",
      "#networkPicturePassBtn:hover,#networkPicturePassBtn:focus-visible{border-color:var(--accent,#ddb44f)}",
      "#networkPicturePassBtn svg{width:var(--ui-symbol-size,18px);height:var(--ui-symbol-size,18px);flex:none}",
      "#layoutTopHud.has-picture #nextLevelBtn{margin-right:calc(22px + var(--ui-control-size,36px))!important}",
      "#layoutTopHud.has-notes #networkPicturePassBtn{order:-2}",
      // A phone held upright lays the panel out as a grid: both stand in Next's row.
      "@media (orientation:portrait) and (max-width:600px){",
      "#layoutTopHud.has-picture #nextLevelBtn{margin-right:64px!important}",
      "#layoutTopHud #networkPicturePassBtn{grid-column:1 / -1;grid-row:2;justify-self:end;align-self:stretch;width:44px;height:auto;margin:8px 12px 8px 0}}",
    ].join("");
    document.head.appendChild(style);
  }

  function ensure() {
    if (dialog) return dialog;
    css();
    dialog = document.createElement("dialog");
    dialog.id = "networkPicture";
    dialog.setAttribute("aria-label", "Network picture");
    dialog.innerHTML = '<div class="np-head"><h2>Network picture</h2><button type="button" id="networkPictureClose" aria-label="Close" title="Close">\u00d7</button></div>' +
      '<div class="np-body"><span class="np-note" role="status"></span></div>' +
      '<div class="np-foot"><span class="np-note np-why" role="status"></span><button type="button" class="primary" id="networkPictureSave" disabled>Save image</button></div>';
    dialog.querySelector("#networkPictureClose").onclick = close;
    dialog.querySelector("#networkPictureSave").onclick = save;
    // Escape closes it without close() below: the number moves on at once all
    // the same. The close event comes a moment after the closing, and the
    // dialog may be open again by then, with a picture of its own on the way.
    dialog.addEventListener("cancel", function() { showing++; });
    dialog.addEventListener("close", function() { if (!dialog.open) release(); });
    document.body.appendChild(dialog);
    return dialog;
  }
  // A closed dialog holds no picture and offers none to save, whether it
  // was closed before the picture came or after.
  function release() {
    showing++;
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
    blob = null;
    if (!dialog || dialog.open) return;
    dialog.querySelector(".np-body").innerHTML = "";
    dialog.querySelector(".np-why").textContent = "";
    dialog.querySelector("#networkPictureSave").disabled = true;
  }
  function close() {
    if (!dialog || !dialog.open) return;
    showing++;
    if (typeof dialog.close === "function") dialog.close(); else { dialog.removeAttribute("open"); release(); }
  }
  function note(text) {
    const body = dialog.querySelector(".np-body");
    body.innerHTML = '<span class="np-note" role="status"></span>';
    body.firstChild.textContent = text;
  }

  const frames = function(n) {
    return new Promise(function(done) {
      const step = function() { if (n-- <= 0) done(); else requestAnimationFrame(step); };
      step();
    });
  };
  // The map's extent in map units: the bake's tiles, or else what the map draws.
  function mapBox() {
    const under = document.getElementById("mapUnderlay");
    if (under && under.isConnected && under.__tiles && typeof TILE === "number")
      return { x: 0, y: 0, w: under.__tiles[0] * TILE, h: under.__tiles[1] * TILE, under: under };
    const b = document.getElementById("map").getBBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height, under: null };
  }

  function captionParts() {
    let level = "", score = "", tier = "";
    try { level = levelLabelText(); } catch (_) {}
    const el = document.getElementById("scorePercent");
    if (el && el.style.display !== "none") score = ((el.innerText || "").replace(/\s+/g, "").match(/^\d+(\.\d)?%/) || [""])[0];
    const t = document.getElementById("scoreTier");
    if (t) tier = (/\btier-(gold|silver|pass)\b/.exec(t.className) || ["", ""])[1];
    return { level: level, score: score, tier: tier };
  }
  function fileName() {
    const level = captionParts().level.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return "good-service" + (level ? "-" + level : "") + ".png";
  }
  function says() {
    const p = captionParts();
    return "Your network: " + [p.level, p.tier === "pass" ? "passed" : p.tier, p.score].filter(Boolean).join(", ");
  }

  // A route on the poster runs down the middle of its road, whichever lane
  // the bus takes: out and back along a road is one line, and the routes of
  // a road make one bundle (drawn lane by lane, at this width, the two
  // directions' bundles lay over each other). The path is the route's tiles
  // run by run, each straight run moved to the middle of the road it is on,
  // as steps of half a tile so that routes sharing a road share its steps.
  const MAX_ROAD = 8;                       // tiles across at most: further than that is the cross street
  function roadMiddle(c, r, along) {
    const road = function(n) { return surfaceTypeAt(along ? c : c + n, along ? r + n : r) === SURFACE_ROAD; };
    let lo = 0, hi = 0;
    while (lo > -MAX_ROAD - 1 && road(lo - 1)) lo--;
    while (hi < MAX_ROAD + 1 && road(hi + 1)) hi++;
    return hi - lo + 1 > MAX_ROAD ? null : (along ? r : c) + (lo + hi) / 2;
  }
  function centreline(tiles) {
    const n = tiles.length, closed = n > 2 && tiles[0][0] === tiles[n - 1][0] && tiles[0][1] === tiles[n - 1][1];
    const steps = [];
    for (let i = 0; i + 1 < n; i++) steps.push([tiles[i + 1][0] - tiles[i][0], tiles[i + 1][1] - tiles[i][1]]);
    if (!steps.length || steps.some(function(d) { return Math.abs(d[0]) + Math.abs(d[1]) !== 1; })) return null;
    const same = function(a, b) { return a[0] === b[0] && a[1] === b[1]; }, m = steps.length;
    // A loop is read from one of its corners, so that no run is cut in two.
    let start = 0;
    if (closed) { while (start < m && same(steps[start], steps[(start + m - 1) % m])) start++; if (start === m) return null; }
    const runs = [];
    for (let j = 0; j < m; j++) {
      const i = (start + j) % m, d = steps[i], last = runs[runs.length - 1];
      if (last && same(last.d, d)) last.tiles.push(tiles[i + 1]); else runs.push({ d: d, tiles: [tiles[i], tiles[i + 1]] });
    }
    runs.forEach(function(run) {
      const along = run.d[0] !== 0;          // travelling along x: the road is measured across, in y
      const mids = run.tiles.map(function(t) { return roadMiddle(t[0], t[1], along); }).filter(function(v) { return v !== null; }).sort(function(a, b) { return a - b; });
      run.along = along;
      run.mid = mids.length ? mids[Math.floor((mids.length - 1) / 2)] : run.tiles[0][along ? 1 : 0];
    });
    const point = function(run, t) { return run.along ? [t[0], run.mid] : [run.mid, t[1]]; };
    const turn = function(a, b) {             // where run a hands over to run b
      if (a.along !== b.along) return [a.along ? b.mid : a.mid, a.along ? a.mid : b.mid];
      return point(a, a.tiles[a.tiles.length - 1]);
    };
    const corners = [];
    if (!closed) corners.push(point(runs[0], runs[0].tiles[0]));
    for (let j = 0; j + 1 < runs.length; j++) corners.push(turn(runs[j], runs[j + 1]));
    if (closed) corners.push(turn(runs[runs.length - 1], runs[0])); else corners.push(point(runs[runs.length - 1], runs[runs.length - 1].tiles[runs[runs.length - 1].tiles.length - 1]));
    if (closed) corners.push(corners[0]);
    const edges = [];
    let at = corners[0];
    corners.slice(1).forEach(function(to) {
      [0, 1].forEach(function(axis) {
        while (at[axis] !== to[axis]) {
          const next = at.slice(); next[axis] += to[axis] > at[axis] ? 0.5 : -0.5;
          edges.push({ u: at, v: next }); at = next;
        }
      });
    });
    return edges;
  }

  // The routes that are on the picture: those with a bus. One without is only
  // drawn on the map; nobody can ride it, and the score leaves it out too.
  function runningRoutes() {
    return routes.filter(function(r) { return r && r.route && r.buses > 0; });
  }
  // The routes as lines on the sheet: each a list of points, its corners
  // rounded, and whether it closes. `to` turns a map point into a sheet point.
  function routeLines(k, to) {
    let list = [], geometry = [];
    try {
      list = runningRoutes().filter(function(r) { return r.route.edges && r.route.edges.length; });
      // Laid by the game's own lane rules, on the middles of the roads.
      geometry = routeSeparatedGeometry(list.map(function(r) {
        let edges = null;
        try { edges = centreline(r.route.tileSeq || []); } catch (_) {}
        return { route: { edges: edges && edges.length ? edges : r.route.edges } };
      }), LANE / k);
    } catch (_) { return []; }
    return geometry.map(function(item, i) {
      const pts = [];
      const add = function(x, y) {
        const q = to(x, y), last = pts[pts.length - 1];
        if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.01) pts.push(q);
      };
      (item.segments || []).forEach(function(s) { add(s.x1, s.y1); add(s.x2, s.y2); });
      const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.5;
      if (closed) pts.pop();
      return { route: list[i], colour: list[i].color, pts: rounded(straightened(pts, closed), closed), closed: closed };
    }).filter(function(l) { return l.pts.length > 1; });
  }
  // Without the points that lie on a straight run.
  function straightened(pts, closed) {
    const n = pts.length;
    return pts.filter(function(p, i) {
      if (!closed && (i === 0 || i === n - 1)) return true;
      const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
      return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 0.01;
    });
  }
  // Each corner replaced by a short curve, as points: the same list is drawn,
  // measured for the stops and kept clear of the names.
  function rounded(pts, closed) {
    const n = pts.length, out = [];
    if (n < 3) return pts.slice();
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (!closed && (i === 0 || i === n - 1)) { out.push(p); continue; }
      const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const r = Math.min(CORNER, la / 2, lb / 2);
      const s = [p[0] + (a[0] - p[0]) / la * r, p[1] + (a[1] - p[1]) / la * r], e = [p[0] + (b[0] - p[0]) / lb * r, p[1] + (b[1] - p[1]) / lb * r];
      for (let t = 0; t <= 6; t++) {
        const u = t / 6, v = 1 - u;
        out.push([v * v * s[0] + 2 * v * u * p[0] + u * u * e[0], v * v * s[1] + 2 * v * u * p[1] + u * u * e[1]]);
      }
    }
    return out;
  }
  function eachSegment(line, fn) {
    const n = line.pts.length;
    for (let i = 0; i < (line.closed ? n : n - 1); i++) fn(line.pts[i], line.pts[(i + 1) % n]);
  }
  function nearestOn(line, x, y) {
    let best = null;
    eachSegment(line, function(a, b) {
      const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2));
      const q = [a[0] + dx * t, a[1] + dy * t], d = Math.hypot(q[0] - x, q[1] - y);
      if (!best || d < best.d) best = { x: q[0], y: q[1], d: d };
    });
    return best;
  }
  // Points every few pixels along the lines: what a name must stay clear of.
  function samples(lines) {
    const out = [];
    lines.forEach(function(line) {
      eachSegment(line, function(a, b) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(1, Math.ceil(len / 6));
        for (let i = 0; i <= steps; i++) out.push([a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]);
      });
    });
    return out;
  }

  // Where the routes stop: for each stop a route serves, the point of that
  // route's line beside it. A stop two routes serve gets one mark across them.
  function stopMarks(lines, to, k) {
    const byStop = {};
    lines.forEach(function(line) {
      let ids = [];
      try { ids = stopsOn(line.route.route); } catch (_) {}
      Array.from(new Set(ids)).forEach(function(id) {
        let rect = null;
        try { rect = stopFootprintRect(id); } catch (_) {}
        if (!rect) return;
        const c = to(rect.cx, rect.cy), q = nearestOn(line, c[0], c[1]);
        if (q && q.d < 2.5 * TILE * k) (byStop[id] = byStop[id] || []).push(q);
      });
    });
    return Object.keys(byStop).map(function(id) { return byStop[id]; });
  }

  // The place names: each at the middle of its place's stops, or the nearest
  // spot beside that where it covers no line, no stop and no other name.
  function placeNames(ctx, to, lines, marks, field, reserved) {
    let places = {}, ids = { names: {}, places: {} };
    try { places = GRAPH.places || {}; ids = compactDisplayIds(); } catch (_) { return []; }
    const wanted = [];
    Object.keys(places).forEach(function(place) {
      const rects = (places[place] || []).map(function(stop) { try { return stopFootprintRect(stop); } catch (_) { return null; } }).filter(Boolean);
      const text = String(ids.names[place] || ids.places[place] || place).toUpperCase();
      if (!rects.length || !text) return;
      const c = to(rects.reduce(function(s, r) { return s + r.cx; }, 0) / rects.length, rects.reduce(function(s, r) { return s + r.cy; }, 0) / rects.length);
      wanted.push({ text: text, x: c[0], y: c[1], w: ctx.measureText(text).width, h: NAME });
    });
    wanted.sort(function(a, b) { return a.y - b.y || a.x - b.x; });
    const dots = samples(lines), keep = LINE / 2 + CASING + 5, placed = (reserved || []).slice();
    marks.forEach(function(m) { m.forEach(function(q) { dots.push([q.x, q.y]); }); });
    const free = function(x, y, w, h) {
      if (x < field.x - MARGIN * 0.45 || x + w > field.x + field.w + MARGIN * 0.45 || y < field.y - MARGIN * 0.5 || y + h > field.y + field.h + 24) return false;
      for (const p of placed) if (x < p.x + p.w + 10 && p.x < x + w + 10 && y < p.y + p.h + 5 && p.y < y + h + 5) return false;
      for (const q of dots) if (q[0] > x - keep && q[0] < x + w + keep && q[1] > y - keep && q[1] < y + h + keep) return false;
      return true;
    };
    // Below, above, right, left, then the corners, each a little further out.
    const sides = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    wanted.forEach(function(n) {
      let at = null;
      for (let d = 0; d <= 130 && !at; d += 13) {
        for (const s of sides) {
          const cx = n.x + s[0] * (d + (s[0] ? n.w / 2 : 0)), cy = n.y + s[1] * (d + (s[1] ? n.h / 2 : 0));
          if (free(cx - n.w / 2, cy - n.h / 2, n.w, n.h)) { at = [cx, cy]; break; }
          if (d === 0) break;
        }
      }
      if (!at) return;                       // no room near its place: a name on a line is worse than none
      n.x = at[0]; n.y = at[1]; n.placed = true;
      placed.push({ x: n.x - n.w / 2, y: n.y - n.h / 2, w: n.w, h: n.h });
    });
    return wanted.filter(function(n) { return n.placed; });
  }

  const spaced = function(ctx, px) { try { ctx.letterSpacing = px + "px"; } catch (_) {} };
  const count = function(n, one) { return n + " " + one + (n === 1 ? "" : one === "bus" ? "es" : "s"); };

  // The overview is 14 px to a tile and the sheet shows a tile at 19 to 43:
  // the bake's detail pictures (56 px to a tile, the ones the game shows
  // zoomed in; maps/map-bake.js) are drawn over it, four at a time, each
  // dropped once drawn. One that does not come leaves the overview there.
  function sharpened(ctx, to, live) {
    const chunks = Array.from(document.querySelectorAll(".city-baked-scenery [data-city-baked-detail] image")).filter(function(c) { return c.__bakeSrc && c.__bakeBox; });
    let next = 0, over = false;         // over: the wait has ended, and nothing more is drawn under the lines
    const one = function() {
      if (over || next >= chunks.length || !live()) return Promise.resolve();
      const c = chunks[next++], b = c.__bakeBox;
      return new Promise(function(done) {
        const img = new Image();
        img.onload = function() {
          const a = to(b.x, b.y).map(Math.round), z = to(b.x + b.w, b.y + b.h).map(Math.round);
          if (!over && live()) ctx.drawImage(img, a[0], a[1], z[0] - a[0], z[1] - a[1]);
          done();
        };
        img.onerror = done;
        img.src = c.__bakeSrc;
      }).then(one);
    };
    const all = Promise.all([one(), one(), one(), one()]);
    return Promise.race([all, new Promise(function(done) { setTimeout(done, 12000); })]).then(function() { over = true; });
  }

  // The map's place in the course ("06 / 19") and its level's name; none
  // outside the course (free play, a bus tier).
  function courseNumber() {
    try {
      const e = COURSE_ENTRIES[currentLevelIndex];
      if (!e || e.mapId !== String(sessionLevelPicks[currentLevelIndex].mapId)) return null;
      return { text: String(currentLevelIndex + 1).padStart(2, "0") + " / " + COURSE_ENTRIES.length, name: String(e.name || "").toUpperCase() };
    } catch (_) { return null; }
  }
  // The building the card shows: of those with a portrait (PORTRAITS), the
  // rarest within NEAR tiles of a stop the network serves, then the nearest;
  // with none so near, the nearest of them. Ties go to the plot's place, so
  // the same network on the same map always shows the same building.
  function cardSubject() {
    try {
      const fronts = window.cityBuildingAccessPlan().fronts, served = [];
      runningRoutes().forEach(function(r) {
        stopsOn(r.route).forEach(function(id) { const q = stopFootprintRect(id); if (q) served.push([q.cx / TILE, q.cy / TILE]); });
      });
      if (!served.length) return null;
      let best = null;
      BUILDINGS.forEach(function(b) {
        const w = b.w || 1, h = b.h || 1, id = window.cityBuildingTextureChoice(b, fronts[[b.col, b.row, w, h].join(",")]).id;
        const rank = PORTRAITS.indexOf(id);
        if (rank < 0) return;
        let d = Infinity;
        served.forEach(function(p) { d = Math.min(d, Math.max(0, b.col - p[0], p[0] - (b.col + w)) + Math.max(0, b.row - p[1], p[1] - (b.row + h))); });
        const key = d <= NEAR ? [0, rank, d, b.col, b.row] : [1, d, rank, b.col, b.row];
        const before = best && key.findIndex(function(v, i) { return v !== best.key[i]; });
        if (!best || (before >= 0 && key[before] < best.key[before])) best = { key: key, id: id, b: b, d: d };
      });
      if (!best) return null;
      let place = "";
      try { const ids = compactDisplayIds(), pl = window.cityPlotPlace(best.b); place = String(ids.names[pl] || ids.places[pl] || pl || ""); } catch (_) {}
      return { id: best.id, col: best.b.col, row: best.b.row, d: best.d, place: place, file: PORTRAIT_FILES[best.id] || null };
    } catch (_) { return null; }
  }
  function portraitImage(file, live) {
    if (!file) return Promise.resolve(null);
    return Promise.race([new Promise(function(done) {
      const img = new Image();
      img.onload = function() { done(live() ? img : null); };
      img.onerror = function() { done(null); };
      img.src = file;
    }), new Promise(function(done) { setTimeout(function() { done(null); }, 5000); })]);
  }
  function tierColour(tier) {
    let silver = "";
    try { silver = getComputedStyle(document.documentElement).getPropertyValue("--silver").trim(); } catch (_) {}
    return tier === "gold" ? GOLD : tier === "silver" ? (silver || "#c8cdd0") : "#6f766a";
  }

  async function compose(live) {
    const box = mapBox();
    if (!(box.w > 0 && box.h > 0)) return null;
    const k = Math.min(FIELD / box.w, FIELD_MAX_H / box.h);
    const mw = Math.round(box.w * k), mh = Math.round(box.h * k);
    const field = { x: Math.round((SHEET_W - mw) / 2), y: MARGIN, w: mw, h: mh };
    const to = function(x, y) { return [field.x + (x - box.x) * k, field.y + (y - box.y) * k]; };
    const family = (getComputedStyle(document.body).getPropertyValue("--display") || "").trim() || "sans-serif";
    // The sheet's letters are the game's own; they are in use on the page, and asked for all the same.
    try { await Promise.race([Promise.all(["500 21px ", "620 40px ", "700 92px "].map(function(f) { return document.fonts.load(f + family); })), new Promise(function(done) { setTimeout(done, 1500); })]); } catch (_) {}
    const canvas = document.createElement("canvas");
    canvas.width = SHEET_W; canvas.height = MARGIN + mh + TITLE_GAP + TITLE_H + FOOT;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = BG; ctx.fillRect(0, 0, canvas.width, canvas.height);
    // The city without its colour, darkened: by blending, which every
    // browser's canvas does (a canvas filter is not everywhere).
    if (box.under && box.under.complete && box.under.naturalWidth) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(box.under, field.x, field.y, mw, mh);
      await sharpened(ctx, to, live);
      if (!live()) return null;
      ctx.globalCompositeOperation = "saturation"; ctx.fillStyle = "#808080"; ctx.fillRect(field.x, field.y, mw, mh);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = CITY_DIM; ctx.fillStyle = BG; ctx.fillRect(field.x, field.y, mw, mh); ctx.globalAlpha = 1;
    }
    // The lines, each over a dark edge so that neighbours and crossings read.
    const lines = routeLines(k, to), marks = stopMarks(lines, to, k);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    const trace = function(line) {
      ctx.beginPath();
      line.pts.forEach(function(p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
      if (line.closed) ctx.closePath();
    };
    lines.forEach(function(line) {
      trace(line); ctx.strokeStyle = BG; ctx.lineWidth = LINE + 2 * CASING; ctx.stroke();
      trace(line); ctx.strokeStyle = line.colour; ctx.lineWidth = LINE; ctx.stroke();
    });
    marks.forEach(function(m) {
      if (m.length === 1) { ctx.beginPath(); ctx.arc(m[0].x, m[0].y, DOT, 0, 2 * Math.PI); ctx.fillStyle = INK; ctx.fill(); return; }
      // The two points furthest apart: the bar runs across every line between them.
      let a = m[0], b = m[1], far = -1;
      m.forEach(function(p) { m.forEach(function(q) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d > far) { far = d; a = p; b = q; } }); });
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = BG; ctx.lineWidth = 2 * DOT + 7; ctx.stroke();
      ctx.strokeStyle = INK; ctx.lineWidth = 2 * DOT + 2; ctx.stroke();
    });
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "500 " + NAME + "px " + family; spaced(ctx, 1.5);
    const parts = captionParts(), number = courseNumber(), subject = cardSubject();
    const reserved = number ? [{ x: MARGIN - 10, y: 58, w: FIELD + 20, h: 40 }] : [];
    const names = placeNames(ctx, to, lines, marks, field, reserved);
    const portrait = subject ? await portraitImage(subject.file, live) : null;
    if (!live()) return null;
    // What was laid where, for tools/check-network-picture.cjs.
    laid = { sheet: [canvas.width, canvas.height], field: field, line: LINE, names: names, marks: marks,
             lines: lines.map(function(l) { return { colour: l.colour, closed: l.closed, pts: l.pts }; }) };
    names.forEach(function(n) {
      ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(17,19,16,.9)"; ctx.lineWidth = 5; ctx.strokeText(n.text, n.x, n.y);
      ctx.fillStyle = "#d6d9d0"; ctx.fillText(n.text, n.x, n.y);
    });
    // The title block: the level and three plain facts left, the result right.
    const top = MARGIN + mh + TITLE_GAP, left = MARGIN, edge = SHEET_W - MARGIN;
    const win = portrait ? { x: edge - PORTRAIT_W, y: top + 24, w: PORTRAIT_W, h: PORTRAIT_H } : null;
    const right = win ? win.x - 40 : edge;
    ctx.fillStyle = RULE; ctx.fillRect(left, top, FIELD, 2);
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; spaced(ctx, 0);
    ctx.fillStyle = INK; ctx.font = "700 92px " + family; ctx.fillText(parts.level || "Good Service", left - 4, top + 118);
    if (lines.length) {
      const buses = lines.reduce(function(s, l) { return s + (Number(l.route.buses) || 0); }, 0), stops = marks.length;
      ctx.font = "500 27px " + family; ctx.fillStyle = MUTED; spaced(ctx, 0.5);
      ctx.fillText([count(lines.length, "route"), count(buses, "bus"), count(stops, "stop")].join("  \u00b7  "), left, top + 170);
      lines.forEach(function(l, i) { ctx.fillStyle = l.colour; ctx.fillRect(left + i * 94, top + 204, 84, 14); });
    }
    ctx.textAlign = "right";
    const colour = tierColour(parts.tier);
    if (parts.tier) {
      ctx.fillStyle = parts.tier === "pass" ? INK : colour;
      ctx.font = "700 40px " + family; spaced(ctx, 4);
      ctx.fillText(parts.tier === "pass" ? "PASSED" : parts.tier.toUpperCase(), right, top + 84);
    }
    spaced(ctx, 0);
    if (parts.score) { ctx.fillStyle = INK; ctx.font = "620 40px " + family; ctx.fillText(parts.score, right, top + (parts.tier ? 134 : 84)); }
    if (parts.level) { ctx.fillStyle = MUTED; ctx.font = "620 25px " + family; spaced(ctx, 0.5); ctx.fillText("Good Service", right, top + 218); }
    spaced(ctx, 0);
    // The portrait, framed in the tier's colour, with its place on a tag.
    if (win) {
      ctx.imageSmoothingQuality = "high";
      const ratio = Math.max(win.w / portrait.naturalWidth, win.h / portrait.naturalHeight), sw = win.w / ratio, sh = win.h / ratio;
      ctx.drawImage(portrait, (portrait.naturalWidth - sw) / 2, (portrait.naturalHeight - sh) / 2, sw, sh, win.x, win.y, win.w, win.h);
      if (subject.place) {
        const tag = subject.place.toUpperCase();
        ctx.font = "500 16px " + family; spaced(ctx, 1.5); ctx.textAlign = "left"; ctx.textBaseline = "middle";
        ctx.fillStyle = BG; ctx.fillRect(win.x, win.y + win.h - 28, ctx.measureText(tag).width + 20, 28);
        ctx.fillStyle = INK; ctx.fillText(tag, win.x + 10, win.y + win.h - 13);
        spaced(ctx, 0); ctx.textBaseline = "alphabetic";
      }
      ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.strokeRect(win.x - 1, win.y - 1, win.w + 2, win.h + 2);
    }
    // The frame: double and gold at gold, single at silver, a quiet line at a
    // pass, with a square at each corner; then the number in the top margin.
    const W = canvas.width, H = canvas.height, mark = parts.tier === "gold" ? 22 : 16;
    ctx.strokeStyle = colour; ctx.lineWidth = parts.tier === "gold" || parts.tier === "silver" ? 3 : 2;
    ctx.strokeRect(FRAME, FRAME, W - 2 * FRAME, H - 2 * FRAME);
    if (parts.tier === "gold") { ctx.lineWidth = 1; ctx.strokeRect(FRAME + 9, FRAME + 9, W - 2 * FRAME - 18, H - 2 * FRAME - 18); }
    ctx.fillStyle = colour;
    [[FRAME, FRAME], [W - FRAME, FRAME], [FRAME, H - FRAME], [W - FRAME, H - FRAME]].forEach(function(p) { ctx.fillRect(p[0] - mark / 2, p[1] - mark / 2, mark, mark); });
    if (number) {
      ctx.textBaseline = "alphabetic"; ctx.font = "620 24px " + family; spaced(ctx, 3);
      ctx.textAlign = "left"; ctx.fillStyle = parts.tier === "gold" || parts.tier === "silver" ? colour : MUTED; ctx.fillText(number.text, MARGIN, 88);
      ctx.textAlign = "right"; ctx.fillStyle = MUTED; ctx.fillText(number.name, SHEET_W - MARGIN, 88);
      spaced(ctx, 0);
    }
    laid.card = { frame: FRAME, colour: colour, tier: parts.tier, number: number, subject: subject, portrait: win, reserved: reserved };
    return canvas;
  }

  async function open() {
    const d = ensure();
    release();
    d.querySelector("#networkPictureSave").disabled = true;
    d.querySelector(".np-why").textContent = "";
    note("Drawing the picture\u2026");
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
    const mine = showing, live = function() { return mine === showing; };
    taking++;
    try {
      await frames(1);                       // the dialog is on screen before the drawing starts
      const canvas = live() ? await compose(live) : null;
      if (!live()) return;
      // A canvas that holds a picture read from disk may be shown, not exported.
      let made = null, shownOnly = false;
      if (canvas) try { made = await new Promise(function(done) { canvas.toBlob(done, "image/png"); }); }
      catch (err) { if (err && err.name === "SecurityError") shownOnly = true; else throw err; }
      if (!live()) return;                   // closed meanwhile: nothing is kept, nothing shown
      if (shownOnly) {
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", says());
        const body = d.querySelector(".np-body");
        body.innerHTML = ""; body.appendChild(canvas);
        d.querySelector(".np-why").textContent = "The game is open from a file, so the picture cannot be saved here.";
        return;
      }
      if (!made) { note("The picture could not be drawn."); return; }
      blob = made;
      blobUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.alt = says();
      img.src = blobUrl;
      const body = d.querySelector(".np-body");
      body.innerHTML = ""; body.appendChild(img);
      d.querySelector("#networkPictureSave").disabled = false;
    } catch (err) {
      console.error("network picture", err);
      if (live()) note("The picture could not be drawn.");
    } finally {
      taking--;
    }
  }

  function save() {
    if (!blobUrl) return;
    const a = document.createElement("a");
    a.href = blobUrl; a.download = fileName();
    document.body.appendChild(a); a.click(); a.remove();
  }

  // A camera: the one symbol read as "a picture of this" without a word
  // beside it (owner, 2026-12-25). The words are the description on hover.
  const CAMERA = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="miter" aria-hidden="true"><path d="M1.5 4.5h3.2l1.2-2h4.2l1.2 2h3.2v9h-13z"/><circle cx="8" cy="8.8" r="2.7"/></svg>';
  const SAYS = "A picture of your network to save";

  // The way to the picture: a button that follows Next, there while Next is
  // (owner, 2026-12-24). Next is moved into the score panel on load
  // (maps/layout-shell.js) and others put their lines after it later
  // (maps/lesson-debrief.js), so the button is made when Next first shows
  // and keeps its place right after it.
  (function() {
    const next = document.getElementById("nextLevelBtn");
    if (!next || typeof MutationObserver === "undefined") return;
    let b = null;
    const place = function() {
      if (b && next.parentNode && next.nextElementSibling !== b) next.parentNode.insertBefore(b, next.nextSibling);
    };
    const sync = function() {
      const on = next.style.display !== "none";
      if (!b) {
        if (!on) return;
        css();
        b = document.createElement("button");
        b.type = "button"; b.id = "networkPicturePassBtn";
        b.setAttribute("aria-label", "Network picture"); b.title = SAYS;
        b.innerHTML = CAMERA;
        b.onclick = open;
        place();
        new MutationObserver(place).observe(next.parentNode, { childList: true });
      }
      b.hidden = !on;
      const hud = document.getElementById("layoutTopHud");
      if (hud) hud.classList.toggle("has-picture", on);
    };
    new MutationObserver(sync).observe(next, { attributes: true, attributeFilter: ["style"] });
    sync();
  })();

  window.GoodServiceNetworkPicture = { open: open, close: close, taking: function() { return taking > 0; }, blob: function() { return blob; }, laid: function() { return laid; },
    // For the checks: the card's building, and the portraits by building (a check may lend one).
    subject: cardSubject, portraits: PORTRAIT_FILES, portraitBuildings: PORTRAITS.slice() };
})();
