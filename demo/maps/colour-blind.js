/* Colour-blind mode (RELEASE_PLAN M1 "Colour-blind check"; owner,
   2026-11-24: switchable, off by default). Display only: nothing here is
   read by scoring, passengers' plans or the map bake.

   - Place colours. The maps' own colours are pastels of one lightness, so
     under deuteranopia yellow and lime match (dE2000 2.6, from map 1005)
     and under protanopia blue and violet do (0.7). With the mode on, each
     place takes PALETTE[i] instead: picked greedily from an sRGB grid so the
     smallest dE2000 between any two stays as large as possible in normal
     vision and under the Machado et al. (2009) protanopia, deuteranopia and
     tritanopia simulations, with L* 55-92 (place names are drawn in their
     colour on the dark map). Smallest pair: 12.2 up to 8 places, 7.6 at 17
     (`regression_colour_blind.js`).
   - Destination letters. A waiting passenger's destination is otherwise
     its dot's colour alone. With the mode on, each stop with waiting
     passengers shows them by destination place letter beside its dots,
     most first, a count before its letter when more than one ("4×G M"):
     a bare "G4" read as a stop code (owner, 2026-11-29). The count is of the dots drawn there (each dot
     carries its destination), not of WAITING_TRAVELERS: a transfer whose
     dot is still walking in is not drawn yet, and a walker whose dot has not
     set off is still drawn in its old queue (review of #369). */
(function() {
  "use strict";
  const PALETTE = ["#FFCC77", "#0088EE", "#00FFFF", "#CC6677", "#999900", "#99CCAA", "#BB88AA", "#BBAAFF", "#EE9977",
    "#DDEEBB", "#BBBB00", "#EEEE00", "#66CCCC", "#119988", "#EE22DD", "#998844", "#BB66AA"];
  const SETTING = "colourBlind", MAX_ENTRIES = 4, REFRESH_MS = 400;

  function enabled() {
    try { return !!(window.GoodServiceProgress && window.GoodServiceProgress.setting(SETTING)); } catch (e) { return false; }
  }
  // The colours a map's places are drawn in (loadLevel): the map's own, or
  // the palette in order of the map's places.
  function placeColors(original) {
    if (!original || !enabled()) return original;
    const out = {};
    Object.keys(original).forEach(function(place, i) { out[place] = PALETTE[i % PALETTE.length]; });
    return out;
  }

  let layer = null, labels = new Map(), timer = null;
  function ensureLayer() {
    const dyn = document.getElementById("mapDynamic");
    if (!dyn) return null;
    if (!layer || layer.parentNode !== dyn) {
      layer = document.createElementNS("http://www.w3.org/2000/svg", "g");
      layer.id = "colourBlindDestinations";
      layer.setAttribute("pointer-events", "none");
      labels = new Map();
    }
    if (dyn.lastChild !== layer) dyn.appendChild(layer);  // above the passenger dots
    return layer;
  }
  function letter(place) {
    try { return typeof compactPlaceId === "function" ? compactPlaceId(place) : place; } catch (e) { return place; }
  }
  // One text per stop with waiting passengers, right of its drawn dots.
  // The setting is shared storage: another tab may switch it. A change seen
  // here gets the whole switch (colours, button), not the letters alone
  // (review of #369).
  let lastOn = null;
  function refresh() {
    const on = enabled();
    if (lastOn !== null && on !== lastOn) { apply(true); return; }
    lastOn = on;
    if (!on) { clear(); return; }
    const g = ensureLayer();
    if (!g) return;
    const seen = new Set();
    const dots = document.querySelectorAll("#mapDynamic circle.waiting-passenger-dot");
    const byStop = {};
    dots.forEach(function(d) {
      if (d.getAttribute("display") === "none") return;
      const s = d.dataset.stopId, x = Number(d.getAttribute("cx")), y = Number(d.getAttribute("cy")), r = Number(d.getAttribute("r")) || 0;
      if (!s || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const b = byStop[s] || (byStop[s] = { x1: -Infinity, y0: Infinity, y1: -Infinity, r: 0, counts: {} });
      if (d.dataset.destPlace) { const k = letter(d.dataset.destPlace); b.counts[k] = (b.counts[k] || 0) + 1; }
      b.x1 = Math.max(b.x1, x + r); b.y0 = Math.min(b.y0, y - r); b.y1 = Math.max(b.y1, y + r); b.r = Math.max(b.r, r);
    });
    Object.keys(byStop).forEach(function(stop) {
      const counts = byStop[stop].counts;
      const keys = Object.keys(counts).sort(function(a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); });
      if (!keys.length) return;
      let text = keys.slice(0, MAX_ENTRIES).map(function(k) { return counts[k] > 1 ? counts[k] + "\u00d7" + k : k; }).join(" ");
      if (keys.length > MAX_ENTRIES) text += " +";
      let el = labels.get(stop);
      if (!el) {
        el = document.createElementNS("http://www.w3.org/2000/svg", "text");
        el.setAttribute("class", "colour-blind-destinations");
        el.setAttribute("dominant-baseline", "middle");
        g.appendChild(el);
        labels.set(stop, el);
      }
      const b = byStop[stop];
      el.setAttribute("x", (b.x1 + Math.max(1.5, b.r)).toFixed(1));
      el.setAttribute("y", ((b.y0 + b.y1) / 2).toFixed(1));
      if (el.textContent !== text) el.textContent = text;
      seen.add(stop);
    });
    labels.forEach(function(el, stop) { if (!seen.has(stop)) { el.remove(); labels.delete(stop); } });
  }
  function clear() {
    labels.forEach(function(el) { el.remove(); });
    labels.clear();
  }

  // A switch mid-level redraws the map's place marks in the new colours (a
  // level load takes them from placeColors through loadLevel).
  function apply(redraw) {
    const btn = document.getElementById("colourBlindBtn");
    const on = enabled();
    lastOn = on;
    if (btn) { btn.classList.toggle("active", on); btn.setAttribute("aria-pressed", on ? "true" : "false"); }
    try {
      const lv = typeof sessionLevelPicks !== "undefined" && sessionLevelPicks[currentLevelIndex];
      if (redraw && lv && lv.placeColors) {
        PLACE_COLORS = placeColors(lv.placeColors);
        if (typeof renderMap === "function") renderMap();
      }
    } catch (e) {}
    // The letters follow the setting on each refresh, however it was set.
    if (!timer) timer = setInterval(refresh, REFRESH_MS);
    refresh();
  }

  function addSwitch() {
    const display = document.getElementById("settingsDisplay");
    if (!display || document.getElementById("colourBlindBtn")) return;
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.style.marginBottom = "6px";
    hint.textContent = "Colour-blind mode — place colours that stay apart in every kind of colour blindness, and each stop lists where its passengers are going.";
    const row = document.createElement("div");
    row.className = "row";
    row.style.gap = "8px";
    row.style.marginBottom = "10px";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "colourBlindBtn";
    btn.className = "action-btn visibility-btn";
    btn.textContent = "Colour-blind mode";
    btn.onclick = function() {
      if (window.GoodServiceProgress) window.GoodServiceProgress.saveSetting(SETTING, !enabled());
      apply(true);
    };
    row.appendChild(btn);
    if (typeof window.settingsSwitchRow === "function") {
      display.appendChild(window.settingsSwitchRow(btn, "Colour-blind mode",
        "Place colours that stay apart in every kind of colour blindness. Each stop lists where its passengers are going."));
    } else {
      display.appendChild(hint);
      display.appendChild(row);
    }
  }

  function addStyle() {
    if (document.getElementById("colourBlindStyle")) return;
    const st = document.createElement("style");
    st.id = "colourBlindStyle";
    st.textContent = "#mapDynamic text.colour-blind-destinations{fill:#f2efe7;font-family:var(--sans);font-weight:600;" +
      "stroke:#111310;stroke-width:.3em;stroke-linejoin:round;paint-order:stroke}";
    document.head.appendChild(st);
  }

  window.colourBlindPlaceColors = placeColors;
  window.GoodServiceColourBlind = { enabled: enabled, apply: apply, PALETTE: PALETTE, refresh: refresh };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() { addStyle(); addSwitch(); apply(false); });
})();
