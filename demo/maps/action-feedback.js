/* Show what each action did (DECISIONS.md, "Tips that teach by doing";
   docs/research/TUTORIAL_RESEARCH.md). Display only: it never changes
   routes, buses, scoring or the simulation.

   - Score change: after a new score on the same level, a short note beside
     the score says how much faster or slower the network is than the last
     scored one ("0.42 min faster"), and under it where the minutes moved,
     the largest parts first ("+0.9 waiting", "-0.4 riding"), from the
     final scores' breakdowns (travelTimeBreakdown). It stays until the
     network on screen changes (owner, 2026-12-15). Players learn what helps
     by trying, from their own networks only: never the planner's.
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
      "#scoreDelta{position:absolute;right:14px;top:12px;z-index:2;pointer-events:none;white-space:nowrap;",
      "font:600 var(--ui-small-text-size,13px)/1 var(--sans);opacity:0;transition:opacity .25s linear}",
      "#scoreDelta.show{opacity:1}",
      "#scoreDelta.faster{color:var(--good)}#scoreDelta.slower{color:var(--muted)}",
      "#scoreDeltaParts{position:absolute;right:14px;top:28px;z-index:2;pointer-events:none;text-align:right;",
      "font:500 12px/1.1 var(--sans);color:var(--muted);opacity:0;transition:opacity .25s linear}",
      "#scoreDeltaParts.show{opacity:1}#scoreDeltaParts span{display:block;white-space:nowrap}#scoreDeltaParts .faster{color:var(--good)}#scoreDeltaParts .slower{color:var(--bad)}",
      // A portrait phone: the "Solution space" label sits just under the
      // total, in a column too short for a list, so the parts run on one
      // line leftwards from it (DECISIONS.md 2026-12-23).
      "@media (orientation:portrait) and (max-width:600px){#scoreDelta{top:8px}#scoreDeltaParts{top:23px;white-space:nowrap}",
      "#scoreDeltaParts span{display:inline}#scoreDeltaParts span+span::before{content:' \u00b7 ';color:var(--muted)}}",
      ".bus-flying{position:fixed;z-index:80;pointer-events:none;margin:0!important;",
      "transition:transform .38s cubic-bezier(.3,.7,.4,1),opacity .38s linear}",
    ].join("");
    document.head.appendChild(style);
  }

  // ---- score change ----------------------------------------------------------
  // The parts of a breakdown, by the words the note uses.
  const PARTS = [["wait", "waiting"], ["ride", "riding"], ["change", "changing"], ["walk", "walking"], ["queues", "stop queues"], ["full", "full buses"]];
  const PART_MIN = 0.05, PART_MAX = 3;
  let lastLevel = null, last = null, shownSig = null;
  function networkSig() {
    const list = read(function() { return routes; }, []);
    return read(function() { return activeNetworkSignature(list.filter(function(r) { return r.buses > 0; })); }, null);
  }
  // The final score of the network on screen, and where its minutes go.
  function currentScore(sig) {
    const cached = read(function() { return renderScoreCacheResult; }, null);
    const cacheSig = read(function() { return renderScoreCacheSignature; }, undefined);
    if (!(cached && cached.status === "ok" && cacheSig === sig && Number.isFinite(cached.avgTravelTime))) return null;
    return { value: cached.avgTravelTime, minutes: cached.minutes || null };
  }
  // The parts that moved by PART_MIN or more, largest first, at most PART_MAX.
  function movedParts(from, to) {
    if (!from || !to) return [];
    return PARTS.map(function(p) { return { word: p[1], d: (Number(to[p[0]]) || 0) - (Number(from[p[0]]) || 0) }; })
      .filter(function(p) { return Math.abs(p.d) >= PART_MIN; })
      .sort(function(a, b) { return Math.abs(b.d) - Math.abs(a.d); })
      .slice(0, PART_MAX);
  }
  function noteEl(id, tag) {
    let el = document.getElementById(id);
    if (!el) {
      const box = document.getElementById("layoutScoreStatus") || (document.getElementById("scoreChip") || {}).parentNode;
      if (!box) return null;
      css();
      if (getComputedStyle(box).position === "static") box.style.position = "relative";
      el = document.createElement(tag);
      el.id = id;
      box.appendChild(el);
    }
    return el;
  }
  // On a phone the note shares a column with the "Solution space" label: drop
  // the smallest parts until the lines clear it, rather than cover it or the map.
  // On a portrait phone the parts run on one line leftwards, so they must
  // also clear the score's own text and stay inside the box (2026-12-23).
  function fitParts(list) {
    const rects = [];
    const toggle = document.getElementById("layoutLeftToggle");
    if (toggle && toggle.firstChild && document.createRange) {
      const range = document.createRange();
      range.selectNodeContents(toggle);
      const label = range.getBoundingClientRect();
      if (label && label.width > 0) rects.push({ l: label.left, r: label.right, t: label.top - 2, b: label.bottom + 2 });
    }
    Array.prototype.forEach.call(document.querySelectorAll("#scorePercent > *:not(.counter-sr), #scoreNum, #scoreChip .score-unit, #scoreTier"), function(el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0) rects.push({ l: r.left, r: r.right, t: r.top, b: r.bottom });
    });
    const host = list.offsetParent && list.offsetParent.getBoundingClientRect();
    const hits = function(el) {
      const b = el.getBoundingClientRect();
      if (host && host.width > 0 && b.width > 0 && b.left < host.left) return true;
      return rects.some(function(x) { return b.left < x.r && x.l < b.right && b.top < x.b && x.t < b.bottom; });
    };
    // Any line can cross it (an earlier one may be wider than the last): trim
    // from the smallest until none does (review of #462).
    const anyHits = function() { return Array.prototype.some.call(list.children, hits); };
    while (list.lastChild && anyHits()) list.removeChild(list.lastChild);
  }
  function showDelta(delta, parts, sig) {
    const el = noteEl("scoreDelta", "span"), list = noteEl("scoreDeltaParts", "div");
    if (!el || !list) return;
    el.setAttribute("aria-live", "polite");
    el.textContent = Math.abs(delta).toFixed(2) + " min " + (delta < 0 ? "faster" : "slower");
    el.className = "show " + (delta < 0 ? "faster" : "slower");
    list.textContent = "";
    parts.forEach(function(p) {
      const line = document.createElement("span");
      line.textContent = (p.d < 0 ? "\u2212" : "+") + Math.abs(p.d).toFixed(1) + " " + p.word;
      line.className = p.d < 0 ? "faster" : "slower";
      list.appendChild(line);
    });
    fitParts(list);
    list.className = list.children.length ? "show" : "";
    // Read with the total by screen readers, once.
    el.setAttribute("aria-label", el.textContent + (parts.length ? ": " + parts.map(function(p) { return (p.d < 0 ? "\u2212" : "+") + Math.abs(p.d).toFixed(1) + " " + p.word; }).join(", ") : ""));
    shownSig = sig;
  }
  function hideDelta() {
    shownSig = null;
    ["scoreDelta", "scoreDeltaParts"].forEach(function(id) { const el = document.getElementById(id); if (el) el.classList.remove("show"); });
  }
  function scoreUpdate() {
    const level = read(function() { return currentLevelIndex; }, null);
    if (level !== lastLevel) {
      // A new level starts without the last level's note (review of #338).
      lastLevel = level; last = null;
      hideDelta();
    }
    const sig = networkSig();
    // The note describes the network it was shown for: an edit hides it.
    if (shownSig !== null && sig !== shownSig) hideDelta();
    const now = currentScore(sig);
    if (now === null) return;
    if (last !== null && Math.abs(now.value - last.value) >= 0.005) showDelta(now.value - last.value, movedParts(last.minutes, now.minutes), sig);
    last = now;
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

  // For tools/check-score-minutes.cjs: show a note with given parts.
  window.GoodServiceScoreNote = { show: function(delta, parts) { showDelta(delta, parts, networkSig()); } };
  window.addEventListener("load", function() {
    setTimeout(function() {
      if (typeof renderControls === "function") {
        const original = renderControls;
        renderControls = function() {
          const out = original.apply(this, arguments);
          // An edit hides the note at once, not when the new score is in:
          // the score can take longer than a frame (immediate feedback).
          if (shownSig !== null && networkSig() !== shownSig) hideDelta();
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
