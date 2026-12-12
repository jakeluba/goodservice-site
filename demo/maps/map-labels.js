/* Map text layer. Visual-only: no gameplay, scoring or simulation state.

   Every <text> drawn on the static map (#map) is lifted into its own SVG
   layer (#mapLabels) stacked above the routes, the buses (#mapDynamic) and
   the schematic overlay, so labels are never hidden under a bus. The layer
   shares the map's viewBox, and each label keeps its on-map position by
   carrying its ancestors' transforms. Labels are moved (not cloned), so code
   that updates a label by id keeps updating the visible one. A Settings
   button shows or hides the whole layer. */
(function() {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const STORAGE_KEY = "lineDispatchMapLabels";

  function storedVisible() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) !== "off";
    } catch (_) {
      return true;
    }
  }

  function saveVisible(visible) {
    try {
      window.localStorage.setItem(STORAGE_KEY, visible ? "on" : "off");
    } catch (_) {}
  }

  window.addEventListener("load", function() {
    // After maps/index.js and the other visual extensions have installed
    // their renderMap wrappers and drawn the first map.
    setTimeout(initMapLabels, 0);
  });

  function initMapLabels() {
    const wrap = document.getElementById("mapWrap");
    const map = document.getElementById("map");
    if (!wrap || !map || document.getElementById("mapLabels")) return;

    const style = document.createElement("style");
    style.textContent = `
      svg#mapLabels { position:absolute; top:0; left:0; width:100%; height:100%; pointer-events:none; z-index:3; }
      #mapWrap.map-labels-off svg#mapLabels { display:none; }
      #mapWrap.schematic-mode svg#mapLabels :is(.node-label,.node-sublabel) { font-family:var(--sans)!important; paint-order:stroke; stroke:var(--bg,#111310)!important; stroke-width:2.2px!important; stroke-linejoin:miter; opacity:1!important; }
      #mapWrap.schematic-mode svg#mapLabels .node-label { fill:var(--text,#f2efe7)!important; font-weight:600!important; }
      #mapWrap.schematic-mode svg#mapLabels .node-sublabel { font-weight:520!important; }
      /* A place's name keeps the colour of its stops in both views. */
      #mapWrap.schematic-mode svg#mapLabels .node-sublabel:not(.place-centre-label) { fill:var(--muted,#a1a69c)!important; }
    `;
    document.head.appendChild(style);

    const layer = document.createElementNS(SVG_NS, "svg");
    layer.setAttribute("id", "mapLabels");
    layer.setAttribute("aria-hidden", "true");
    wrap.appendChild(layer);

    function syncViewBox() {
      ["viewBox", "preserveAspectRatio"].forEach(function(name) {
        const value = map.getAttribute(name);
        if (value) layer.setAttribute(name, value);
        else layer.removeAttribute(name);
      });
    }

    // Composed transform of every ancestor between #map and the label, so the
    // lifted label lands exactly where it was drawn.
    function ancestorTransform(node) {
      const parts = [];
      for (let el = node.parentNode; el && el !== map; el = el.parentNode) {
        const t = el.getAttribute && el.getAttribute("transform");
        if (t) parts.unshift(t);
      }
      return parts.join(" ");
    }

    // renderMap() rebuilds #map from scratch (innerHTML = ""); a missing
    // sentinel means every lifted label is stale.
    let sentinel = null;
    function lift() {
      syncViewBox();
      if (!sentinel || sentinel.parentNode !== map) {
        layer.innerHTML = "";
        sentinel = document.createElementNS(SVG_NS, "g");
        sentinel.setAttribute("data-map-labels-sentinel", "");
        map.appendChild(sentinel);
      } else {
        // Partial edit: drop labels whose own group left the map.
        Array.from(layer.children).forEach(function(holder) {
          const origin = holder.__labelOrigin;
          if (origin && origin !== map && !map.contains(origin)) holder.remove();
        });
      }
      map.querySelectorAll("text").forEach(function(text) {
        const holder = document.createElementNS(SVG_NS, "g");
        const transform = ancestorTransform(text);
        if (transform) holder.setAttribute("transform", transform);
        holder.__labelOrigin = text.parentNode;
        holder.appendChild(text);
        layer.appendChild(holder);
      });
    }

    new MutationObserver(lift).observe(map, { childList: true, subtree: true });
    new MutationObserver(syncViewBox).observe(map, {
      attributes: true, attributeFilter: ["viewBox", "preserveAspectRatio"]
    });

    function setVisible(visible, persist) {
      wrap.classList.toggle("map-labels-off", !visible);
      const btn = document.getElementById("mapLabelsBtn");
      if (btn) {
        btn.classList.toggle("active", visible);
        btn.setAttribute("aria-pressed", visible ? "true" : "false");
      }
      if (visible && typeof syncMapTextScreenSize === "function") {
        // While hidden, #mapLabels is display:none, so its getScreenCTM()
        // cannot be trusted for screen-sized font calculation. Recompute as
        // soon as it becomes visible and once more after layout/paint settles.
        syncMapTextScreenSize();
        requestAnimationFrame(syncMapTextScreenSize);
      }
      if (persist) saveVisible(visible);
    }

    const panel = document.getElementById("settingsPanel");
    if (panel && !document.getElementById("mapLabelsBtn")) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.style.marginBottom = "6px";
      hint.textContent = "Map labels — show or hide stop and place names on the map.";
      const row = document.createElement("div");
      row.className = "row";
      row.style.gap = "8px";
      row.style.marginBottom = "10px";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "mapLabelsBtn";
      btn.className = "action-btn visibility-btn";
      btn.textContent = "Map labels";
      btn.onclick = function() {
        setVisible(wrap.classList.contains("map-labels-off"), true);
      };
      row.appendChild(btn);
      // First in the panel's Display section (owner, 2026-11-24); else next to
      // the other map-overlay switch (junction markers).
      const display = document.getElementById("settingsDisplay");
      const junctionRow = document.getElementById("junctionMarkersBtn");
      const anchor = junctionRow && junctionRow.parentNode;
      if (display && typeof window.settingsSwitchRow === "function") {
        display.insertBefore(window.settingsSwitchRow(btn, "Map labels", "Stop and place names on the map."), display.firstChild);
      } else if (display) {
        display.appendChild(hint);
        display.appendChild(row);
      } else if (anchor && anchor.parentNode === panel) {
        panel.insertBefore(hint, anchor.nextSibling);
        panel.insertBefore(row, hint.nextSibling);
      } else {
        panel.appendChild(hint);
        panel.appendChild(row);
      }
    }

    setVisible(storedVisible(), false);
    lift();
    if (typeof syncMapTextScreenSize === "function") syncMapTextScreenSize();
  }
})();
