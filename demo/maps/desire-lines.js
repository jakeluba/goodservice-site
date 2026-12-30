// The desire-line map in the OD panel (owner, 2026-12-29; DECISIONS.md
// 2026-12-29, "The desire-line map"): who travels where, one strand per pair
// of places, as wide as its passengers an hour, on lines that run through a
// place only where the pair's quickest drive passes it. The drawing is the
// map's own, made by tools/desire-lines.cjs (maps/desire-lines-layout.js) and
// loaded when the panel first opens on the map; this only colours it, two
// ways:
//   places: each strand in a blend of its two places' colours, deepened so
//     neighbours stay apart;
//   happiness: each strand in the meter's colour for its pair's unhappy
//     share (maps/passenger-happiness.js pairShares, both directions),
//     green at none or the pass line's share, coral at all; grey where
//     nobody of the pair has been judged in the meter's window.
// The happiness colours follow the meter while the panel is open.
(function () {
  "use strict";
  const DATA = (window.GOOD_SERVICE_DESIRE_LINES = window.GOOD_SERVICE_DESIRE_LINES || {});
  const VERSION = "desire-20261230a";
  const CASE = "#111310", SAT = 1.4, DARK = 0.85, CASING = 2.4, FAINT = 0.25;
  let mode = "places", loading = {}, timer = null;

  function mapId() { try { return String(currentMapId()); } catch (_) { return null; } }
  function load(id) {
    if (DATA[id] || loading[id]) return;
    loading[id] = true;
    const s = document.createElement("script");
    s.src = "maps/desire-lines/map-" + id + ".js?v=" + VERSION;
    s.onload = function () { if (mapId() === id) draw(); };
    s.onerror = function () { loading[id] = "missing"; if (mapId() === id) draw(); };
    document.head.appendChild(s);
  }

  // ---- colours -------------------------------------------------------------
  function rgbOf(c) {
    c = String(c || "").trim();
    if (c[0] === "#" && c.length === 4) c = "#" + c.slice(1).split("").map(function (x) { return x + x; }).join("");
    if (c[0] !== "#" || c.length !== 7) return [200, 200, 200];
    return [1, 3, 5].map(function (i) { return parseInt(c.slice(i, i + 2), 16); });
  }
  function deepen(rgb) {
    const v = rgb.map(function (x) { return x / 255; }), r = v[0], g = v[1], b = v[2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0, l = (mx + mn) / 2, sa = 0;
    if (d > 0) {
      sa = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    sa = Math.min(1, sa * SAT); l *= DARK;
    const c = (1 - Math.abs(2 * l - 1)) * sa, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const p = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return p.map(function (q) { return Math.round((q + m) * 255); });
  }
  // a group's colour: its pairs' two places blended, each pair by its
  // passengers, then deepened
  function placeBlend(ks, dems) {
    const sum = [0, 0, 0];
    let all = 0;
    ks.forEach(function (k, n) {
      const ab = k.split("|"), x = rgbOf(PLACE_COLORS[ab[0]]), y = rgbOf(PLACE_COLORS[ab[1]]), w = dems[n] || 1;
      for (let i = 0; i < 3; i++) sum[i] += w * (x[i] * x[i] + y[i] * y[i]) / 2;
      all += w;
    });
    return "rgb(" + deepen(sum.map(function (v) { return Math.sqrt(v / all); })).join(",") + ")";
  }
  const H = function () { return window.GoodServiceHappiness; };
  // A pair keeps its last reading while nobody of it is in the meter's
  // window (few of a small pair are), and is grey only until it has one.
  let lastShare = {}, lastMap = null;
  function pairShare(shares, k) {
    const id = mapId();
    if (id !== lastMap) { lastMap = id; lastShare = {}; }
    if (!shares) return null;
    const ab = k.split("|"), f = shares[ab[0] + "|" + ab[1]], b = shares[ab[1] + "|" + ab[0]];
    const n = (f ? f.n : 0) + (b ? b.n : 0), late = (f ? f.late : 0) + (b ? b.late : 0);
    if (n > 0) lastShare[k] = 100 * late / n;
    return lastShare[k] === undefined ? null : lastShare[k];
  }
  // a group's colour and a line for its tooltip; in happiness colours its
  // judged pairs' unhappy shares, each by its passengers
  function colourOf(G, shares) {
    if (mode !== "happiness") return { c: placeBlend(G.ks, G.dems), t: "", o: 1, u: 0 };
    let sum = 0, all = 0;
    G.ks.forEach(function (k, n) { const v = pairShare(shares, k); if (v !== null) { sum += G.dems[n] * v; all += G.dems[n]; } });
    const share = all > 0 ? sum / all : null;
    if (share === null || !H() || typeof H().mix !== "function") return { c: "var(--muted)", t: "nobody judged yet", o: FAINT, u: 0 };
    // the pass line's share or better is faint, in the background; the more
    // unhappy, the stronger, and the redder, as on the meter
    const m = H().mix(share), u = 1 - m / 100;
    return { c: "color-mix(in oklab, var(--good) " + m + "%, var(--bad))", t: Math.round(share) + "% unhappy", o: FAINT + (1 - FAINT) * Math.sqrt(u), u: u };
  }

  // ---- drawing -------------------------------------------------------------
  // Few elements (owner, 2026-12-29: 16501 took 0.15 s to show on a slowed
  // phone, and again every 2 s in happiness colours): a strand's runs of one
  // width are one path, a strand passing a disc is drawn again over it only
  // in the stretches of its runs near that disc, and a strand's colour is on
  // its groups, so the happiness colours follow the meter by changing those,
  // and the order, in place.
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/'/g, "&#39;"); }
  // faint: the colour blended toward the background, solid, so strands over
  // one another (and redrawn over a disc) do not add up
  function paint(col, o) { return o < 1 ? "color-mix(in oklab, " + col + " " + Math.round(100 * o) + "%, var(--surface))" : col; }
  function colours(d) {
    const shares = mode === "happiness" && H() && H().pairShares ? H().pairShares() : null, col = {};
    groupsOf(d).forEach(function (G, g) { col[g] = colourOf(G, shares); });
    return col;
  }
  // Colour groups (owner, 2026-12-29): thin strands the layout put in one
  // group are drawn as one, in one colour for their whole lengths. A strand
  // of no group is a group of its own.
  const groupCache = new WeakMap();
  function groupsOf(d) {
    if (groupCache.has(d)) return groupCache.get(d);
    const by = {}, out = [];
    d.strands.forEach(function (st, i) {
      const g = st.g === undefined ? "s" + i : st.g;
      if (!(g in by)) { by[g] = out.length; out.push({ ix: [], ks: [], dems: [], dem: 0 }); }
      const G = out[by[g]];
      G.ix.push(i); G.ks.push(st.k); G.dems.push(st.dem); G.dem += st.dem;
    });
    groupCache.set(d, out);
    return out;
  }
  // the unhappiest on top, then the busiest
  function upOrder(d, col) {
    const gs = groupsOf(d);
    return gs.map(function (G, g) { return g; }).sort(function (a, b) {
      return (col[a].u - col[b].u) || (gs[a].dem - gs[b].dem);
    });
  }
  // The stretches of each strand's runs that come near each disc it passes:
  // only those can show inside it. A stretch ends at a point whose next
  // segment keeps clear of the disc's box (widened by the line's half width
  // and casing), so its round end is outside the box too: what shows in the
  // disc is drawn as before.
  const nearCache = new WeakMap();
  function nearRuns(d) {
    if (nearCache.has(d)) return nearCache.get(d);
    const pts = d.strands.map(function (st) {
      return st.runs.map(function (r) { return r[1].split(" ").map(function (q) { const c = q.split(","); return [+c[0], +c[1]]; }); });
    });
    const near = d.discs.map(function (D) {
      const reach = D.r + 3.5;
      return d.strands.map(function (st, i) {
        if (st.pass.indexOf(D.p) < 0) return [];
        const out = [];
        st.runs.forEach(function (r, j) {
          const P = pts[i][j], w = r[0] / 2 + CASING, x0 = D.x - reach - w, x1 = D.x + reach + w, y0 = D.y - reach - w, y1 = D.y + reach + w;
          const hit = function (a, b) {
            return Math.max(a[0], b[0]) >= x0 && Math.min(a[0], b[0]) <= x1 && Math.max(a[1], b[1]) >= y0 && Math.min(a[1], b[1]) <= y1;
          };
          let cur = null;
          if (P.length === 1) { if (hit(P[0], P[0])) out.push([r[0], r[1]]); return; }
          for (let k = 0; k + 1 < P.length; k++) {
            if (hit(P[k], P[k + 1])) { if (!cur) cur = [P[k]]; cur.push(P[k + 1]); }
            else if (cur) { out.push([r[0], cur.join(" ")]); cur = null; }
          }
          if (cur) out.push([r[0], cur.join(" ")]);
        });
        return out;
      });
    });
    nearCache.set(d, near);
    return near;
  }
  function name(p) {
    const ids = compactDisplayIds();
    return typeof placeLabel === "function" ? placeLabel(p) : (ids.places[p] || p);
  }
  // a group's pairs, the busiest first, three at most
  function tip(G, c) {
    const n = G.ks.map(function (k, i) { return i; }).sort(function (a, b) { return G.dems[b] - G.dems[a]; });
    const lines = n.slice(0, 3).map(function (i) {
      const ab = G.ks[i].split("|");
      return name(ab[0]) + " \u2194 " + name(ab[1]) + ": " + Math.round(G.dems[i]) + " an hour";
    });
    if (n.length > 3) lines.push((n.length - 3) + " more pairs");
    return lines.join("\n") + (c.t ? "\n" + c.t : "");
  }
  // a group's strands' runs, the strands side by side made to touch so that
  // no seam shows between them
  function groupRuns(G, runsOf) { const r = []; G.ix.forEach(function (i) { r.push.apply(r, runsOf(i)); }); return r; }
  function seam(G) { return G.ix.length > 1 ? 0.8 : 0; }
  // runs ([width, points]) as paths, one a width
  function paths(runs, extra, f) {
    const byW = {};
    runs.forEach(function (r) {
      const w = (r[0] * (1 + (f || 0)) + extra).toFixed(2);
      byW[w] = (byW[w] || "") + "M" + r[1].replace(" ", "L");
    });
    return Object.keys(byW).map(function (w) { return "<path d='" + byW[w] + "' stroke-width='" + w + "'/>"; }).join("");
  }
  // what a strand shows: colour, strength and its tooltip's line (two shares
  // under the pass line give one colour but two tooltips; review of #639)
  function signature(d, col) { return groupsOf(d).map(function (G, g) { const c = col[g]; return c.c + "/" + c.o + "/" + c.t; }).join(";"); }
  function svgHtml(d, widthPx) {
    const ids = compactDisplayIds(), col = colours(d), order = upOrder(d, col), near = nearRuns(d), gs = groupsOf(d);
    const own = function (i) { return d.strands[i].runs; };
    const group = function (i, layer, stroke, inner, clip) {
      return "<g data-s='" + i + "' data-l='" + layer + "' stroke='" + stroke + "'" + (clip ? " clip-path='url(#" + clip + ")'" : "") + ">" + inner + "</g>";
    };
    let s = "<svg class='desire-map' width='" + widthPx + "' height='" + Math.round(d.h * widthPx / d.w) + "' viewBox='0 0 " + d.w + " " + d.h +
      "' role='img' aria-label='Who travels where'><rect width='" + d.w + "' height='" + d.h + "' fill='#fff' fill-opacity='0.025'/>" +
      "<g fill='none' stroke-linejoin='round' stroke-linecap='round'><g>";
    gs.forEach(function (G, g) { s += group(g, "c", paint(CASE, col[g].o), paths(groupRuns(G, own), CASING)); });
    s += "</g><g class='desire-sort'>";
    order.forEach(function (g) {
      const G = gs[g], c = col[g];
      s += "<g data-s='" + g + "' data-l='s' stroke='" + paint(c.c, c.o) + "'><title>" + esc(tip(G, c)) + "</title>" + paths(groupRuns(G, own), 0, seam(G)) + "</g>";
    });
    s += "</g>";
    // each place: a disc in the background's colour that takes in the strands
    // ending there; strands passing it are drawn over it, its letter on top
    let letters = "";
    d.discs.forEach(function (D, n) {
      const id = "desireDisc" + n, x = D.x.toFixed(1), y = D.y.toFixed(1), runsOf = near[n];
      s += "<clipPath id='" + id + "w'><circle cx='" + x + "' cy='" + y + "' r='" + (D.r + 3.5).toFixed(1) + "'/></clipPath>" +
        "<clipPath id='" + id + "'><circle cx='" + x + "' cy='" + y + "' r='" + (D.r + 1.2).toFixed(1) + "'/></clipPath>" +
        "<circle cx='" + x + "' cy='" + y + "' r='" + D.r.toFixed(1) + "' fill='var(--surface)' stroke='var(--surface)' stroke-width='2'/>";
      const at = function (i) { return runsOf[i]; };
      gs.forEach(function (G, g) {
        const r = groupRuns(G, at);
        if (r.length) s += group(g, "c", paint(CASE, col[g].o), paths(r, CASING), id);
      });
      s += "<g class='desire-sort'>";
      order.forEach(function (g) {
        const G = gs[g], c = col[g], r = groupRuns(G, at);
        if (r.length) s += group(g, "s", paint(c.c, c.o), paths(r, 0, seam(G)), id + "w");
      });
      s += "</g>";
      const fs = Math.max(10, Math.min(15, D.r * 0.95));
      letters += "<text x='" + x + "' y='" + (D.y + fs * 0.36).toFixed(1) + "' text-anchor='middle' font-size='" + fs.toFixed(1) +
        "' font-weight='700' fill='" + (PLACE_COLORS[D.p] || "var(--text)") + "' stroke='var(--surface)' stroke-width='3.2' stroke-linejoin='round' paint-order='stroke'><title>" +
        esc(name(D.p)) + "</title>" + esc(ids.places[D.p] || D.p) + "</text>";
    });
    return s + "</g>" + letters + "</svg>";
  }
  // The picture on screen given new colours: each strand's groups get their
  // stroke, the strands' tooltips their line, and the sorted layers their
  // order, where any of it changed.
  function recolourSvg(svg, d) {
    const col = colours(d), sig = signature(d, col);
    if (svg.__desireSig === sig) return;
    const was = svg.__desireCol || {};
    svg.__desireSig = sig; svg.__desireCol = col;
    svg.querySelectorAll("g[data-s]").forEach(function (g) {
      const n = +g.getAttribute("data-s"), G = groupsOf(d)[n], c = col[n], w = was[n];
      if (w && w.c === c.c && w.o === c.o && w.t === c.t) return;
      g.setAttribute("stroke", g.getAttribute("data-l") === "c" ? paint(CASE, c.o) : paint(c.c, c.o));
      const t = g.firstChild && g.firstChild.tagName === "title" ? g.firstChild : null;
      if (t) t.textContent = tip(G, c);
    });
    const rank = {};
    upOrder(d, col).forEach(function (i, n) { rank[i] = n; });
    svg.querySelectorAll("g.desire-sort").forEach(function (layer) {
      const kids = Array.prototype.slice.call(layer.children);
      const sorted = kids.slice().sort(function (a, b) { return rank[a.getAttribute("data-s")] - rank[b.getAttribute("data-s")]; });
      if (sorted.some(function (g, n) { return g !== kids[n]; })) sorted.forEach(function (g) { layer.appendChild(g); });
    });
  }
  function keyHtml() {
    if (mode !== "happiness") return "Colour: the pair's two places. Width: passengers an hour.";
    const h = H();
    if (!h || !h.available()) return "This map has no happiness yardsticks: its pass is its score line.";
    if (!h.pairShares()) return "Nobody is judged until buses are out. Width: passengers an hour.";
    return "Pairs with unhappy passengers stand out, redder the more are unhappy; pairs at " + h.LINE + "% or fewer, or nobody judged yet, are faint. Width: passengers an hour.";
  }
  function switchHtml() {
    const b = function (m, label) {
      return "<button type='button' class='action-btn desire-mode" + (mode === m ? " active" : "") + "' data-mode='" + m + "' aria-pressed='" + (mode === m) + "'>" + label + "</button>";
    };
    return "<div class='desire-modes' role='group' aria-label='Colour the strands by'>" + b("places", "Places") + b("happiness", "Happiness") + "</div>";
  }
  function draw() {
    const host = document.getElementById("odDesireMap");
    if (!host) return;
    const id = mapId(), d = id && DATA[id];
    if (!d) {
      if (id && loading[id] !== "missing") { host.innerHTML = "<p class='od-note'>Drawing\u2026</p>"; load(id); }
      else host.innerHTML = "";
      return;
    }
    const content = document.getElementById("odContent");
    const width = Math.max(160, Math.min((content && content.clientWidth) || 320, 420));
    host.innerHTML = switchHtml() + svgHtml(d, width) + "<p class='od-load-key'>" + keyHtml() + "</p>";
    const svg = host.querySelector(".desire-map");
    svg.__desireCol = colours(d); svg.__desireSig = signature(d, svg.__desireCol);
    host.querySelectorAll(".desire-mode").forEach(function (btn) {
      btn.onclick = function (e) { e.stopPropagation(); mode = btn.getAttribute("data-mode"); draw(); follow(); };
    });
  }
  // While the panel is open in happiness colours, the strands follow the
  // meter: their colours and order change in place (the unhappiest on top).
  function recolour() {
    const host = document.getElementById("odDesireMap"), panel = document.getElementById("odPanel");
    if (!host || !panel || panel.classList.contains("hidden") || mode !== "happiness") { stop(); return; }
    const svg = host.querySelector(".desire-map"), d = DATA[mapId()];
    if (!svg || !d) return;
    recolourSvg(svg, d);
    const key = host.querySelector(".od-load-key");
    if (key) key.textContent = keyHtml();
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  function follow() { stop(); if (mode === "happiness") timer = setInterval(recolour, 2000); }

  if (typeof renderODPanel === "function") {
    const before = renderODPanel;
    renderODPanel = function () {
      before.apply(this, arguments);
      const content = document.getElementById("odContent");
      if (!content) return;
      // after the matrix, before the load map
      const host = document.createElement("div");
      host.id = "odDesireMap"; host.className = "od-load-map";
      const head = document.createElement("p");
      head.className = "settings-head"; head.textContent = "Who travels where";
      const table = content.querySelector(".od-matrix-scroll");
      const at = table ? table.nextSibling : null;
      content.insertBefore(head, at); content.insertBefore(host, at);
      draw(); follow();
    };
  }
  window.GoodServiceDesireLines = { draw: draw, mode: function (m) { if (m) { mode = m; draw(); follow(); } return mode; } };
})();
