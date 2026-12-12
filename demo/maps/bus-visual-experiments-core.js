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
      initSolutionHistoryLayout();
      initBusTintFilter();
    }, 0);
  });

  function initSolutionHistoryLayout() {
    const host = document.getElementById("solutionHistory");
    const wrap = document.getElementById("solutionHistoryWrap");
    const app = document.getElementById("app");
    const mapWrap = document.getElementById("mapWrap");
    const bottomBar = document.getElementById("bottomBar");
    if (!host || !wrap || !app || !bottomBar) return;

    // This function used to also inject a whole stale, slightly different
    // dark palette here (an inline <style> plus a dynamically-appended
    // <link rel="stylesheet" href="maps/ui-skin.css">) -- an earlier
    // iteration that pre-dated ui-skin.css becoming a real, statically
    // linked stylesheet in game_with_real_city-8.html's own <head>, never
    // cleaned up once superseded. Doing that work again here, well after
    // window "load", was its own layer of visible load-order flash (the page
    // would paint blue, then this interim palette, then finally ui-skin.css's
    // real one). Removed: ui-skin.css is now linked up front, before first
    // paint, and is the only place these values should live.

    // maps/index.js offsets overlapping miniature routes by averaging the
    // normals of adjacent segments at each vertex. That keeps routes apart,
    // but at a corner the averaged normal shifts the vertex diagonally, so a
    // nominally horizontal/vertical grid segment acquires a tiny bend. Recover
    // each segment's intended axis from its dominant direction and intersect
    // those exact offset axes at corners. This is visual-only and leaves the
    // route separation itself intact.
    function straightenMiniatureRoutes() {
      host.querySelectorAll(".solution-history-card svg polyline").forEach(function(line) {
        if (line.dataset.preciseMiniature === "1") return;
        const raw = (line.getAttribute("points") || "").trim();
        if (!raw) return;
        const pts = raw.split(/\s+/).map(function(pair) {
          const xy = pair.split(",").map(Number);
          return { x: xy[0], y: xy[1] };
        }).filter(function(p) { return Number.isFinite(p.x) && Number.isFinite(p.y); });
        if (pts.length < 2) return;

        const n = pts.length;
        // A route's tileSeq is always a closed loop, and offsetAllRoutePoints
        // (maps/index.js) now offsets that shared start/end vertex identically
        // at both copies -- so if the source route was closed, pts[0] and
        // pts[n-1] arrive here exactly equal.
        const closed = n > 2 && pts[0].x === pts[n - 1].x && pts[0].y === pts[n - 1].y;

        const segs = [];
        for (let i = 0; i < n - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
          segs.push(horizontal
            ? { axis: "h", value: (a.y + b.y) / 2 }
            : { axis: "v", value: (a.x + b.x) / 2 });
        }

        function project(p, seg) {
          return seg.axis === "h" ? { x: p.x, y: seg.value } : { x: seg.value, y: p.y };
        }

        function corner(before, after, p) {
          if (before.axis !== after.axis) {
            return {
              x: before.axis === "v" ? before.value : after.value,
              y: before.axis === "h" ? before.value : after.value
            };
          }
          return before.axis === "h"
            ? { x: p.x, y: (before.value + after.value) / 2 }
            : { x: (before.value + after.value) / 2, y: p.y };
        }

        // The closing vertex's true neighbours are the LAST segment (arriving)
        // and the FIRST segment (leaving), wrapping around -- not just the one
        // segment each open-line endpoint sees on its own. Using only that one
        // side (the old behaviour) left the loop's start and end at two
        // slightly different points: a visible stub at the route's own seam.
        const first = closed ? corner(segs[n - 2], segs[0], pts[0]) : project(pts[0], segs[0]);
        const fixed = [first];
        for (let i = 1; i < n - 1; i++) {
          fixed.push(corner(segs[i - 1], segs[i], pts[i]));
        }
        fixed.push(closed ? first : project(pts[n - 1], segs[segs.length - 1]));

        line.setAttribute("points", fixed.map(function(p) {
          return p.x.toFixed(2) + "," + p.y.toFixed(2);
        }).join(" "));
        line.dataset.preciseMiniature = "1";
      });
    }

    let fitting = false;
    function fitHistoryHeight() {
      // The responsive desktop shell owns history scrolling inside its left
      // drawer. The old height fitter assumes three permanent grid columns.
      if (mapWrap && mapWrap.classList.contains("layout-shell-active")) {
        host.style.maxHeight = "";
        host.style.overflowY = "";
        return;
      }
      if (fitting || getComputedStyle(wrap).display === "none") return;
      fitting = true;

      // Let the history take its natural wrapped height first. The maximum
      // usable height is then exactly the app height minus all fixed UI and
      // the non-history part of the bottom bar. This lets extra rows consume
      // map space before any scrollbar appears, with no hard-coded row count.
      host.style.maxHeight = "none";
      host.style.overflowY = "visible";
      const hostHeight = host.getBoundingClientRect().height;
      // bottomBar's own box cannot be used here: the landscape layout stretches
      // it to the full sidebar height via `grid-row: 1 / -1` regardless of how
      // much content it actually holds, so `bottomBar.getBoundingClientRect()
      // .height` is always ~the whole app height and the old
      // `bottomBar height - hostHeight` subtraction went negative and clamped
      // `available` to 0 below -- collapsing this panel permanently. Sum the
      // direct children's own (unstretched) heights instead, same technique
      // already used for fixedOutsideBottom just below.
      let bottomBarContentHeight = 0;
      Array.from(bottomBar.children).forEach(function(child) {
        bottomBarContentHeight += child.getBoundingClientRect().height;
      });
      const bottomNonHistory = Math.max(0, bottomBarContentHeight - hostHeight);
      let fixedOutsideBottom = 0;
      Array.from(app.children).forEach(function(child) {
        if (child === mapWrap || child === bottomBar) return;
        fixedOutsideBottom += child.getBoundingClientRect().height;
      });
      // Rects are window px; the host may sit in a CSS-zoomed panel
      // (--gui-scale, maps/layout-shell.js), whose own px are larger.
      const hostRect = host.getBoundingClientRect();
      const zoom = host.offsetWidth > 0 && hostRect.width > 0 ? hostRect.width / host.offsetWidth : 1;
      const available = Math.max(0, app.getBoundingClientRect().height - fixedOutsideBottom - bottomNonHistory) / zoom;

      host.style.maxHeight = Math.floor(available) + "px";
      host.style.overflowY = host.scrollHeight > available + 0.5 ? "auto" : "visible";
      fitting = false;
    }

    const observer = new MutationObserver(function() {
      straightenMiniatureRoutes();
      requestAnimationFrame(fitHistoryHeight);
    });
    observer.observe(host, { childList: true });
    window.addEventListener("resize", fitHistoryHeight);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", fitHistoryHeight);
    requestAnimationFrame(function() {
      straightenMiniatureRoutes();
      fitHistoryHeight();
    });
  }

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
