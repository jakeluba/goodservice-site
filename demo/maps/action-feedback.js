/* Show what each action did (DECISIONS.md, "Tips that teach by doing";
   docs/research/TUTORIAL_RESEARCH.md). Display only: it never changes
   routes, buses, scoring or the simulation.

   - Score change: after a new score on the same level, a short note beside
     the score says how much faster or slower the network is than the last
     scored one ("0.42 min faster"). Players learn what helps by trying.
   - Buses are a shared supply: tapping + flies one bus from the fleet strip
     to the route's bus count. Skipped for reduced motion, or when the fleet
     strip is not on screen. */
(function() {
  "use strict";
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (err) { return fallback; } }
  const reducedMotion = function() {
    try { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (err) { return false; }
  };

  function css() {
    if (document.getElementById("actionFeedbackCss")) return;
    const style = document.createElement("style");
    style.id = "actionFeedbackCss";
    style.textContent = [
      "#scoreDelta{position:absolute;right:14px;top:16px;z-index:2;pointer-events:none;white-space:nowrap;",
      "font:600 var(--ui-small-text-size,13px)/1 var(--sans);opacity:0;transition:opacity .25s linear}",
      "#scoreDelta.show{opacity:1}",
      "#scoreDelta.faster{color:var(--good)}#scoreDelta.slower{color:var(--muted)}",
      ".bus-flying{position:fixed;z-index:80;pointer-events:none;margin:0!important;",
      "transition:transform .38s cubic-bezier(.3,.7,.4,1),opacity .38s linear}",
    ].join("");
    document.head.appendChild(style);
  }

  // ---- score change ----------------------------------------------------------
  let lastLevel = null, lastValue = null, hideTimer = null;
  function currentScore() {
    const list = read(function() { return routes; }, []);
    const active = list.filter(function(r) { return r.buses > 0; });
    const sig = read(function() { return activeNetworkSignature(active); }, null);
    const cached = read(function() { return renderScoreCacheResult; }, null);
    const cacheSig = read(function() { return renderScoreCacheSignature; }, undefined);
    return cached && cached.status === "ok" && cacheSig === sig && Number.isFinite(cached.avgTravelTime) ? cached.avgTravelTime : null;
  }
  function showDelta(delta) {
    const box = document.getElementById("layoutScoreStatus") || (document.getElementById("scoreChip") || {}).parentNode;
    if (!box) return;
    css();
    if (getComputedStyle(box).position === "static") box.style.position = "relative";
    let el = document.getElementById("scoreDelta");
    if (!el) {
      el = document.createElement("span");
      el.id = "scoreDelta";
      el.setAttribute("aria-live", "polite");
      box.appendChild(el);
    }
    el.textContent = Math.abs(delta).toFixed(2) + " min " + (delta < 0 ? "faster" : "slower");
    el.className = "show " + (delta < 0 ? "faster" : "slower");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function() { el.classList.remove("show"); }, 3000);
  }
  function scoreUpdate() {
    const level = read(function() { return currentLevelIndex; }, null);
    if (level !== lastLevel) {
      // A new level starts without the last level's note (review of #338).
      lastLevel = level; lastValue = null;
      clearTimeout(hideTimer);
      const el = document.getElementById("scoreDelta");
      if (el) el.classList.remove("show");
    }
    const value = currentScore();
    if (value === null) return;
    if (lastValue !== null && Math.abs(value - lastValue) >= 0.005) showDelta(value - lastValue);
    lastValue = value;
  }

  // ---- a bus moves from the fleet to the route ---------------------------------
  function flyBus(fromRect, routeId) {
    const r = read(function() { return routes.find(function(x) { return x.id === routeId; }); }, null);
    const n = r && typeof routeNumberOf === "function" ? routeNumberOf(r) : null;
    const chip = Array.prototype.slice.call(document.querySelectorAll("#routesRow .chip")).find(function(c) {
      const b = c.querySelector(".chip-route-number");
      return b && n !== null && b.textContent.trim() === String(n);
    });
    const count = chip && chip.querySelector(".count");
    const to = count && count.getBoundingClientRect();
    if (!to || !(to.width > 0)) return;
    css();
    const bus = document.createElement("span");
    bus.className = "bus-glyph bus-flying";
    bus.style.left = fromRect.left + "px";
    bus.style.top = fromRect.top + "px";
    bus.style.width = fromRect.width + "px";
    bus.style.height = fromRect.height + "px";
    document.body.appendChild(bus);
    const dx = to.left + to.width / 2 - (fromRect.left + fromRect.width / 2);
    const dy = to.top + to.height / 2 - (fromRect.top + fromRect.height / 2);
    requestAnimationFrame(function() {
      bus.style.transform = "translate(" + dx.toFixed(0) + "px," + dy.toFixed(0) + "px)";
      bus.style.opacity = "0.25";
    });
    setTimeout(function() { bus.remove(); }, 450);
  }

  window.addEventListener("load", function() {
    setTimeout(function() {
      if (typeof renderControls === "function") {
        const original = renderControls;
        renderControls = function() {
          const out = original.apply(this, arguments);
          if (out && typeof out.then === "function") out.then(scoreUpdate, scoreUpdate); else scoreUpdate();
          return out;
        };
      }
      if (typeof changeBuses === "function") {
        const change = changeBuses;
        changeBuses = function(routeId, delta) {
          let from = null;
          if (delta > 0 && !reducedMotion() && !read(function() { return parCheckInProgress; }, false) &&
              read(function() { return freeFleetCount(); }, 0) > 0) {
            const glyphs = document.querySelectorAll("#remainingLabel .bus-glyph");
            const last = glyphs.length ? glyphs[glyphs.length - 1].getBoundingClientRect() : null;
            if (last && last.width > 0 && last.height > 0) from = last;
          }
          const before = read(function() { return routes.find(function(x) { return x.id === routeId; }).buses; }, null);
          const out = change.apply(this, arguments);
          const after = read(function() { return routes.find(function(x) { return x.id === routeId; }).buses; }, null);
          if (from && before !== null && after === before + 1) requestAnimationFrame(function() { flyBus(from, routeId); });
          return out;
        };
      }
    }, 0);
  });
})();
