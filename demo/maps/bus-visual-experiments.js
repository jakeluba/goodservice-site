/* Visual extension loader. The existing bus/UI experiments live in the core file;
   this small wrapper adds the solver/player solution axis without touching game logic. */
document.write('<script src="maps/bus-visual-experiments-core.js?v=nostrip-20261223a"><\/script>');
document.write('<script src="maps/graphics-quality.js?v=budget-20261130a"><\/script>');
document.write('<script src="maps/private-car-data.js?v=cars-20261025a"><\/script>');
if(location.protocol==='file:')document.write('<script src="assets/cars/offline-atlases.js?v=cars-20261025a"><\/script>');
document.write('<script src="maps/private-car-sheets.js?v=sheets-20261105a"><\/script>');
document.write('<script src="maps/private-car-sprites.js?v=tier-20261211a"><\/script>');
document.write('<script src="maps/private-car-art.js?v=oneview-20261223a"><\/script>');

document.write('<script src="maps/private-car-traffic.js?v=kerbtrees-20261223a"><\/script>');

document.write('<script src="maps/passenger-arrival-process.js?v=merge-20261215a"><\/script>');
document.write('<script src="maps/passenger-stop-layout.js?v=oneview-figures-20261223a"><\/script>');
document.write('<script src="maps/passenger-patience.js?v=oneview-figures-20261223a"><\/script>');
document.write('<script src="maps/passenger-figures.js?v=oneview-figures-20261223a"><\/script>');  // the realistic view's little people; ?figures=0 for the dots
document.write('<script src="maps/view-mode-policy.js?v=oneview-20261223a"><\/script>');
document.write('<script src="maps/map-view-controls.js?v=livescore-20261224c"><\/script>');
document.write('<script src="maps/map-labels.js?v=oneview-20261223a"><\/script>');
document.write('<script src="maps/schematic-label-layout.js?v=oneview-20261223a"><\/script>');
document.write('<script src="maps/route-draw-feedback.js?v=stop-taps-20261223a"><\/script>');
document.write('<script src="maps/route-served-rings.js?v=cross-20261130c"><\/script>');
document.write('<script src="maps/unserved-place-marks.js?v=empty-20261224a"><\/script>');
document.write('<script src="maps/chart-dot-error.js?v=streaks-20261213-5003"><\/script>');
document.write('<script src="maps/chart-streaks.js?v=streaks-20261212b"><\/script>');

(function() {
  "use strict";

  window.addEventListener("load", function() {
    // maps/index.js publishes the tried networks (GoodServiceTriedNetworks)
    // in its own load handler. Defer one task so they exist before the axis.
    setTimeout(initSolutionAxis, 0);
  });

  function initSolutionAxis() {
    const tried = window.GoodServiceTriedNetworks;
    const routesRow = document.getElementById("routesRow");
    if (!tried || !routesRow || document.getElementById("solutionAxis")) return;

    const style = document.createElement("style");
    style.textContent = `
      #solutionAxis {
        margin:10px 0 14px;
        --solution-known-size:5px;
      }
      @media (orientation:landscape) {
        #solutionAxis {
          margin-left:clamp(16px,1.35vw,22px);
          margin-right:clamp(16px,1.35vw,22px);
        }
      }
      .solution-axis-head {
        display:flex;
        align-items:baseline;
        justify-content:flex-end;
        gap:8px;
        margin-bottom:8px;
      }
      .solution-axis-total {
        color:var(--muted);
        font-family:var(--mono);
        font-size:9px;
        white-space:nowrap;
      }
      /* Two dimensions: across is travel time, as before; up/down orders
         the tried networks by similarity, so near-equal scores from
         different "valleys" separate vertically. The solver dots know only
         their score, so they sit on the baseline. */
      .solution-axis-track {
        position:relative;
        height:var(--solution-track-h);
        margin:0 2px;
        --solution-track-h:30px;
        --solution-baseline:24px;
      }
      .solution-axis-line {
        position:absolute;
        left:0;
        right:0;
        top:var(--solution-baseline);
        height:1px;
        background:var(--border);
      }
      .solution-axis-known,
      .solution-axis-found {
        position:absolute;
        inset:0;
      }
      .solution-axis-known-mark,
      .solution-axis-mark {
        position:absolute;
        top:var(--solution-baseline);
        transform:translate(-50%,-50%);
        border-radius:50%;
        pointer-events:none;
      }
      .solution-axis-known-mark {
        width:var(--solution-known-size);
        height:var(--solution-known-size);
        background:var(--muted);
        opacity:.58;
        box-shadow:0 0 0 1px rgba(14,26,36,.72);
      }
      /* An uncertain solver dot (maps/chart-streaks.js): the tail ends at the
         plotted score and fades left; the head is a dimmer dot at the score. */
      .solution-axis-known-mark.streak-head {
        box-shadow:none;
      }
      .solution-axis-known-streak {
        position:absolute;
        transform:translate(-100%,-50%);
        height:var(--solution-known-size);
        border-radius:calc(var(--solution-known-size) / 2);
        pointer-events:none;
      }
      .solution-axis-mark {
        width:7px;
        height:7px;
        background:var(--accent);
        opacity:1;
        z-index:2;
        box-shadow:0 0 0 1px rgba(14,26,36,.86);
      }
      .solution-axis-mark.current {
        width:8px;
        height:8px;
        z-index:2;
        box-shadow:
          0 0 0 1px rgba(14,26,36,.94),
          0 0 0 3px rgba(242,180,65,.60),
          0 0 6px rgba(242,180,65,.22);
      }
      .solution-axis-mark.active {
        width:9px;
        height:9px;
        z-index:3;
        box-shadow:
          0 0 0 2px rgba(14,26,36,.96),
          0 0 0 4px var(--accent),
          0 0 8px rgba(242,180,65,.48);
      }
      .solution-axis-mark.recent {
        width:9px;
        height:9px;
        z-index:4;
        animation:solution-axis-new 1.8s ease-out both;
      }
      @keyframes solution-axis-new {
        0% {
          transform:translate(-50%,-50%);
          box-shadow:
            0 0 0 2px rgba(14,26,36,.96),
            0 0 0 4px var(--accent),
            0 0 4px rgba(242,180,65,.75);
        }
        32% {
          transform:translate(-50%,-50%) scale(1.35);
          box-shadow:
            0 0 0 2px rgba(14,26,36,.96),
            0 0 0 6px var(--accent),
            0 0 14px rgba(242,180,65,.9);
        }
        100% {
          transform:translate(-50%,-50%);
          box-shadow:0 0 0 1px rgba(14,26,36,.86);
        }
      }
      @media (prefers-reduced-motion:reduce) {
        .solution-axis-mark.recent {
          animation:none;
          box-shadow:
            0 0 0 2px rgba(14,26,36,.96),
            0 0 0 4px var(--accent),
            0 0 8px rgba(242,180,65,.48);
        }
      }
      /* The tried networks live on the axis: a dot's miniature appears on
         hover (mouse) or tap (touch). */
      .solution-axis-popover {
        position:fixed;
        z-index:60;
        pointer-events:none;
        background:var(--surface);
        border:1px solid var(--border);
      }
      .solution-axis-popover[hidden] { display:none; }
      /* Restore on the selected network's miniature: the one part of the
         popover that takes taps (DECISIONS.md 2026-11-30). */
      .solution-axis-popover .solution-axis-restore {
        display:block;
        width:100%;
        pointer-events:auto;
        cursor:pointer;
        border-width:1px 0 0!important;
      }
      .solution-axis-popover .solution-axis-restore:disabled { cursor:not-allowed; }
      .solution-axis-popover .solution-history-card {
        width:136px!important;
        border:0!important;
      }
      .solution-axis-popover .solution-history-card svg {
        width:130px!important;
        height:74px!important;
      }
      /* What the chart shows (owner's bucket list, item 22): the two ends
         of the travel-time axis, and one line of legend. Secondary text. */
      .solution-axis-ends {
        display:flex;
        justify-content:space-between;
        gap:8px;
        margin:2px 2px 0;
        color:var(--muted);
        font-family:var(--sans);
        font-size:11px;
        line-height:1.25;
        font-variant-numeric:tabular-nums;
      }
      .solution-axis-ends span:last-child { text-align:right; }
      .solution-axis-note {
        flex:1 1 auto;
        margin:0 2px;
        color:var(--muted);
        font-family:var(--sans);
        font-size:11.5px;
        line-height:1.35;
      }
      .solution-axis-note .key-gold { color:var(--accent); }
      .solution-axis-caption {
        min-height:14px;
        margin-top:3px;
        color:var(--text);
        font-family:var(--mono);
        font-size:9px;
        text-align:center;
      }
    `;
    document.head.appendChild(style);

    const axis = document.createElement("section");
    axis.id = "solutionAxis";
    axis.setAttribute("aria-label", "Solution space");
    axis.innerHTML =
      // The disclosure row above is titled "Solution space" (maps/layout-
      // shell.js); the chart itself only carries its solution count.
      '<div class="solution-axis-head">' +
        '<p class="solution-axis-note">Each dot is a network, placed by its score: better to the left. ' +
          'Grey: networks the planner scored. <span class="key-gold">Gold</span>: yours; the ring is the one on the map.</p>' +
        '<div class="solution-axis-total"></div>' +
      '</div>' +
      '<div class="solution-axis-track" title="Across: score, better to the left. Up and down: similar networks sit close together.">' +
        '<div class="solution-axis-line"></div>' +
        '<div class="solution-axis-known"></div>' +
        '<div class="solution-axis-found"></div>' +
      '</div>' +
      // The axis's two ends, as scores (the scale is the average trip, log scale).
      '<div class="solution-axis-ends" aria-hidden="true"><span class="solution-axis-lo"></span><span class="solution-axis-hi"></span></div>' +
      '<div class="solution-axis-caption"></div>';

    // Visible even before the first network is tried. maps/layout-shell.js
    // moves it into the left panel.
    routesRow.insertAdjacentElement("afterend", axis);

    const knownHost = axis.querySelector(".solution-axis-known");
    const foundHost = axis.querySelector(".solution-axis-found");
    const totalEl = axis.querySelector(".solution-axis-total");
    const captionEl = axis.querySelector(".solution-axis-caption");
    const loEl = axis.querySelector(".solution-axis-lo"), hiEl = axis.querySelector(".solution-axis-hi");
    const trackEl = axis.querySelector(".solution-axis-track");
    const popover = document.createElement("div");
    popover.className = "solution-axis-popover";
    popover.hidden = true;
    document.body.appendChild(popover);
    // Restore, shown under the selected network's miniature only. One node,
    // re-attached on each redraw, so a press on it is never lost to one.
    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "action-btn solution-axis-restore";
    restoreBtn.textContent = "Restore";
    let restoreKey = null;     // the selected network the popover shows, if any
    let popoverKey = null;     // the network the popover was last built from
    restoreBtn.addEventListener("click", function() {
      if (restoreKey === null || restoreBtn.disabled || typeof window.restoreTriedNetwork !== "function") return;
      // The network, its buses and its score request are all in place on the
      // next frame, and the button is then off: "This is the network on the map."
      restoreBtn.disabled = true;
      window.restoreTriedNetwork(restoreKey);
      syncRestoreButton();
      queueRender();
    });

    // Tried networks are tracked by their permanent ordinal, never by list
    // position: the list is ordered best-first, so a newly tried network can
    // be inserted anywhere and shift every one after it. An index would then
    // point at a different network.
    let selectedKey = null;
    let hoverKey = null;
    let recentKey = null;
    let currentKey = null;
    let currentNetworkKey = null;
    let previousCount = 0;
    let recentTimer = null;
    let levelKey = currentLevelKey();
    let renderQueued = false;
    // Network ordinals in similarity order (see insertIntoPath).
    let similarityPath = [];
    // Where each found dot was drawn: {key, pct (of track width), top (px)}.
    let markPoints = [];

    function currentLevelKey() {
      try {
        return typeof currentLevelIndex === "undefined" ? "" : String(currentLevelIndex);
      } catch (err) {
        return "";
      }
    }

    function liveNetworkKey() {
      try {
        // A draft does not change the completed active network represented on
        // the solution axis, so keep its key/current marker alive while drawing.
        if (typeof routes === "undefined") return null;
        return routes.filter(function(r) { return r.buses > 0; }).map(function(r) {
          return r.buses + "@" + (r.route.edges || []).map(function(e) {
            return e.u + ">" + e.v;
          }).join(",");
        }).sort().join("||");
      } catch (err) {
        return null;
      }
    }

    function scoreOf(net) {
      return Number.isFinite(net.score) ? net.score : null;
    }

    // The player re-created a network that's already been tried
    // (rememberCurrentSolution dedups by signature, so re-creating one never
    // adds it again -- see renderAxis's own "nets.length > previousCount"
    // branch, which is the only other way currentKey gets set). Each tried
    // network carries its signature, so this finds the one on the map.
    function matchExistingIndex(nets, liveKey) {
      if (!liveKey) return -1;
      return nets.findIndex(function(net) { return net.signature === liveKey; });
    }

    function parseDistribution(source) {
      if (!source) return null;
      const lo = Number(source.lo);
      const hi = Number(source.hi);
      const rawCounts = source.counts;
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(hi > lo) || !Array.isArray(rawCounts) || !rawCounts.length) return null;
      const counts = rawCounts.map(function(value) {
        const n = Math.floor(Number(value));
        return Number.isFinite(n) && n > 0 ? n : 0;
      });
      if (!counts.some(function(value) { return value > 0; })) return null;
      return { lo: lo, hi: hi, counts: counts };
    }

    function selectedLevelSpec() {
      // loadLevel() picks one map per tier and stores it here for the session.
      // Use that exact map, never LEVEL_POOLS[currentLevelIndex][0], otherwise
      // the axis can show another city's solver landscape.
      try {
        if (typeof sessionLevelPicks !== "undefined" &&
            typeof currentLevelIndex !== "undefined" &&
            sessionLevelPicks && sessionLevelPicks[currentLevelIndex]) {
          return sessionLevelPicks[currentLevelIndex];
        }
      } catch (err) {}
      return null;
    }

    function solverDistribution() {
      // Prefer the score-compatible distribution exposed by the core game.
      try {
        if (typeof SCORE_DISTRIBUTION !== "undefined") {
          const current = parseDistribution(SCORE_DISTRIBUTION);
          if (current) return current;
        }
      } catch (err) {}

      // A map's histogram may carry an older scoring/search version tag even
      // though the version bump didn't change any of its scores. Its best
      // score is PAR's own network, so when that still equals today's PAR
      // the histogram is on today's scale and is used exactly as stored.
      // When it doesn't, its scores come from a different scoring world and
      // no rescaling puts them on the player's scale (stretching the old
      // best onto PAR left every other dot misplaced), so show none.
      try {
        const spec = selectedLevelSpec();
        const historical = parseDistribution(spec && spec.scoreDistribution);
        const par = typeof PAR === "undefined" ? NaN : Number(PAR);
        if (historical && Number.isFinite(par) && Math.abs(historical.lo - par) <= 1e-6) return historical;
      } catch (err) {}
      return null;
    }

    // The map's sampled solver networks (maps/levelN/map-*.js solutionSpace,
    // written by diagnostics/solution_landscape.py): score and served
    // segments, in similarity-path order. Shown only when it belongs to the
    // current scoring world -- same scoring version and the same PAR -- like
    // the score histogram. No miniatures: they would show networks the player
    // has not found.
    // Cached per map AND per PAR: while a new level verifies its PAR (PAR is
    // null for seconds), a redraw would otherwise cache "no data" for the
    // whole level, leaving the solver networks on the baseline.
    let solverSpaceCache = { spec: null, par: null, value: null };
    function solverSpace() {
      const spec = selectedLevelSpec();
      const parNow = typeof PAR === "undefined" ? null : PAR;
      if (spec === solverSpaceCache.spec && parNow === solverSpaceCache.par) return solverSpaceCache.value;
      let value = null;
      try {
        const space = spec && spec.solutionSpace;
        const par = parNow === null ? NaN : Number(parNow);
        const version = typeof PAR_SCORING_VERSION === "undefined" ? null : PAR_SCORING_VERSION;
        if (space && Array.isArray(space.networks) && space.networks.length &&
            space.scoringVersion === version && Math.abs(Number(space.par) - par) <= 1e-6) {
          // A tiered chart scored networks beyond exactWithin of PAR with
          // the stage-1 search only: those dots are uncertain (drawn as
          // streaks, maps/chart-streaks.js).
          const tiers = space.scoring || {};
          const cut = tiers.tiered && Number.isFinite(Number(tiers.exactWithin))
            ? Number(space.par) * (1 + Number(tiers.exactWithin)) : Infinity;
          value = space.networks.map(function(row, i) {
            const segments = {};
            for (let j = 1; j + 1 < row.length; j += 2) segments[space.segments[row[j]]] = row[j + 1];
            const score = Number(row[0]);
            return { key: "solver:" + i, score: score, segments: segments, uncertain: score > cut + 1e-9 };
          });
          value.mapKey = space.sample && space.sample.seed;
        }
      } catch (err) { value = null; }
      solverSpaceCache = { spec: spec, par: parNow, value: value };
      return value;
    }

    function buildSolverSlots(dist) {
      if (!dist) return [];
      const slots = [];
      const binWidth = (dist.hi - dist.lo) / dist.counts.length;
      dist.counts.forEach(function(count, binIndex) {
        for (let i = 0; i < count; i++) {
          const fraction = (i + 0.5) / count;
          slots.push({
            value: dist.lo + (binIndex + fraction) * binWidth,
            solver: true,
            // The histogram only knows which bin a solver network scored in;
            // assignFoundToSlots uses this to decide whether a found score
            // can be one of this bin's dots at all.
            binLo: dist.lo + binIndex * binWidth,
            binHi: dist.lo + (binIndex + 1) * binWidth
          });
        }
      });
      return slots;
    }

    function fallbackSlots(scores) {
      return scores.map(function(value) { return { value: value, solver: false }; });
    }

    function assignFoundToSlots(scores, slots) {
      if (!scores.length) return [];
      if (!slots.length) return fallbackSlots(scores);

      // A found network may only take a solver dot from the histogram bin
      // its own score falls in -- that is all the histogram knows about
      // where the solver's networks scored. A score in a bin with no solver
      // dots (or more found networks in a bin than it has dots) is a
      // solution the axis doesn't show yet, so it gets its own new dot at
      // its true score instead of borrowing an unrelated dot elsewhere on
      // the track (which used to put e.g. a 7 min network on a 100 min dot).
      const result = fallbackSlots(scores);
      const bins = new Map();
      slots.forEach(function(slot) {
        if (!(slot.binHi > slot.binLo)) return;
        const key = slot.binLo;
        if (!bins.has(key)) bins.set(key, { lo: slot.binLo, hi: slot.binHi, slots: [], found: [] });
        bins.get(key).slots.push(slot);
      });
      const eps = 1e-9;
      scores.forEach(function(value, index) {
        for (const bin of bins.values()) {
          if (value >= bin.lo - eps && value <= bin.hi + eps) {
            bin.found.push({ value: value, index: index });
            break;
          }
        }
      });

      // Every value used for a bin (its dots or true scores) lies inside
      // that bin, so ordering across bins is automatic. Within a bin, either
      // all found networks get dots or all keep their true scores, and dots
      // are handed out in score order, reserving enough dots to the right
      // for the remaining worse scores -- so discovery order can never make
      // a better result appear farther right.
      bins.forEach(function(bin) {
        const ordered = bin.found.sort(function(a, b) {
          return a.value - b.value || a.index - b.index;
        });
        if (!ordered.length || ordered.length > bin.slots.length) return;
        const binSlots = bin.slots.slice().sort(function(a, b) { return a.value - b.value; });
        let minSlot = 0;
        ordered.forEach(function(item, rank) {
          const maxSlot = binSlots.length - (ordered.length - rank);
          let best = minSlot;
          let bestDistance = Math.abs(binSlots[best].value - item.value);
          for (let i = minSlot + 1; i <= maxSlot; i++) {
            const distance = Math.abs(binSlots[i].value - item.value);
            if (distance < bestDistance) {
              best = i;
              bestDistance = distance;
            }
          }
          result[item.index] = binSlots[best];
          minSlot = best + 1;
        });
      });
      return result;
    }

    // Solver networks plus every found network that got its own new dot
    // (one not on the solver's axis). Without a histogram the axis is built
    // from the found scores alone, so they are already the whole count.
    function axisSolutionCount(dist, solverSlots, foundSlots) {
      if (!dist) return solverSlots.length;
      const solver = dist.counts.reduce(function(sum, count) { return sum + count; }, 0);
      return solver + foundSlots.filter(function(slot) { return !slot.solver; }).length;
    }

    function axisDomain(slots) {
      if (!slots.length) {
        try {
          const par = typeof PAR === "undefined" ? NaN : Number(PAR);
          if (Number.isFinite(par) && par > 0) return [Math.max(0, par * 0.9), Math.max(par * 2, par + 1)];
        } catch (err) {}
        return [0, 1];
      }

      let lo = Infinity, hi = -Infinity;
      slots.forEach(function(slot) {
        lo = Math.min(lo, slot.value);
        hi = Math.max(hi, slot.value);
      });
      // PAR is the certified, provably un-beatable optimum -- no found
      // network can ever score below it. Anchoring the low end here means
      // it can never be pushed any lower by a newly-found network than it
      // already is, because nothing CAN score lower than PAR. Without this,
      // finding the objectively best possible network (or one close to it)
      // could pull the domain's low end down below every existing solver
      // dot's fabricated sub-bin position, shifting ALL of them rightward
      // on the very same render that adds the new found dot -- confirmed
      // live: "the first grey dot moves to the right and the golden dot
      // appears left of it" when finding the best network. This is a
      // one-sided anchor (the high end still legitimately widens for a
      // found network worse than anything historically explored, so two
      // such networks don't collide at a shared clamped edge).
      try {
        const par = typeof PAR === "undefined" ? NaN : Number(PAR);
        if (Number.isFinite(par) && par > 0) lo = Math.min(lo, par);
      } catch (err) {}
      if (!(hi > lo)) {
        const pad = Math.max(1, Math.abs(lo) * 0.1);
        return [lo - pad, hi + pad];
      }
      // The axis is ordered by score, so the best visible solution belongs
      // at the beginning of the track. Keep only a little breathing room on
      // the worse-score end; padding the low end would move the optimum away
      // from the start even when its exact score is known.
      // The same 2.5% of the axis as breathing room, in log space (pctFor).
      if (lo > 0) return [lo, hi * Math.pow(hi / lo, 0.025)];
      const pad = (hi - lo) * 0.025;
      return [lo, hi + pad];
    }

    // Travel time on a log scale: equal ratios are equal distances, so the
    // crowded region near PAR spreads out and the long tail of poor networks
    // stays on the chart. Linear only for a non-positive domain.
    function pctFor(value, lo, hi) {
      if (lo > 0 && hi > lo && value > 0) {
        return Math.max(0, Math.min(100, Math.log(value / lo) / Math.log(hi / lo) * 100));
      }
      const span = hi - lo || 1;
      return Math.max(0, Math.min(100, (value - lo) / span * 100));
    }

    // Streak geometry for this render, or null (no streak data, an old
    // measurement, or a chart without width yet). at(score) gives a dot's head
    // opacity and tail columns, cut off at PAR.
    function streakSetup(space, lo, hi, count) {
      try {
        if (!space || typeof ChartStreaks === "undefined" || typeof CHART_DOT_ERROR === "undefined") return null;
        const version = typeof PAR_SCORING_VERSION === "undefined" ? null : PAR_SCORING_VERSION;
        const err = ChartStreaks.errorFor(CHART_DOT_ERROR, space.mapKey, version);
        const width = knownHost.clientWidth;
        const par = typeof PAR === "undefined" ? NaN : Number(PAR);
        if (!err || !(width > 0) || !(lo > 0) || !(hi > lo) || !(par > 0)) return null;
        const css = typeof getComputedStyle === "function" ? getComputedStyle(axis) : null;
        const fg = ChartStreaks.parseColour(css && css.getPropertyValue("--muted"), [161, 166, 156]);
        const bg = ChartStreaks.parseColour(css && css.getPropertyValue("--panel"), [17, 19, 16]);
        const pxPerLog = width / Math.log(hi / lo);
        const dotPx = knownDotSize(count), dotAlpha = KNOWN_DOT_OPACITY;
        return {
          fg: fg,
          at: function(score) {
            const maxPx = Math.log(score / Math.max(par, lo)) * pxPerLog;
            return ChartStreaks.profile(err, pxPerLog, maxPx, dotPx, dotAlpha, fg, bg);
          }
        };
      } catch (e) { return null; }
    }

    function knownDotSize(count) {
      if (count <= 40) return 7;
      if (count <= 80) return 5;
      if (count <= 160) return 4;
      return 3;
    }

    function announceRecent(key) {
      recentKey = key;
      if (recentTimer !== null) clearTimeout(recentTimer);
      recentTimer = setTimeout(function() {
        recentTimer = null;
        recentKey = null;
        queueRender();
      }, 1800);
    }

    function netKey(net) {
      return net.ordinal || null;
    }

    function clearCurrent() {
      currentKey = null;
      currentNetworkKey = null;
    }

    function segmentsOf(net) {
      return net.segments && typeof net.segments === "object" ? net.segments : {};
    }

    // How different two networks are, 0 (same) to 1 (nothing in common):
    // weighted Jaccard over the stop segments they serve, weighted by buses
    // per hour (maps/index.js's currentNetworkSegments). More buses on the
    // same routes is near; connecting different stops is far.
    function segmentDistance(a, b) {
      let shared = 0, total = 0;
      Object.keys(a).forEach(function(key) {
        const x = a[key] || 0, y = b[key] || 0;
        shared += Math.min(x, y);
        total += Math.max(x, y);
      });
      Object.keys(b).forEach(function(key) {
        if (!(key in a)) total += b[key] || 0;
      });
      return total > 0 ? 1 - shared / total : 0;
    }

    // The y order is an open travelling-salesman path through the networks:
    // neighbours on it are similar, so a valley stays together and a jump
    // between valleys is a long step. Each new network goes where it adds
    // the least length (cheapest insertion) -- the existing order never
    // changes, so nothing the player has seen reshuffles.
    function insertIntoPath(path, key, distance) {
      if (!path.length) return [key];
      let bestAt = 0, bestCost = distance(key, path[0]);
      const endCost = distance(path[path.length - 1], key);
      if (endCost < bestCost) { bestAt = path.length; bestCost = endCost; }
      for (let i = 1; i < path.length; i++) {
        const cost = distance(path[i - 1], key) + distance(key, path[i]) - distance(path[i - 1], path[i]);
        if (cost < bestCost - 1e-12) { bestAt = i; bestCost = cost; }
      }
      return path.slice(0, bestAt).concat([key], path.slice(bestAt));
    }

    // Position of each network along the path, as a 0..1 fraction of its
    // length: the distance travelled, not the rank, so a jump between valleys
    // shows as a visible gap.
    function pathFractions(path, distance) {
      const offsets = [0];
      for (let i = 1; i < path.length; i++) offsets.push(offsets[i - 1] + distance(path[i - 1], path[i]));
      const total = offsets[offsets.length - 1];
      const out = new Map();
      path.forEach(function(key, i) { out.set(key, total > 0 ? offsets[i] / total : 0.5); });
      return out;
    }

    function pathLength(path, distance) {
      let total = 0;
      for (let i = 1; i < path.length; i++) total += distance(path[i - 1], path[i]);
      return total;
    }

    // y uses one universal scale, so a big jump between valleys looks big on
    // every level. When the chart would not fit the space left in its GUI
    // frame, only its height shrinks to fit (heightScale); the width -- the
    // travel-time axis -- and the dot size stay.
    const SIMILARITY_PX_PER_UNIT = 12;
    const KNOWN_DOT_OPACITY = 0.58;   // .solution-axis-known-mark's opacity
    const BAND_TOP_PX = 8;
    const BELOW_BAND_PX = 20;     // gap to the baseline rug + the rug itself
    const BELOW_TRACK_PX = 48;    // caption and the panel's own bottom padding
    const MIN_BAND_PX = 40;
    function heightScale(band, available) {
      return band > 0 && available < band ? Math.max(0, available) / band : 1;
    }
    // Space for the dot band: from the chart's top to the bottom of its frame
    // (the desktop HUD box is capped at the viewport; elsewhere the viewport).
    // Window px per chart px: the HUD may be CSS-zoomed (--gui-scale,
    // maps/layout-shell.js), and rects are in window px.
    function trackZoom(rect) {
      return trackEl.offsetWidth > 0 && rect.width > 0 ? rect.width / trackEl.offsetWidth : 1;
    }
    function availableBandPx() {
      if (!trackEl.offsetWidth) return Infinity;   // hidden: no layout to fit yet
      const rect = trackEl.getBoundingClientRect();
      const frame = trackEl.closest ? trackEl.closest("#layoutTopHud") : null;
      const frameTop = frame ? frame.getBoundingClientRect().top : 0;
      const frameBottom = (window.innerHeight || 0) - frameTop;   // the HUD is inset equally top and bottom
      return Math.max(MIN_BAND_PX, (frameBottom - rect.top) / trackZoom(rect) - BAND_TOP_PX - BELOW_BAND_PX - BELOW_TRACK_PX);
    }

    function renderAxis() {
      renderQueued = false;
      const nextLevelKey = currentLevelKey();
      if (nextLevelKey !== levelKey) {
        levelKey = nextLevelKey;
        selectedKey = null;
        hoverKey = null;
        recentKey = null;
        clearCurrent();
        previousCount = 0;
        similarityPath = [];
        if (recentTimer !== null) {
          clearTimeout(recentTimer);
          recentTimer = null;
        }
      }

      const nets = tried.list();
      if (!nets.length) {
        previousCount = 0;
        recentKey = null;
        clearCurrent();
        if (recentTimer !== null) {
          clearTimeout(recentTimer);
          recentTimer = null;
        }
      } else if (nets.length > previousCount) {
        // The newly tried network is the one with the highest ordinal,
        // wherever its score placed it in the best-first order.
        let newest = null;
        nets.forEach(function(net) {
          if (newest === null || Number(net.ordinal) > Number(newest.ordinal)) newest = net;
        });
        currentKey = netKey(newest);
        currentNetworkKey = liveNetworkKey();
        announceRecent(currentKey);
      } else {
        // No new network was added -- but the player may have re-created
        // one already tried. Mark that one current, without the "just found"
        // pulse an actually-new network gets.
        const liveKey = liveNetworkKey();
        if (liveKey && liveKey !== currentNetworkKey) {
          const matchIndex = matchExistingIndex(nets, liveKey);
          if (matchIndex >= 0) {
            currentKey = netKey(nets[matchIndex]);
            currentNetworkKey = liveKey;
          }
        }
      }
      previousCount = nets.length;

      if (currentKey !== null) {
        const liveKey = liveNetworkKey();
        if (!liveKey || liveKey !== currentNetworkKey) clearCurrent();
      }

      const keys = nets.map(netKey);
      function indexOfKey(key) {
        const index = key === null ? -1 : keys.indexOf(key);
        return index >= 0 ? index : null;
      }
      const selectedIndex = indexOfKey(selectedKey);
      if (selectedIndex === null) selectedKey = null;
      const hoverIndex = indexOfKey(hoverKey);
      if (hoverIndex === null) hoverKey = null;
      const recentIndex = indexOfKey(recentKey);
      if (recentIndex === null) recentKey = null;
      const currentIndex = indexOfKey(currentKey);
      if (currentIndex === null) clearCurrent();

      const scores = nets.map(scoreOf);
      const validScores = scores.filter(function(value) { return value !== null; });
      const space = solverSpace();
      const dist = space ? null : solverDistribution();
      let solverSlots = space ? space.map(function(net) { return { value: net.score, solver: true, key: net.key, uncertain: net.uncertain }; })
                              : buildSolverSlots(dist);
      if (!solverSlots.length) solverSlots = fallbackSlots(validScores);

      // The dim solver dots are the master geometry. A found network promotes
      // a dot from its own score's histogram bin, or gets a new dot at its
      // true score when the axis has none for it; assignment is performed in
      // numeric score order so a later-discovered better network can never
      // appear to the right of a worse one.
      // With the map's solver networks every dot sits at its true score.
      const foundSlots = space ? fallbackSlots(validScores) : assignFoundToSlots(validScores, solverSlots);
      // Domain must cover BOTH sets, not just the solver dots: a level whose
      // stale historical histogram has very few non-empty bins (see
      // assignFoundToSlots) can otherwise leave a real found score outside
      // the solver-only range, where pctFor's clamp would collapse it onto
      // the same 0%/100% edge as any other out-of-range score.
      const domain = axisDomain(solverSlots.concat(foundSlots));
      const lo = domain[0], hi = domain[1];
      // The two ends of the axis: exactly the domain the dots are placed on
      // (pctFor), so a dot at the right end is at the right label's score
      // (review of #454: the slowest network's time misplaced the scale when
      // the domain is padded).
      // Shown as the score's percentage (owner, 2026-12-22: percentages on
      // the chart, no minutes).
      loEl.textContent = Number.isFinite(lo) && lo > 0 && axisPercent(lo) ? axisPercent(lo) + " \u00b7 better" : "better";
      hiEl.textContent = Number.isFinite(hi) && hi > 0 && axisPercent(hi) ? "worse \u00b7 " + axisPercent(hi) : "worse";
      axis.style.setProperty("--solution-known-size", knownDotSize(solverSlots.length) + "px");

      // Similarity path: the map's solver networks in their stored order, with
      // the player's networks inserted where each fits best (insertIntoPath).
      const segmentsByKey = new Map();
      if (space) space.forEach(function(net) { segmentsByKey.set(net.key, net.segments); });
      nets.forEach(function(net) { segmentsByKey.set(netKey(net), segmentsOf(net)); });
      const distance = function(a, b) { return segmentDistance(segmentsByKey.get(a) || {}, segmentsByKey.get(b) || {}); };
      similarityPath = similarityPath.filter(function(key) { return segmentsByKey.has(key); });
      if (space && (!similarityPath.length || similarityPath.indexOf(space[0].key) < 0)) {
        const players = similarityPath;
        similarityPath = space.map(function(net) { return net.key; });
        players.forEach(function(key) { similarityPath = insertIntoPath(similarityPath, key, distance); });
      }
      nets.slice().sort(function(a, b) { return Number(a.ordinal) - Number(b.ordinal); })
        .forEach(function(net) {
          const key = netKey(net);
          if (key !== null && similarityPath.indexOf(key) < 0) similarityPath = insertIntoPath(similarityPath, key, distance);
        });
      const fractions = pathFractions(similarityPath, distance);
      const naturalBand = pathLength(similarityPath, distance) * SIMILARITY_PX_PER_UNIT;
      let band = naturalBand * heightScale(naturalBand, availableBandPx());
      const applyBand = function() {
        const baseline = BAND_TOP_PX + band + 14;
        trackEl.style.setProperty("--solution-baseline", baseline.toFixed(1) + "px");
        trackEl.style.setProperty("--solution-track-h", (baseline + 6).toFixed(1) + "px");
      };
      knownHost.innerHTML = "";
      foundHost.innerHTML = "";
      applyBand();
      // The estimate above uses fixed allowances for what sits below the
      // chart; with display scaling they can be a pixel or two short, which
      // brings up the panel's scrollbar. Measure the real overflow and take
      // exactly that off the chart (never below MIN_BAND_PX unless natural).
      const panel = trackEl.closest ? trackEl.closest("#layoutLeftPanel") : null;
      const overflow = panel ? panel.scrollHeight - panel.clientHeight : 0;
      if (overflow > 0 && band > 0) {
        band = Math.max(Math.min(band, MIN_BAND_PX), band - overflow - 1);
        applyBand();
      }
      markPoints = [];

      // A found network that is one of the map's solver networks (same
      // segments, same score) is one solution, not two.
      let coinciding = 0;
      if (space) {
        nets.forEach(function(net, index) {
          if (scores[index] === null) return;
          const own = segmentsByKey.get(netKey(net)) || {};
          if (space.some(function(net) { return Math.abs(net.score - scores[index]) <= 1e-6 && segmentDistance(net.segments, own) === 0; }))
            coinciding++;
        });
      }
      const solverCount = space ? space.length + validScores.length - coinciding
                                : axisSolutionCount(dist, solverSlots, foundSlots);
      totalEl.textContent = solverCount + (solverCount === 1 ? " solution" : " solutions");

      knownHost.innerHTML = "";
      const knownFragment = document.createDocumentFragment();
      const streaks = streakSetup(space, lo, hi, solverSlots.length);
      solverSlots.forEach(function(slot) {
        const mark = document.createElement("span");
        mark.className = "solution-axis-known-mark";
        const left = pctFor(slot.value, lo, hi).toFixed(3) + "%";
        mark.style.left = left;
        // Solver networks of the map have a place on the similarity path;
        // histogram dots know only their score and stay on the baseline.
        const top = slot.key && fractions.has(slot.key) ? (BAND_TOP_PX + fractions.get(slot.key) * band).toFixed(1) + "px" : null;
        if (top) mark.style.top = top;
        const streak = slot.uncertain && streaks ? streaks.at(slot.value) : null;
        if (streak) {
          mark.classList.add("streak-head");
          mark.style.opacity = streak.headAlpha.toFixed(3);
          if (streak.tail.length) {
            const tail = document.createElement("span");
            tail.className = "solution-axis-known-streak";
            tail.style.left = left;
            if (top) tail.style.top = top;
            tail.style.width = streak.tail.length + "px";
            tail.style.background = ChartStreaks.gradient(streak.tail, streaks.fg);
            knownFragment.appendChild(tail);
          }
        }
        knownFragment.appendChild(mark);
      });
      knownHost.appendChild(knownFragment);

      foundHost.innerHTML = "";
      let validFoundIndex = 0;
      nets.forEach(function(net, index) {
        const value = scores[index];
        if (value === null) return;
        const slot = foundSlots[validFoundIndex++];
        const mark = document.createElement("span");
        mark.className = "solution-axis-mark";
        const pct = pctFor(slot.value, lo, hi);
        const key = netKey(net);
        // Which network this dot is (the browser checks read it).
        mark.dataset.ordinal = key;
        const fraction = fractions.has(key) ? fractions.get(key) : 0.5;
        const top = BAND_TOP_PX + fraction * band;
        mark.style.left = pct.toFixed(3) + "%";
        mark.style.top = top.toFixed(1) + "px";
        markPoints.push({ key: key, pct: pct, top: top });
        if (currentIndex === index) mark.classList.add("current");
        if (hoverIndex === index || selectedIndex === index) mark.classList.add("active");
        if (recentIndex === index) mark.classList.add("recent");
        foundHost.appendChild(mark);
      });

      const focusIndex = hoverIndex !== null ? hoverIndex :
        (selectedIndex !== null ? selectedIndex : recentIndex);
      if (focusIndex !== null && scores[focusIndex] !== null) {
        // "#N" is the network's permanent creation-order number (maps/
        // index.js's solutionOrdinalCounterByLevel), NOT focusIndex+1 -- the
        // list is best-first, so a network's own position in it shifts
        // whenever a better network is tried.
        const ordinal = nets[focusIndex].ordinal;
        captionEl.textContent = "#" + (ordinal || (focusIndex + 1)) + "   " + (axisPercent(scores[focusIndex]) || "");
      } else {
        captionEl.textContent = "";
      }
      // The miniature of the dot under the pointer, or of the selected one.
      const popIndex = hoverIndex !== null ? hoverIndex : selectedIndex;
      showPopover(popIndex === null ? null : netKey(nets[popIndex]));
    }

    // A travel time as the score's percentage (scorePercentText: 100% only
    // for a match, else floored), or "" with no planner's best yet.
    function axisPercent(minutes) {
      const par = typeof PAR === "undefined" ? NaN : Number(PAR);
      if (!(par > 0 && minutes > 0) || typeof scorePercentText !== "function") return "";
      return scorePercentText(par, minutes);
    }

    function showPopover(key) {
      const point = key !== null && markPoints.find(function(p) { return p.key === key; });
      if (!point) {
        popover.hidden = true;
        popover.innerHTML = "";
        popoverKey = null;
        restoreKey = null;
        return;
      }
      const selected = key === selectedKey ? key : null;
      // Shown before the miniature is built: its drawn size sets the lane gap.
      popover.hidden = false;
      // A tried network never changes, so its miniature is built once per showing.
      if (key !== popoverKey || selected !== restoreKey) {
        popover.innerHTML = "";
        tried.miniature(key, popover);
        if (selected !== null) popover.appendChild(restoreBtn);
        popoverKey = key;
        restoreKey = selected;
      }
      syncRestoreButton();
      const rect = trackEl.getBoundingClientRect();
      const x = rect.left + rect.width * point.pct / 100, y = rect.top + point.top * trackZoom(rect);
      const w = popover.offsetWidth || 140, h = popover.offsetHeight || 100;
      const vw = window.innerWidth || 0;
      popover.style.left = Math.max(4, Math.min(vw - w - 4, x - w / 2)).toFixed(0) + "px";
      popover.style.top = (y - h - 10 >= 4 ? y - h - 10 : y + 12).toFixed(0) + "px";
    }

    // Restore's state, in its label and title: what a press will do, or why
    // it cannot now (the same guards as undo: maps/route-undo.js).
    function syncRestoreButton() {
      if (restoreKey === null) return;
      const net = tried.list().find(function(n) { return n.ordinal === restoreKey; });
      if (!net) return;
      const name = "network #" + net.ordinal;
      let text = "Restore", title = "Restore " + name + " as one edit. Undo takes it back.";
      const reason = window.GoodServiceUndo && window.GoodServiceUndo.blockedReason ? window.GoodServiceUndo.blockedReason() : null;
      let disabled = true;
      if (!net.restorable) title = "This network was saved without its route shapes, so it cannot be restored.";
      else if (typeof window.triedNetworkOnMap === "function" ? window.triedNetworkOnMap(net.ordinal) : liveNetworkKey() === net.signature) title = "This is the network on the map.";
      else if (reason) title = "Restore \u2014 " + reason;
      else disabled = false;
      if (restoreBtn.textContent !== text) restoreBtn.textContent = text;
      if (restoreBtn.disabled !== disabled) restoreBtn.disabled = disabled;
      if (restoreBtn.title !== title) { restoreBtn.title = title; restoreBtn.setAttribute("aria-label", title); }
    }
    // Drawing starts, drags and checks finish without a redraw of the chart.
    if (typeof setInterval === "function") setInterval(function() { if (!popover.hidden) syncRestoreButton(); }, 250);

    // The found dot nearest to a pointer position, within reach px.
    function markNear(event, reach) {
      const rect = trackEl.getBoundingClientRect(), z = trackZoom(rect);
      let best = null, bestD = reach;
      markPoints.forEach(function(p) {
        const d = Math.hypot(rect.left + rect.width * p.pct / 100 - event.clientX, rect.top + p.top * z - event.clientY);
        if (d <= bestD) { best = p.key; bestD = d; }
      });
      return best;
    }

    function queueRender() {
      if (renderQueued) return;
      renderQueued = true;
      requestAnimationFrame(renderAxis);
    }

    // Mouse: hovering a dot shows its miniature. Touch has no hover, so a tap
    // selects the nearest dot (a finger-sized reach) and keeps its miniature
    // up until the next tap; tapping empty space clears it.
    trackEl.addEventListener("pointermove", function(event) {
      if (event.pointerType !== "mouse") return;
      const key = markNear(event, 10);
      trackEl.style.cursor = key === null ? "" : "pointer";
      if (key !== hoverKey) { hoverKey = key; queueRender(); }
    });
    trackEl.addEventListener("pointerleave", function() {
      if (hoverKey !== null) { hoverKey = null; queueRender(); }
    });
    trackEl.addEventListener("click", function(event) {
      const key = markNear(event, event.pointerType === "mouse" ? 10 : 22);
      selectedKey = key !== null && key !== selectedKey ? key : null;
      queueRender();
    });

    // Keep the subtle current marker in sync even when an edit changes the
    // live network without adding a new tried network (for example while an
    // allocation is being adjusted). maps/index.js has already wrapped this
    // function by the time this deferred initializer runs, so preserve that
    // behavior and only queue the visual refresh afterwards.
    if (typeof renderControls === "function") {
      const originalRenderControlsForAxis = renderControls;
      // renderControls() (already wrapped async by maps/index.js by this
      // point -- see its own comment) must be awaited before queueing the
      // axis refresh, or queueRender() runs against whatever DOM state
      // existed the instant this wrapper started (typically the pending
      // "..." score, nothing new tried yet) instead of the network this
      // render actually resolved to.
      renderControls = async function() {
        const result = await originalRenderControlsForAxis.apply(this, arguments);
        queueRender();
        return result;
      };
    }

    // The height cap depends on the window and on where the chart sits.
    window.addEventListener("resize", queueRender);
    if (typeof ResizeObserver === "function") {
      let lastWidth = -1;
      new ResizeObserver(function() {
        if (trackEl.offsetWidth !== lastWidth) { lastWidth = trackEl.offsetWidth; queueRender(); }
      }).observe(trackEl);
    }

    tried.onChange(queueRender);
    queueRender();
  }
})();
