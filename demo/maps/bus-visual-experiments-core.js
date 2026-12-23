/* Visual-only bus experiments. No scoring, timetable, capacity, or passenger-state changes. */
(function() {
  "use strict";

  // The separate traffic-physics runtime patch (maps/traffic-physics-fixes.js)
  // that used to be loaded from here has been folded directly into
  // updateBusPhysics/blockingDistanceAhead in game_with_real_city-8.html --
  // it worked by string-matching updateBusPhysics's own source text, which
  // is exactly the kind of thing that silently stops applying the moment
  // that function is edited again (as it since has been, more than once).
  // No reason to keep that fragility around now that it's a normal part of
  // the single-file source.

  window.addEventListener("load", function() {
    // Run after the other load handlers (notably maps/index.js) have installed
    // their wrappers. The simulation itself is already defined by this point.
    setTimeout(function() {
      initBusTintFilter();
    }, 0);
  });

  function initBusTintFilter() {
    if (typeof routes === "undefined" || typeof svgNS !== "function") return;

    // The original calibrated multiplier only brought the MEAN light-body
    // pixel to white. Individual roof pixels could therefore still be a little
    // below white and multiplication made the visible roof slightly darker
    // than the route swatch. A modest uniform over-brightening clips the light
    // roof pixels to true white before multiplication, so those pixels become
    // the route colour exactly. Dark windows/detail remain dark.
    if (typeof ensureBusTintFilter === "function") {
      ensureBusTintFilter = function(color, restoreDarkGlass) {
        const id = "busTint-" + String(color).replace(/[^a-zA-Z0-9]/g, "") + (restoreDarkGlass ? "-glass" : "");
        if (document.getElementById(id)) return id;

        const filter = svgNS("filter");
        filter.setAttribute("id", id);
        filter.setAttribute("x", "-20%");
        filter.setAttribute("y", "-20%");
        filter.setAttribute("width", "140%");
        filter.setAttribute("height", "140%");
        if (restoreDarkGlass) filter.setAttribute("color-interpolation-filters", "sRGB");

        const brighten = svgNS("feComponentTransfer");
        brighten.setAttribute("result", "brightened");
        ["R", "G", "B"].forEach(function(ch) {
          const fn = svgNS("feFunc" + ch);
          fn.setAttribute("type", "linear");
          fn.setAttribute("slope", "1.20");
          brighten.appendChild(fn);
        });

        const flood = svgNS("feFlood");
        flood.setAttribute("flood-color", color);
        flood.setAttribute("result", "flood");
        const clip = svgNS("feComposite");
        clip.setAttribute("in", "flood");
        clip.setAttribute("in2", "SourceGraphic");
        clip.setAttribute("operator", "in");
        clip.setAttribute("result", "floodClipped");
        const blend = svgNS("feBlend");
        blend.setAttribute("in", "floodClipped");
        blend.setAttribute("in2", "brightened");
        blend.setAttribute("mode", "multiply");
        filter.appendChild(brighten);
        filter.appendChild(flood);
        filter.appendChild(clip);
        filter.appendChild(blend);

        if (restoreDarkGlass) {
          // The cutaway's separate upper-body artwork has black glazing.
          // Keep the natural dark material instead of flooding it with route
          // colour. A soft luminance mask leaves light route-coloured metal
          // untouched and avoids halos at the window edges.
          blend.setAttribute("result", "tinted");
          const glassMask = svgNS("feColorMatrix");
          glassMask.setAttribute("in", "SourceGraphic");
          glassMask.setAttribute("type", "matrix");
          glassMask.setAttribute("values", "0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.4882 -5.0064 -0.5054 0 3.15");
          glassMask.setAttribute("result", "glassMask");
          const darkGlass = svgNS("feComponentTransfer");
          darkGlass.setAttribute("in", "SourceGraphic");
          darkGlass.setAttribute("result", "darkGlass");
          ["R", "G", "B"].forEach(function(ch) {
            const fn = svgNS("feFunc" + ch);
            fn.setAttribute("type", "linear");
            fn.setAttribute("slope", "0.4");
            darkGlass.appendChild(fn);
          });
          const glassOnly = svgNS("feComposite");
          glassOnly.setAttribute("in", "darkGlass");
          glassOnly.setAttribute("in2", "glassMask");
          glassOnly.setAttribute("operator", "in");
          glassOnly.setAttribute("result", "glassOnly");
          const restore = svgNS("feComposite");
          restore.setAttribute("in", "glassOnly");
          restore.setAttribute("in2", "tinted");
          restore.setAttribute("operator", "over");
          filter.appendChild(glassMask);
          filter.appendChild(darkGlass);
          filter.appendChild(glassOnly);
          filter.appendChild(restore);
        }

        let defs = document.getElementById("busTintDefs");
        if (!defs) {
          defs = svgNS("defs");
          defs.setAttribute("id", "busTintDefs");
          const dynamicSvg = document.getElementById("mapDynamic");
          (dynamicSvg || document.body).appendChild(defs);
        }
        defs.appendChild(filter);
        return id;
      };

      // Existing filters were made by the old calibration before this load
      // handler ran. Rebuild them once with the new brightness rule.
      const oldDefs = document.getElementById("busTintDefs");
      if (oldDefs) oldDefs.remove();
      simulatedRoutes().forEach(function(r) {
        (r.busStates || []).forEach(function(bs) {
          bs.svgGroup = null;
          bs.lastRenderedSig = null;
        });
      });
      if (typeof renderMap === "function") renderMap();
    }

    // The earlier passenger-panel and window-band controls operated on
    // legacy bus SVG nodes. Native Citaro art has its own roof/cutaway views;
    // its Open roof setting now lives directly in the Settings panel.

  }
})();
