/* Certified map catalogue. Keep this file data-light: paths only. */
const MAP_LIBRARY = [
  ["maps/level1/map-1003.js", "maps/level1/map-1004.js", "maps/level1/map-1005.js", "maps/level1/map-1006.js"],
  ["maps/level2/map-2001.js", "maps/level2/map-2002.js", "maps/level2/map-2003.js", "maps/level2/map-2004.js", "maps/level2/map-2005.js"],
  ["maps/level3/map-3001.js", "maps/level3/map-3002.js", "maps/level3/map-3003.js", "maps/level3/map-3004.js", "maps/level3/map-3005.js"],
  ["maps/level4/map-4002.js", "maps/level4/map-4003.js", "maps/level4/map-4004.js"],
  ["maps/level5/map-5002.js", "maps/level5/map-5003.js"],
];

// The web demo (maps/demo.js) ships only its own maps: the others are left
// out of the catalogue, and a bus tier without any stays empty.
if (typeof DEMO_BUILD !== "undefined" && DEMO_BUILD) MAP_LIBRARY.forEach(function(files, i) {
  MAP_LIBRARY[i] = files.filter(function(f) { return DEMO_MAPS.indexOf(f.match(/map-(\d+)\.js$/)[1]) >= 0; });
});
const LEVEL_POOLS = MAP_LIBRARY.map(function(){ return []; });

function registerGameMap(levelIndex, levelSpec) {
  if (!Number.isInteger(levelIndex) || !LEVEL_POOLS[levelIndex])
    throw new Error("Invalid map level index: " + levelIndex);
  // Each map file registers itself while its own <script> runs, so its
  // four-digit global ID (map-4001.js -> "4001") comes from that file name;
  // shown next to the level name in debug mode.
  const script = typeof document !== "undefined" ? document.currentScript : null;
  const idMatch = script && /map-(\d{4})\.js/.exec(script.getAttribute("src") || "");
  if (idMatch && levelSpec.mapId === undefined) levelSpec.mapId = idMatch[1];
  // Visual climate travels with the existing terrain object on level changes.
  if (levelSpec.cityTiles) levelSpec.cityTiles.climate = levelSpec.climate || 'temperate';
  if (typeof mapSkillAnnotationForLevel === "function") {
    const annotation = mapSkillAnnotationForLevel(levelSpec);
    if (annotation) levelSpec.skillAnnotation = annotation;
  }
  LEVEL_POOLS[levelIndex].push(levelSpec);
}

// Free-play maps (docs/FREE_PLAY.md) register here, apart from the certified
// course: they carry no PAR. Stage 1 reaches one only from a developer URL,
// ?free=<map id>, which loads maps/free/map-<id>.js and plays it in place
// of the course (game: freePlaySpec, loadLevel).
const FREE_MAPS = [];
// The free-play maps, smallest first, and what opens each (docs/FREE_PLAY.md,
// section 6, owner): passing course level `afterLevel` (1-based), or getting
// ahead of the planner on the map before.
const FREE_MAP_LIBRARY = [
  { id: "5501", tiles: 72, buses: 5, afterLevel: 3 },
  { id: "9501", tiles: 96, buses: 9, afterLevel: 4 },
  { id: "16501", tiles: 128, buses: 16, afterLevel: 5 },
];
// The web demo has no free play: its course stops before any free map opens,
// and it ships none (tools/stage-demo.cjs; review of #463).
if (typeof DEMO_BUILD !== "undefined" && DEMO_BUILD) FREE_MAP_LIBRARY.length = 0;
function registerFreeMap(spec) {
  if (!spec || spec.mode !== "free") throw new Error("registerFreeMap: a free-play map needs mode \"free\"");
  if (spec.parWitness) throw new Error("registerFreeMap: a free-play map carries no PAR witness");
  if (spec.cityTiles) spec.cityTiles.climate = spec.climate || 'temperate';
  FREE_MAPS.push(spec);
}
function freePlayMapRequested() {
  if (typeof DEMO_BUILD !== "undefined" && DEMO_BUILD) return null;
  try { const m = /(?:^|[?&])free=(\d{4,5})(?:&|$)/.exec(location.search); return m ? m[1] : null; } catch (err) { return null; }
}

// Bump when publishing map payloads, including starting-traffic snapshots.
const MAP_ASSET_VERSION = 'merge-20261227c';
// The game plays the course (owner, 2026-11-23: levels are ordered map lists,
// played in turn): every map is loaded, in catalogue order, and
// maps/course.js then puts them in course order. Level 1 starts on map 1004,
// whose first natural loop already matches the planner's best: a first level
// "impossible not to beat" (Railbound; docs/research/TUTORIAL_RESEARCH.md).
//
// For tools only, ?tiers=1 loads one map per bus tier, picked as before the
// course: the art, map-data and bake tools address maps by tier and by the
// order of Math.random calls (tools/map-bake.cjs). The game never sets it.
MAP_LIBRARY.forEach(function(mapFiles, levelIndex) {
  if (!mapFiles.length && typeof DEMO_BUILD !== "undefined" && DEMO_BUILD) return;
  if (!mapFiles.length) throw new Error("No maps registered for level " + (levelIndex + 1));
  // Free play loads one course map per level, as tier mode does: the
  // course's other maps are not played.
  if (tierModeRequested() || freePlayMapRequested()) {
    const src = firstRunMapFile(levelIndex, mapFiles) || mapFiles[Math.floor(Math.random() * mapFiles.length)];
    document.write('<script src="' + src + '?v=' + MAP_ASSET_VERSION + '"><\/script>');
    return;
  }
  // Of a place with stand-ins only this run's map is loaded, and a map not
  // in the course yet is not (maps/course-pool.js).
  mapFiles.forEach(function(src) {
    if (typeof GoodServiceCoursePool !== "undefined" && !GoodServiceCoursePool.loads(src.match(/map-(\d+)\.js$/)[1])) return;
    document.write('<script src="' + src + '?v=' + MAP_ASSET_VERSION + '"><\/script>');
  });
});
if (freePlayMapRequested()) document.write('<script src="maps/free/map-' + freePlayMapRequested() + '.js?v=' + MAP_ASSET_VERSION + '"><\/script>');
else if (!tierModeRequested()) document.write('<script src="maps/course.js?v=pace-20261230a"><\/script><script src="maps/course-pace.js?v=pace-20261230b"><\/script>');
// Tier mode's first run opens Level 1 on map 1004, the course's first map
// until 2026-12-29 (now 1005): the tools' checks of the tips are written on it.
function firstRunMapFile(levelIndex, mapFiles) {
  if (levelIndex !== 0) return null;
  let tips = true;
  try {
    tips = /(?:^|[?&])tutorial=1(?:&|$)/.test(location.search) || !localStorage.getItem("goodService.tutorial.v1");
  } catch (err) {}
  return tips ? mapFiles.find(function(f) { return /map-1004\.js$/.test(f); }) || null : null;
}
function tierModeRequested() {
  // The web demo always plays its own course (maps/demo.js; review of #422).
  if (typeof DEMO_BUILD !== "undefined" && DEMO_BUILD) return false;
  try { return /(?:^|[?&])tiers=1(?:&|$)/.test(location.search); } catch (err) { return false; }
}
document.write('<script src="maps/bus-visual-experiments.js?v=keys-boardpan-20261230a"><\/script>');
document.write('<script src="maps/bus-follow.js?v=keys-boardpan-20261230a"><\/script>');
document.write('<script src="maps/colour-blind.js?v=merge-20261202a"><\/script>');
document.write('<script src="maps/route-undo.js?v=redo-20261230a"><\/script>');
document.write('<script src="maps/lesson-traps.js?v=loops23-20261224b"><\/script>');
document.write('<script src="maps/lesson-debrief.js?v=lessons-20261208a"><\/script>');
document.write('<script src="maps/hint-ladder.js?v=pace-20261230b"><\/script>');
document.write('<script src="maps/rule-checks-lib.js?v=rules-20261207a"><\/script>');
document.write('<script src="maps/rule-checks.js?v=rules-20261207a"><\/script>');
document.write('<script src="maps/route-notes.js?v=tipsoff-20261218a"><\/script>');
document.write('<script src="maps/rag-phrases.js?v=rags-20261230rialto"><\/script>');
document.write('<script src="maps/theme-tunes.js?v=themes-20261229first"><\/script>');
document.write('<script src="maps/crowd-recordings.js?v=crowd-20261214b"><\/script>');
document.write('<script src="maps/game-audio.js?v=audio-20261230rialto"><\/script>');
document.write('<script src="maps/citaro-bus-data.js?v=arms-20261022a"><\/script>');
document.write('<script src="maps/vehicle-outlines.js?v=20261227a"><\/script>');
// Where planted trees stand at the kerb, for the cars (tools/kerb-trees.cjs).
document.write('<script src="maps/kerb-trees.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/map-bake-data.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/map-bake.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/vehicle-shadows.js?v=edge-20261227a"><\/script>');
document.write('<script src="maps/citaro-bus-tints.js?v=tints-20261108a"><\/script>');
document.write('<script src="maps/citaro-bus.js?v=oneview-20261223a"><\/script>');
document.write('<script src="maps/city-native-assets.js?v=scale-20261226a"><\/script>');
document.write('<script src="maps/city-entrance-assets.js?v=props-20261022b"><\/script>');
document.write('<script src="maps/city-whole-building-assets.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-climate.js?v=wide-20261214d"><\/script>');
document.write('<script src="maps/city-surface-policy.js?v=city-20261020a"><\/script>');
document.write('<script src="maps/city-building-calibration.js?v=roofs-20261201a"><\/script>');
document.write('<script src="maps/city-building-views.js?v=scale-20261226a"><\/script>');
document.write('<script src="maps/city-building-areas.js?v=roofs-20261201a"><\/script>');
document.write('<script src="maps/city-scenery.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-prop-views.js?v=stop-20261214c"><\/script>');
document.write('<script src="maps/city-building-roofs.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-building-facades.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-textures.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-traffic-signals.js?v=mast-20261223a"><\/script>');
document.write('<script src="maps/city-lot-details.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-street-art.js?v=bends-20261223a"><\/script>');
document.write('<script src="maps/city-ground-wear.js?v=wear-20261214a"><\/script>');
document.write('<script src="maps/city-building-access.js?v=housing-20261201a"><\/script>');
document.write('<script src="maps/city-driveways.js?v=order-20261230a"><\/script>');
document.write('<script src="maps/city-wide-pavements.js?v=wide-20261214d"><\/script>');
document.write('<script src="maps/city-lot-fences.js?v=light-20261209b"><\/script>');
document.write('<script src="maps/city-light.js?v=mast-20261223a"><\/script>');

window.addEventListener("load", function() {
  const svg = document.getElementById("map");
  if (!svg) return;

  // Traffic/collision physics lives in game_with_real_city-8.html.  Do not
  // wrap blockingDistanceAhead here: D1's two inline service berths and the
  // junction/give-way precedence logic depend on the core function seeing its
  // full argument/state set.

  const routeStyle = document.createElement("style");
  routeStyle.textContent =
    ".route-line{stroke-linecap:round;stroke-linejoin:round;}" +
    ".clock-badge{z-index:30!important;}" +
    ".solution-history-card{position:relative;background:#0E1A24;border:1px solid var(--border);border-radius:6px;padding:2px;}" +
    ".solution-history-card svg{display:block;width:62px;height:35px;}" +
    "#timetableContent{font-family:var(--mono);font-size:12px;}" +
    ".tt-route{margin:0 0 14px;}" +
    ".tt-route-head{font-weight:700;margin:12px 0 6px;display:flex;align-items:center;gap:8px;}" +
    ".tt-roundel{flex:0 0 22px;width:22px;height:22px;}" +
    ".tt-roundel svg{display:block;width:100%;height:100%;}" +
    ".tt-roundel text{fill:var(--bg);font-family:var(--display);font-weight:700;letter-spacing:0;font-variant-numeric:tabular-nums;}" +
    ".tt-buses{color:var(--muted);font-weight:400;}" +
    ".tt-scroll{overflow-x:auto;position:relative;}" +
    // The buses on the timetable (owner, 2026-12-25): a dot where each bus is,
    // a ring where the timetable puts it, behind the minutes, in a layer of
    // their own so no column widens. Over the row lines (owner, 2026-12-26):
    // the table makes no layer of its own, so its lines are drawn under the
    // marks, and only the minutes (.tt-min) are lifted above them.
    ".tt-marks{position:absolute;left:0;top:0;width:0;height:0;z-index:0;pointer-events:none;}" +
    ".tt-min{position:relative;z-index:1;}" +
    ".tt-mark{position:absolute;left:0;top:0;box-sizing:border-box;border-radius:50%;}" +
    ".tt-mark-ring{width:26px;height:26px;margin:-13px 0 0 -13px;border:2px solid;}" +
    ".tt-mark-dot{width:20px;height:20px;margin:-10px 0 0 -10px;}" +
    ".tt-key-dot,.tt-key-ring{display:inline-block;width:8px;height:8px;border-radius:50%;margin:0 3px 0 6px;vertical-align:0;}" +
    ".tt-key-dot{background:var(--muted);}.tt-key-ring{border:1.5px solid var(--muted);box-sizing:border-box;}" +
    ".tt-table{border-collapse:collapse;white-space:nowrap;width:max-content;min-width:100%;}" +
    ".tt-table th,.tt-table td{padding:3px 6px;border-bottom:1px solid var(--border);text-align:center;}" +
    ".tt-table th:first-child,.tt-table td:first-child{text-align:left;position:sticky;left:0;background:var(--panel);}" +
    ".tt-arrival-row td{color:var(--muted);border-bottom:0;}" +
    // The second part: a little air and a hairline, not a new table.
    // (!important: maps/ui-skin.css sets the cells' padding and rule colour.)
    ".tt-table .tt-part+.tt-part tr:first-child td{padding-top:16px!important;border-top:1px solid var(--border)!important;}" +
    ".tt-note{color:var(--muted);font-size:12px;line-height:1.45;margin:3px 0 0;}" +
    ".tt-improving{color:var(--accent,var(--text));}";
  document.head.appendChild(routeStyle);

  // The networks the player has tried on each level, best first. The "Your
  // networks" panel (maps/your-networks.js) lists them, each with its
  // miniature and Restore, through window.GoodServiceTriedNetworks below.
  const solutionHistoryByLevel = {};
  // Tried networks are kept best-first (see rememberCurrentSolution's sorted
  // insert), but their "#N" numbering (the solution axis caption -- see
  // maps/bus-visual-experiments.js's renderAxis) must stay pinned to the
  // order each network was actually FIRST tried, not to display position --
  // otherwise every later network shifts every earlier one's number, and
  // the very first network ever tried keeps getting renumbered upward
  // forever instead of staying "#1". Each entry gets its ordinal once, at
  // creation, from this per-level counter; nothing else may renumber it.
  const solutionOrdinalCounterByLevel = {};

  const odBtn = document.getElementById("odBtn");
  const timetableBtn = document.createElement("button");
  timetableBtn.className = "icon-btn";
  timetableBtn.id = "timetableBtn";
  timetableBtn.setAttribute("aria-label", "Detailed timetables");
  timetableBtn.title = "Detailed timetables (T)";
  timetableBtn.textContent = "▦";
  if (odBtn) odBtn.insertAdjacentElement("afterend", timetableBtn);

  const odPanel = document.getElementById("odPanel");
  const timetablePanel = document.createElement("div");
  timetablePanel.id = "timetablePanel";
  timetablePanel.className = "info-panel hidden";
  timetablePanel.innerHTML = '<p class="card-title">Timetables<button class="action-btn" id="closeTimetableBtn" style="padding:2px 8px;">Close</button></p><div id="timetableContent"></div>';
  if (odPanel) odPanel.insertAdjacentElement("afterend", timetablePanel);

  // Stop and place names come from the game's compactDisplayIds (Main, M1...).

  function drawPlaceLabels(svgEl) {
    svgEl.querySelectorAll(".place-centre-label").forEach(function(el) { el.remove(); });
    const ids = compactDisplayIds();
    Object.keys(GRAPH.places || {}).forEach(function(place) {
      const stops = GRAPH.places[place] || [];
      const rects = stops.map(function(stop) { return stopFootprintRect(stop); }).filter(Boolean);
      if (!rects.length) return;
      const cx = rects.reduce(function(sum, r) { return sum + r.cx; }, 0) / rects.length;
      const cy = rects.reduce(function(sum, r) { return sum + r.cy; }, 0) / rects.length;
      const overlapBounds = stops.map(function(stop) {
        const corners = stopFootprintCells(stop).reduce(function(all, cell) {
          return all.concat(cellCorners(cell[0], cell[1]));
        }, []);
        if (!corners.length) return null;
        const xs = corners.map(function(p) { return p.x; });
        const ys = corners.map(function(p) { return p.y; });
        return {
          minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs),
          minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys)
        };
      }).filter(function(r) {
        return r && cx >= r.minX && cx <= r.maxX && cy >= r.minY && cy <= r.maxY;
      });
      const labelY = overlapBounds.length
        ? Math.max.apply(null, overlapBounds.map(function(r) { return r.maxY; })) + 4
        : cy;
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.setAttribute("class", "node-sublabel place-centre-label");
      label.setAttribute("x", cx.toFixed(1));
      label.setAttribute("y", labelY.toFixed(1));
      label.setAttribute("dominant-baseline", "central");
      // As a style: the .node-sublabel rule's muted fill outranks a fill
      // attribute, and a place's name belongs in the colour of its stops.
      label.style.fill = PLACE_COLORS[place] || "#EAF2F5";
      label.setAttribute("font-weight", "700");
      label.setAttribute("stroke", "#0E1A24");
      label.setAttribute("stroke-width", "0.8");
      label.setAttribute("paint-order", "stroke");
      label.setAttribute("pointer-events", "none");
      label.textContent = ids.names[place] || ids.places[place] || place;
      label.dataset.place = place;  // its departure board (maps/timetable-overlay.js)
      svgEl.appendChild(label);
    });
  }

  // Map text is sized only by `font-size: var(--map-text-user-size, 9px)
  // !important`, set on the root SVG (syncMapTextScreenSize). Reading it there
  // avoids forcing a style recalc of the half-built map once per stop.
  function mapTextFontSize(txt) {
    const svg = txt.ownerSVGElement;
    if (svg && txt.isConnected && ["map", "mapDynamic", "mapDynamicTop", "mapLabels"].includes(svg.id)) {
      const size = parseFloat(svg.style.getPropertyValue("--map-text-user-size"));
      return size > 0 ? size : 9;
    }
    return parseFloat(getComputedStyle(txt).fontSize);
  }

  // Developer labels (TGT over LRD) below an anchor stop, one column per
  // running route there (the anchor badges they sat under are gone).
  function fitLayoverLabels(root, nodeId) {
    const devLabels = Array.from(root.querySelectorAll(".dwell-next-slot"));
    if (!devLabels.length) return;
    const fontSize = mapTextFontSize(devLabels[0]) || 6;
    const firstY = Math.min.apply(null, devLabels.map(function(el) { return parseFloat(el.getAttribute("y")) || 0; })) + fontSize * 0.5;
    const activeAtNode = routes.filter(function(r) {
      return r.buses > 0 && (r.route.displayAnchor1 === nodeId || r.route.displayAnchor2 === nodeId);
    });
    const lineSpacing = fontSize * 1.15;
    const columnSpacing = fontSize * 3.75;
    const startX = -((activeAtNode.length - 1) * columnSpacing) / 2;
    activeAtNode.forEach(function(r, i) {
      const x = startX + i * columnSpacing;
      [["anchorTarget-", 0], ["anchorLrd-", 1]].forEach(function(spec) {
        const el = root.querySelector("#" + spec[0] + nodeId + "-" + r.id);
        if (!el) return;
        el.setAttribute("x", x.toFixed(2));
        el.setAttribute("y", (firstY + spec[1] * lineSpacing).toFixed(2));
        el.style.transform = "none";
      });
    });
  }

  // The OD panel's load map (owner, 2026-12-25; bucket list 15): the network
  // drawn small, each stretch between two stops as wide as the square of its
  // load against the most seats any route has (the differences stand out at a
  // glance), each route's seats as a faint casing behind it. Routes on one
  // road get lanes a full line apart, from offsetAllRoutePoints as in the
  // Solution space miniatures, so lines never overlap (casings may); a stop
  // is a small gap across its line. Loads are the hourly ones the occupancy
  // gauge reads, keyed by edge index on the SCORED route (a re-anchored copy
  // of r.route under the same id), so its edges are walked, not r.route's.
  const OD_LOAD_WIDEST = 9, OD_LOAD_THINNEST = 1.2, OD_LOAD_TALLEST = 360;
  function odLoadWidth(load, mostSeats) {
    // An overloaded stretch (more passengers an hour than the most seats)
    // is drawn at the widest, never wider: the key says by how much
    // (review of #563).
    const share = mostSeats > 0 ? Math.min(1, Math.max(0, load) / mostSeats) : 0;
    return Math.max(OD_LOAD_THINNEST, share * share * OD_LOAD_WIDEST);
  }
  function odLoadMapRoutes() {
    if (!lastFeasibleResult) return [];
    const loads = lastFeasibleResult.segmentLoad || {};
    return routes.filter(function(r) { return r.buses > 0; }).map(function(r) {
      const scored = liveContextForRoute(r.route, r.buses).route, edges = scored.edges || [];
      if (!edges.length || !edges.every(function(e) { return Array.isArray(e.u); })) return null;
      const points = edges.map(function(e) { return [Number(e.u[0]), Number(e.u[1])]; });
      points.push(points[0].slice());
      const edgeLoad = edges.map(function(e, i) { return Number(loads[scored.id + ":" + i]) || 0; });
      const at = [];
      edges.forEach(function(e, i) { const stop = STOP_TILE_TO_NAME[e.u[0] + "," + e.u[1]]; if (stop) at.push({ edge: i, stop: stop }); });
      if (!at.length) return null;
      // A stretch runs from one stop's tile to the next's; the edges before
      // the first stop close the loop onto the last stretch.
      const stretches = at.map(function(s, k) {
        const next = at[(k + 1) % at.length], end = next.edge > s.edge ? next.edge : next.edge + edges.length;
        const list = [];
        for (let i = s.edge; i < end; i++) list.push(i % edges.length);
        return { from: s.stop, to: next.stop, edges: list,
                 load: Math.max.apply(null, list.map(function(i) { return edgeLoad[i]; })) };
      });
      return { num: routeNumberOf(r), color: r.color, seats: BUS_CAPACITY * fMax(r.route, r.buses),
               points: points, stops: at, stretches: stretches };
    }).filter(Boolean);
  }
  function odLoadMapHtml(widthPx) {
    const list = odLoadMapRoutes();
    if (!list.length) return "";
    const all = [];
    list.forEach(function(r) { Array.prototype.push.apply(all, r.points); });
    const xs = all.map(function(p) { return p[0]; }), ys = all.map(function(p) { return p[1]; });
    const x0 = Math.min.apply(null, xs) - 1, y0 = Math.min.apply(null, ys) - 1;
    const cols = Math.max.apply(null, xs) - x0 + 1, rows = Math.max.apply(null, ys) - y0 + 1;
    const k = Math.min(widthPx / cols, OD_LOAD_TALLEST / rows);
    const W = Math.round(cols * k), H = Math.round(rows * k);
    const mostSeats = Math.max.apply(null, list.map(function(r) { return r.seats; }));
    const widest = Math.max.apply(null, list.map(function(r) {
      return Math.max.apply(null, r.stretches.map(function(s) { return odLoadWidth(s.load, mostSeats); }));
    }));
    const lanes = offsetAllRoutePoints(list.map(function(r) { return r.points; }), (widest + 1.5) / k);
    const xy = function(p) { return [(p[0] - x0 + 0.5) * k, (p[1] - y0 + 0.5) * k]; };
    const pts = function(q) { return q.map(function(p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" "); };
    let casings = "", lines = "", gaps = "";
    list.forEach(function(r, ri) {
      const q = lanes[ri].map(xy);
      casings += "<polyline points='" + pts(q) + "' fill='none' stroke='" + r.color + "' stroke-opacity='0.16' stroke-width='" +
        odLoadWidth(r.seats, mostSeats).toFixed(1) + "' stroke-linejoin='round'/>";
      r.stretches.forEach(function(s) {
        const run = [q[s.edges[0]]].concat(s.edges.map(function(i) { return q[i + 1]; }));
        lines += "<polyline class='od-load-stretch' data-route='" + r.num + "' data-from='" + s.from + "' data-to='" + s.to +
          "' data-load='" + s.load.toFixed(2) + "' points='" + pts(run) + "' fill='none' stroke='" + r.color +
          "' stroke-width='" + odLoadWidth(s.load, mostSeats).toFixed(2) + "' stroke-linejoin='round'><title>R" + r.num + " " +
          stopPlaceLabel(s.from, [s.to]) + " \u2192 " + stopPlaceLabel(s.to, [s.from]) + ": " + Math.round(s.load) + " of " + r.seats +
          " an hour</title></polyline>";
        // The stop: a gap across its line, halfway along its first tile.
        const a = q[s.edges[0]], b = q[s.edges[0] + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
        const half = odLoadWidth(s.load, mostSeats) / 2 + 0.6;
        gaps += "<line x1='" + (cx - uy * half).toFixed(1) + "' y1='" + (cy + ux * half).toFixed(1) + "' x2='" + (cx + uy * half).toFixed(1) +
          "' y2='" + (cy - ux * half).toFixed(1) + "' stroke='var(--panel)' stroke-width='2'/>";
      });
    });
    const key = list.map(function(r) {
      const most = Math.max.apply(null, r.stretches.map(function(s) { return s.load; }));
      return "<b style='color:" + r.color + ";'>R" + r.num + "</b> up to " + Math.round(most) + " of " + r.seats;
    }).join(" \u00b7 ");
    return "<svg width='" + W + "' height='" + H + "' viewBox='0 0 " + W + " " + H + "' role='img' aria-label='Load on the network'>" +
      casings + lines + gaps + "</svg><p class='od-load-key'>" + key + " passengers an hour. Width: passengers; faint: seats.</p>";
  }
  function drawODLoadMap() {
    const host = document.getElementById("odLoadMap");
    if (!host) return;
    const content = document.getElementById("odContent");
    const width = (content && content.clientWidth) || 320;
    host.innerHTML = odLoadMapHtml(Math.max(160, Math.min(width, 420)));
  }

  if (typeof legPathString === "function") {
    legPathString = function(leg) {
      const among = [leg.board, leg.alight];
      const from = stopPlaceLabel(leg.board, among);
      const to = stopPlaceLabel(leg.alight, among);
      return from === to ? from : from + " \u2192 " + to;
    };
  }

  // Whole minutes past the hour (owner, 2026-11-29: no seconds).
  function formatTimetableMinute(value) {
    return String(Math.round(mod(value, 60.0)) % 60).padStart(2, "0");
  }

  // The panel follows the timetable the buses run, and is drawn again while
  // it is open whenever that changes: the provisional one, the search's first
  // scored one, its final one (owner, 2026-12-25). Only a changed table is
  // written, keeping where the reader had scrolled.
  function setTimetableHtml(content, html) {
    if (content.__ttHtml === html) return;
    content.__ttHtml = html;
    const scrolled = [timetablePanel, content].map(function(el) { return el.scrollTop; });
    const across = Array.from(content.querySelectorAll(".tt-scroll")).map(function(el) { return el.scrollLeft; });
    content.innerHTML = html;
    [timetablePanel, content].forEach(function(el, i) { el.scrollTop = scrolled[i]; });
    content.querySelectorAll(".tt-scroll").forEach(function(el, i) { if (across[i]) el.scrollLeft = across[i]; });
  }
  function timetableStillImproving() {
    try { return provisionalTimetableIsCurrent() && !networkScoringIsCurrent(); } catch (_) { return false; }
  }
  function renderTimetablePanel() {
    const content = document.getElementById("timetableContent");
    if (!content) return;
    const contexts = lastFeasibleResult && lastFeasibleResult.contexts;
    if (!contexts || !contexts.length) {
      setTimetableHtml(content, "<p class='hint' style='margin:0;'>Complete a scoreable network to see its optimized timetable.</p>");
      return;
    }
    const active = routes.filter(function(r) { return r.buses > 0; });
    ttMarkRoutes = []; ttHits = [];
    let html = "<p class='tt-note'>Each column (T1, T2\u2026) is one trip around the route: its departures, in minutes past the hour. Arrivals at timing stops are shown in grey." +
      "<span class='tt-key-dot'></span>where a bus is<span class='tt-key-ring'></span>where the timetable puts it." +
      (timetableStillImproving() ? " <span class='tt-improving'>The search is still improving this timetable.</span>" : "") + "</p>";
    contexts.forEach(function(rc, i) {
      // Its live route by id, not by place: an incomplete network's
      // timetable leaves out the routes it cannot schedule (review of #566).
      const live = active.find(function(r) { return r.route && r.route.id === rc.route.id; }) || null;
      const color = live ? live.color : "#EAF2F5";
      const stops = stopsOn(rc.route);
      const n = dispatchTimes(rc.frequency, rc.offset).length;
      const a1 = rc.route.anchor1, a2 = rc.route.anchor2 && rc.route.anchor2 !== a1 ? rc.route.anchor2 : null;
      // Two parts, split at the other timing stop (owner, 2026-12-25); the
      // first starts at the timing stop with the longer layover.
      const lay = layoverMinutes(rc);
      const first = a2 && lay[1] > lay[0] ? a2 : a1, second = a2 ? (first === a1 ? a2 : a1) : null;
      const rt = roundTripTime(rc);
      // One part: departures at `from` and every stop after it in route order,
      // then the arrival at `to`, each a fixed time after the departure (no
      // layover in between). `slot(k)` is the dispatch slot whose departure
      // from `from` the column shows.
      function part(from, to, slot) {
        const start = stops.indexOf(from), order = stops.slice(start).concat(stops.slice(0, start));
        const end = to ? order.indexOf(to) : order.length;
        const dep0 = scheduledDepartureTime(rc, from), deps = dispatchTimesAtStop(rc, from);
        const rows = order.slice(0, end).map(function(stop) {
          const off = stop === from ? 0 : mod(scheduledDepartureTime(rc, stop) - dep0, rt);
          return { stop: stop, name: stopPlaceLabel(stop), times: cols.map(function(k) { return deps[slot(k)] + off; }) };
        });
        const last = to || from, arrOff = mod(scheduledArrivalTime(rc, last) - dep0, rt);
        rows.push({ stop: last, name: stopPlaceLabel(last), arrival: true, times: cols.map(function(k) { return deps[slot(k)] + arrOff; }) });
        return rows;
      }
      // Columns in the order the first part leaves; each column is one bus,
      // on into the second part. Leaving anchor 1 is the slot rc.buses on
      // (the vehicle's next turn there, as eventDwellTime pairs them).
      const firstDeps = dispatchTimesAtStop(rc, first);
      const cols = Array.from({ length: n }, function(_, k) { return k; })
        .sort(function(x, y) { return mod(firstDeps[x], 60) - mod(firstDeps[y], 60) || x - y; });
      const parts = [part(first, second, function(k) { return k; })];
      if (second) parts.push(part(second, first, function(k) { return second === a1 ? mod(k + rc.buses, n) : k; }));
      // Each column's rows for the buses' marks, its minutes counted on from
      // its first departure (a trip can run past the hour).
      const allRows = parts[0].concat(parts[1] || []);
      if (live) {
        const markCols = cols.map(function(_, c) {
          let at = null;
          return allRows.map(function(row) {
            at = at === null ? row.times[c] : at + mod(row.times[c] - at, 60);
            return { stop: row.stop, arrival: !!row.arrival, t: at };
          });
        });
        // A trip's layover before it leaves, as the table shows it: from the
        // nearest arrival there before its first departure.
        const before = markCols.map(function(rows) {
          return Math.min.apply(null, markCols.map(function(o) { return mod(rows[0].t - o[o.length - 1].t, 60); }));
        });
        ttMarkRoutes.push({ live: live, before: before, cols: markCols });
      } else ttMarkRoutes.push(null);
      // The route's badge, as in the dock, and how often it runs in the
      // dock's words: "every 15 min" (owner, 2026-12-25).
      const number = live && typeof routeNumberOf === "function" ? routeNumberOf(live) : i + 1;
      html += "<div class='tt-route'><div class='tt-route-head'><span class='tt-roundel' role='img' aria-label='Route " + number + "'>" + routeRoundel(number, color).outerHTML + "</span>" +
        "<span>every " + routeHeadwayText(rc.frequency) + "</span><span class='tt-buses'>" + rc.buses + " bus" + (rc.buses === 1 ? "" : "es") + "</span></div>";
      html += "<div class='tt-scroll'><div class='tt-marks' aria-hidden='true'></div><table class='tt-table'><thead><tr><th>Stop</th>";
      cols.forEach(function(_, c) { html += "<th>T" + (c + 1) + "</th>"; });
      html += "</tr></thead>";
      parts.forEach(function(rows) {
        html += "<tbody class='tt-part'>";
        rows.forEach(function(row) {
          html += "<tr" + (row.arrival ? " class='tt-arrival-row'" : "") + "><td>" + row.name + "</td>";
          row.times.forEach(function(t) { html += "<td><span class='tt-min'>" + formatTimetableMinute(t) + "</span></td>"; });
          html += "</tr>";
        });
        html += "</tbody>";
      });
      html += "</table></div></div>";
    });
    setTimetableHtml(content, html);
    ttGeom = null; ttHits = [];
    drawTimetableMarks();
  }
  // ---- The buses on the timetable (owner, 2026-12-25: "The dot and ring
  // please, but ... so they appear on the numbers and not widen up the
  // column"). A ring where the timetable puts a trip now; a dot where its bus
  // is: the bus's column (its next stop's scheduled departure) at the
  // timetable minute it is up to, now less its delay (busDelay, what the
  // boards and the follow notice say). Between rows a mark is part way, by
  // time, from one minute to the next.
  let ttMarkRoutes = [], ttMarksAt = 0;
  // Where minute x of a column falls: [row, fraction to the next row].
  function ttMarkPlace(rows, x, before) {
    const last = rows.length - 1;
    if (x < rows[0].t) return x >= rows[0].t - before ? [0, 0] : null;
    if (x > rows[last].t) return null;
    for (let k = 0; k < last; k++) {
      if (x <= rows[k + 1].t) return [k, rows[k + 1].t > rows[k].t ? (x - rows[k].t) / (rows[k + 1].t - rows[k].t) : 0];
    }
    return [last, 0];
  }
  // A dot is half its route colour over the panel, as it was at half
  // opacity, but solid: the row line under it does not show through.
  const ttDotColours = {};
  function ttRgb(css) {
    const probe = document.createElement("i");
    probe.style.color = css;
    timetablePanel.appendChild(probe);
    const m = (getComputedStyle(probe).color.match(/[\d.]+/g) || []).map(Number);
    probe.remove();
    return m.length >= 3 ? m : null;
  }
  function ttDotColour(color) {
    const under = getComputedStyle(timetablePanel).backgroundColor, key = color + "|" + under;
    if (!(key in ttDotColours)) {
      const a = ttRgb(color), b = ttRgb(under);
      ttDotColours[key] = a && b ? "rgb(" + [0, 1, 2].map(function(i) { return Math.round((a[i] + b[i]) / 2); }).join(",") + ")" : color;
    }
    return ttDotColours[key];
  }
  // Where the tables' minutes are, measured once (owner, 2026-12-26: "Are
  // the dot and circle cheap? We don't need them to be very accurate"):
  // reading the cells at each redraw made the page lay itself out while the
  // map moved, 9 ms a redraw on a phone-sized page with the CPU slowed four
  // times. Measured again when the panel is drawn, on a resize, and every
  // 10 s (a setting can change the panel's zoom without a resize).
  let ttGeom = null;
  // What a tap on the timetable can take, per table, as last drawn: each
  // bus's dot, and a ring that stands for exactly one bus's trip (owner,
  // 2026-12-26: a click on a bus's circle starts following it). {x, y} in
  // the table's mark box, kind, bs.
  let ttHits = [];
  const TT_HIT_PX = 22;   // a tap this near a mark takes it: a 44 px target
  function timetableGeometry(content) {
    const at = performance.now();
    if (ttGeom && ttGeom.w === window.innerWidth && ttGeom.h === window.innerHeight && at - ttGeom.at < 10000) return ttGeom;
    const mid = function(td) { const st = getComputedStyle(td), top = parseFloat(st.paddingTop) || 0, bot = parseFloat(st.paddingBottom) || 0;
      return td.offsetTop + top + (td.offsetHeight - top - bot) / 2; };
    ttGeom = { at: at, w: window.innerWidth, h: window.innerHeight, dots: {}, tables: Array.from(content.querySelectorAll(".tt-route")).map(function(t) {
      const rows = Array.from(t.querySelectorAll("tbody.tt-part tr"));
      const first = rows[0] ? Array.from(rows[0].cells).slice(1) : [];
      return { box: t.querySelector(".tt-marks"),
               x: first.map(function(td) { return td.offsetLeft + td.offsetWidth / 2; }),
               y: rows.map(function(tr) { return tr.cells[1] ? mid(tr.cells[1]) : NaN; }) };
    }) };
    return ttGeom;
  }
  function drawTimetableMarks() {
    const content = document.getElementById("timetableContent");
    if (!content || timetablePanel.classList.contains("hidden")) return;
    let now;
    try { now = simClockAbsoluteMinutes(); } catch (_) { return; }
    const tt = window.GoodServiceTimetableOverlay;
    const geom = timetableGeometry(content);
    ttMarkRoutes.forEach(function(m, i) {
      const g = geom.tables[i], box = g && g.box;
      if (!box) return;
      const marks = [];
      if (m) {
        // A minute's place, the centre of its number.
        const centre = function(c, place) {
          const x = g.x[c], y0 = g.y[place[0]], y1 = g.y[place[0] + 1];
          if (!Number.isFinite(x) || !Number.isFinite(y0)) return null;
          return { x: x, y: place[1] > 0 && Number.isFinite(y1) ? y0 + (y1 - y0) * place[1] : y0 };
        };
        const color = m.live.color;
        if (!(color in geom.dots)) geom.dots[color] = ttDotColour(color);
        const dotColor = geom.dots[color];
        m.cols.forEach(function(rows, c) {
          // The timetable's now, in every turn of this column still running.
          for (let x = rows[0].t + mod(now - rows[0].t, 60) - 60; x <= rows[rows.length - 1].t; x += 60) {
            const place = ttMarkPlace(rows, x, m.before[c]), at = place && centre(c, place);
            if (at) marks.push({ kind: "ring", at: at, color: color, col: c });
          }
        });
        (m.live.busStates || []).forEach(function(bs) {
          if (!tt || bs.transition) return;
          const s = tt.busNextStop(m.live, bs), d = tt.busDelay(m.live, bs, now);
          // Its column: on the road, the trip it last left a stop on (as
          // busDelay measures it); at a stop, the departure it is due there,
          // and the dot on that row, as the bus is there. Not the next stop's
          // departure on the road: at a timing stop regulation can move that
          // a headway on while the bus still drives its old trip (review of
          // #566).
          // A bus with no trip yet (before its first timing stop: at the
          // start, after an edit) is on the trip it is about to run, as soon
          // as that is known (busTrip, owner 2026-12-26). Approaching a timing
          // stop at a column's first row, the departure due there, where it
          // waits at the first row if early.
          const trip = !bs.dwelling ? tt.busTrip(m.live, bs) : null;
          const from = trip || (!bs.dwelling || (s && s.stop === bs.dwellStopNid) ? s : null);
          if (!from || !Number.isFinite(from.sched) || !Number.isFinite(d)) return;
          m.cols.some(function(rows, c) {
            return rows.some(function(row) {
              if (row.arrival || row.stop !== from.stop || Math.abs(mod(row.t - from.sched + 30, 60) - 30) > 0.05) return false;
              // A bus still short of its trip's last stop past its time stays
              // at that stop's row.
              const k = rows.indexOf(row);
              let x = Math.min(row.t + (now - d - from.sched), rows[rows.length - 1].t);
              if (k === 0) x = Math.max(x, rows[0].t - m.before[c]);
              const place = bs.dwelling ? [k, 0] : ttMarkPlace(rows, x, m.before[c]);
              const at = place && centre(c, place);
              // Where its own trip's ring is (for the check): the trip's
              // place in the timetable now, if its column has it now.
              const own = ttMarkPlace(rows, row.t + (now - from.sched), m.before[c]), ownAt = own && centre(c, own);
              if (at) marks.push({ kind: "dot", at: at, color: dotColor, col: c, delay: d, bus: m.live.busStates.indexOf(bs), ring: ownAt ? ownAt.y : null, bs: bs });
              return !!at;
            });
          });
        });
      }
      const dots = marks.filter(function(mk) { return mk.kind === "dot"; });
      ttHits[i] = dots.map(function(mk) { return { x: mk.at.x, y: mk.at.y, kind: "dot", bs: mk.bs }; }).concat(marks.filter(function(mk) {
        return mk.kind === "ring";
      }).map(function(mk) {
        const owners = dots.filter(function(d) { return d.col === mk.col && d.ring !== null && Math.abs(d.ring - mk.at.y) < 1; });
        return owners.length === 1 ? { x: mk.at.x, y: mk.at.y, kind: "ring", bs: owners[0].bs } : null;
      }).filter(Boolean));
      while (box.children.length > marks.length) box.lastChild.remove();
      while (box.children.length < marks.length) box.appendChild(document.createElement("div"));
      marks.forEach(function(mk, j) {
        const el = box.children[j];
        el.className = "tt-mark tt-mark-" + mk.kind;
        el.dataset.col = mk.col;
        if (mk.kind === "dot") { el.dataset.delay = mk.delay.toFixed(2); el.dataset.bus = mk.bus; el.dataset.ring = mk.ring === null ? "" : mk.ring.toFixed(1); }
        else { delete el.dataset.delay; delete el.dataset.bus; delete el.dataset.ring; }
        el.style.transform = "translate(" + mk.at.x.toFixed(1) + "px," + mk.at.y.toFixed(1) + "px)";
        if (mk.kind === "ring") { el.style.borderColor = mk.color; el.style.background = ""; } else { el.style.background = mk.color; el.style.borderColor = ""; }
      });
    });
  }
  // The mark a tap at a screen point takes: the nearest within TT_HIT_PX,
  // through the minute numbers over it (the marks take no pointer events
  // themselves, and no element is added: no column grows, no mark becomes a
  // layer). A dot before a ring at the same distance.
  function timetableHitAt(clientX, clientY) {
    const geom = ttGeom;
    if (!geom || timetablePanel.classList.contains("hidden")) return null;
    let best = null, bestD = TT_HIT_PX;
    // The panel scrolls up and down: what it shows is its own box.
    const pv = timetablePanel.getBoundingClientRect();
    geom.tables.forEach(function(g, i) {
      const hits = ttHits[i];
      if (!g || !g.box || !hits || !hits.length) return;
      // Only within the table's visible part, and only its marks there (a
      // tap just outside a table, or a mark scrolled out of its box or out
      // of the panel, takes nothing; reviews of #595).
      const t = (g.box.parentElement || g.box).getBoundingClientRect();
      const v = { left: Math.max(t.left, pv.left), right: Math.min(t.right, pv.right), top: Math.max(t.top, pv.top), bottom: Math.min(t.bottom, pv.bottom) };
      const inside = function(x, y) { return x >= v.left && x <= v.right && y >= v.top && y <= v.bottom; };
      if (!inside(clientX, clientY)) return;
      const r = g.box.getBoundingClientRect();
      hits.forEach(function(h) {
        if (!inside(r.left + h.x, r.top + h.y)) return;
        const d = Math.hypot(r.left + h.x - clientX, r.top + h.y - clientY) - (h.kind === "dot" ? 0.5 : 0);
        if (d < bestD) { bestD = d; best = h; }
      });
    });
    return best;
  }
  // A tap on a bus's dot, or on a ring that is one bus's trip, follows that
  // bus (maps/bus-follow.js). Where the panel hides most of the map (a phone)
  // it closes, so the followed bus is seen; elsewhere it stays open beside it
  // (the camera keeps the bus clear of an open panel).
  function timetablePanelHidesMap() {
    const wrap = document.getElementById("mapWrap");
    if (!wrap) return true;
    const p = timetablePanel.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    const ox = Math.max(0, Math.min(p.right, w.right) - Math.max(p.left, w.left)), oy = Math.max(0, Math.min(p.bottom, w.bottom) - Math.max(p.top, w.top));
    return !(w.width * w.height > 0) || ox * oy > 0.5 * w.width * w.height;
  }
  (function bindTimetableTaps() {
    const content = document.getElementById("timetableContent");
    if (!content) return;
    content.addEventListener("click", function(e) {
      const hit = timetableHitAt(e.clientX, e.clientY);
      if (!hit || !window.GoodServiceBusFollow) return;
      e.preventDefault();
      if (!window.GoodServiceBusFollow.start(hit.bs)) return;
      if (timetablePanelHidesMap()) timetablePanel.classList.add("hidden");
    });
    // A mouse sees which marks take a click.
    content.addEventListener("mousemove", function(e) {
      const want = timetableHitAt(e.clientX, e.clientY) ? "pointer" : "";
      if (content.style.cursor !== want) content.style.cursor = want;
    });
  })();
  // For the browser check, which reads them at the moment it draws them.
  window.GoodServiceTimetableMarks = { draw: drawTimetableMarks, hitAt: timetableHitAt, hidesMap: timetablePanelHidesMap };
  // While open: a look each frame at whether the timetable or its state
  // changed (two comparisons), and a redraw only then.
  let timetableWatch = 0, timetableSeen = null;
  function watchTimetable() {
    timetableWatch = 0;
    if (timetablePanel.classList.contains("hidden")) { stopTimetableWatch(); return; }
    const seen = [lastFeasibleResult, timetableStillImproving(), routes.length];
    if (!timetableSeen || seen.some(function(v, i) { return v !== timetableSeen[i]; })) { timetableSeen = seen; renderTimetablePanel(); ttMarksAt = performance.now(); }
    // Once a second: a dot moves a pixel or two in that time.
    else if (performance.now() - ttMarksAt > 1000) { ttMarksAt = performance.now(); drawTimetableMarks(); }
    timetableWatch = requestAnimationFrame(watchTimetable);
  }
  // However the panel is closed (its button, another panel, a level load, the
  // network search), the watch stops then, not a frame later.
  function stopTimetableWatch() {
    if (timetableWatch) cancelAnimationFrame(timetableWatch);
    timetableWatch = 0;
    timetableSeen = null;
  }
  if (typeof MutationObserver === "function") {
    new MutationObserver(function() {
      if (timetablePanel.classList.contains("hidden")) stopTimetableWatch();
    }).observe(timetablePanel, { attributes: true, attributeFilter: ["class"] });
  }

  timetableBtn.onclick = function() {
    timetablePanel.classList.toggle("hidden");
    ["odPanel", "infoPanel", "settingsPanel"].forEach(function(id) {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });
    if (!timetablePanel.classList.contains("hidden")) {
      renderTimetablePanel();
      timetableSeen = null;
      if (!timetableWatch) timetableWatch = requestAnimationFrame(watchTimetable);
    }
  };
  document.getElementById("closeTimetableBtn").onclick = function(e) {
    e.stopPropagation();
    timetablePanel.classList.add("hidden");
  };
  document.addEventListener("click", function(e) {
    if (["odBtn", "infoBtn", "settingsBtn"].includes(e.target && e.target.id)) timetablePanel.classList.add("hidden");
  });

  // The stops where the shown timetable makes a bus wait a minute or more for
  // another. Not the score's platform conflicts: those ask a minute's
  // clearance of a stop for one bus, and a stop holds two, so they also name
  // stops where nobody waits (owner, 2026-12-27). A bus waits when both places
  // are taken as it arrives, or when the bus in front leaves after its own time.
  function stopsWhereBusesQueue(contexts) {
    const byStop = {}, out = [];
    (contexts || []).forEach(function(rc) {
      if (rc.frequency < 1) return;
      stopsOn(rc.route).forEach(function(stop) {
        dispatchTimesAtStop(rc, stop).forEach(function(phase, trip) {
          const dwell = eventDwellTime(rc, stop, trip);
          (byStop[stop] || (byStop[stop] = [])).push({ arrival: mod(phase - dwell, 60), dwell: dwell });
        });
      });
    });
    Object.keys(byStop).forEach(function(stop) {
      const visits = byStop[stop].sort(function(a, b) { return a.arrival - b.arrival; }), n = visits.length;
      const left = []; // when each bus leaves, in order: none passes another
      let worst = 0;
      // The second hour counts, with the first one's last buses still there.
      for (let k = 0; k < 2 * n; k++) {
        const v = visits[k % n], arrival = v.arrival + (k >= n ? 60 : 0), due = arrival + v.dwell;
        const free = k >= 2 ? Math.max(arrival, left[k - 2]) : arrival;
        left.push(Math.max(due, free + BASE_DWELL, k ? left[k - 1] : 0));
        if (k >= n) worst = Math.max(worst, free - arrival, left[k] - due);
      }
      if (worst >= 1 - 1e-9) out.push({ stop: stop, wait: worst });
    });
    return out.sort(function(a, b) { return b.wait - a.wait || String(a.stop).localeCompare(String(b.stop)); });
  }
  if (typeof platformConflictMessage === "function") {
    platformConflictMessage = function(result) {
      const conflicts = stopsWhereBusesQueue(result && result.contexts);
      if (!conflicts.length) return "";
      // In the player's words: which stops, not how often or by how many
      // minutes (GUI review, 2026-12-25). The delay is in the score. A stop
      // is named by its place (stopPlaceLabel; no stop codes).
      const among = conflicts.map(function(c) { return c.stop; });
      const stops = [];
      conflicts.forEach(function(c) {
        const name = stopPlaceLabel(c.stop, among);
        if (stops.indexOf(name) < 0) stops.push(name);
      });
      return "Buses queue at " +
        (stops.length > 1 ? stops.slice(0, -1).join(", ") + " and " : "") + stops[stops.length - 1] + ".";
    };
  }

  const statusLine = document.getElementById("statusLine");
  if (statusLine) {
    const trimOverlapDelay = function() {
      const text = statusLine.textContent;
      const trimmed = text.replace(/\s*Included overlap delay:\s*[0-9.]+\s*min\/passenger\.?/g, "");
      if (trimmed !== text) statusLine.textContent = trimmed;
    };
    new MutationObserver(trimOverlapDelay).observe(statusLine, { childList: true, characterData: true, subtree: true });
  }

  function roundRenderedRouteTurns(svgEl) {
    function segment(line) {
      const a = { x: Number(line.getAttribute("x1")), y: Number(line.getAttribute("y1")) };
      const b = { x: Number(line.getAttribute("x2")), y: Number(line.getAttribute("y2")) };
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      return { line: line, a: a, b: b, dx: dx, dy: dy, len: len, ux: dx / len, uy: dy / len };
    }
    function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
    function turn(a, b) {
      if (!a.len || !b.len) return null;
      const dot = a.ux * b.ux + a.uy * b.uy;
      const cross = a.ux * b.uy - a.uy * b.ux;
      if (Math.abs(dot) > 0.12 || Math.abs(cross) < 0.9) return null;
      const den = a.dx * b.dy - a.dy * b.dx;
      if (Math.abs(den) < 1e-9) return null;
      const qx = b.a.x - a.a.x, qy = b.a.y - a.a.y;
      const tt = (qx * b.dy - qy * b.dx) / den;
      const corner = { x: a.a.x + a.dx * tt, y: a.a.y + a.dy * tt };
      if (dist(corner, a.b) > TILE || dist(corner, b.a) > TILE) return null;
      const radius = Math.min(TILE * 0.5, a.len * 0.5, b.len * 0.5);
      if (radius < 0.75) return null;
      return {
        corner: corner,
        inX: a.ux, inY: a.uy,
        outX: b.ux, outY: b.uy,
        before: { x: corner.x - a.ux * radius, y: corner.y - a.uy * radius },
        after: { x: corner.x + b.ux * radius, y: corner.y + b.uy * radius },
        radius: radius,
        sweep: cross > 0 ? 1 : 0
      };
    }
    function replaceRun(lines) {
      if (lines.length < 2) return;
      const segs = lines.map(segment).filter(function(s) { return s.len > 1e-9; });
      if (segs.length < 2) return;
      const turns = [];
      const closed = dist(segs[segs.length - 1].b, segs[0].a) < TILE;
      const closingTurn = closed ? turn(segs[segs.length - 1], segs[0]) : null;
      const start = closingTurn ? closingTurn.after : segs[0].a;
      let d = "M " + start.x.toFixed(1) + " " + start.y.toFixed(1);
      for (let i = 0; i < segs.length - 1; i++) {
        const t = turn(segs[i], segs[i + 1]);
        if (t) {
          turns.push(t);
          d += " L " + t.before.x.toFixed(1) + " " + t.before.y.toFixed(1) +
            " A " + t.radius.toFixed(1) + " " + t.radius.toFixed(1) + " 0 0 " + t.sweep + " " +
            t.after.x.toFixed(1) + " " + t.after.y.toFixed(1);
        } else {
          d += " L " + segs[i].b.x.toFixed(1) + " " + segs[i].b.y.toFixed(1);
          if (dist(segs[i].b, segs[i + 1].a) > 0.5)
            d += " L " + segs[i + 1].a.x.toFixed(1) + " " + segs[i + 1].a.y.toFixed(1);
        }
      }
      if (closingTurn) {
        turns.push(closingTurn);
        d += " L " + closingTurn.before.x.toFixed(1) + " " + closingTurn.before.y.toFixed(1) +
          " A " + closingTurn.radius.toFixed(1) + " " + closingTurn.radius.toFixed(1) + " 0 0 " + closingTurn.sweep + " " +
          closingTurn.after.x.toFixed(1) + " " + closingTurn.after.y.toFixed(1) + " Z";
      } else {
        d += " L " + segs[segs.length - 1].b.x.toFixed(1) + " " + segs[segs.length - 1].b.y.toFixed(1);
      }
      const first = lines[0];
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("class", "route-line route-rounded-path" + (first.classList.contains("route-draft-line") ? " route-draft-line" : ""));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", first.getAttribute("stroke") || "currentColor");
      path.__routeTurns = turns;
      const dash = first.getAttribute("stroke-dasharray");
      if (dash) path.setAttribute("stroke-dasharray", dash);
      // The draft line's arrow gaps (drawRouteLines) live in a mask.
      const mask = first.getAttribute("mask");
      if (mask) path.setAttribute("mask", mask);
      // This run's own <line> elements carry data-route-id (set by
      // drawRouteLines in game_with_real_city-8.html) so the route-drag
      // overlay can dim the specific route being edited -- without copying
      // it here, that identity is lost the moment lines get merged into a
      // rounded path, which is what actually renders on screen.
      const routeId = first.getAttribute("data-route-id");
      if (routeId !== null) path.setAttribute("data-route-id", routeId);
      first.parentNode.insertBefore(path, first);
      lines.forEach(function(line) { line.remove(); });
    }

    const lines = Array.from(svgEl.querySelectorAll("line.route-line"));
    let run = [];
    lines.forEach(function(line) {
      if (!run.length) { run.push(line); return; }
      const prev = run[run.length - 1];
      const sameStyle = prev.getAttribute("stroke") === line.getAttribute("stroke") &&
        prev.getAttribute("stroke-dasharray") === line.getAttribute("stroke-dasharray") &&
        prev.parentNode === line.parentNode;
      const ps = segment(prev), cs = segment(line);
      if (sameStyle && ps.len && cs.len && dist(ps.b, cs.a) < TILE) run.push(line);
      else { replaceRun(run); run = [line]; }
    });
    replaceRun(run);
  }

  // Exposed so the route-drag overlay (maps/route-drag-edit.js, a separate
  // script/closure) can round its own candidate-preview lines the exact
  // same way a committed route is rounded here, instead of drawing its own
  // sharp-cornered approximation of that look. Pure geometry over whatever
  // svgEl is passed in -- only reads/writes that element's own
  // line.route-line children, no dependency on this being the main map.
  window.roundRenderedRouteTurns = roundRenderedRouteTurns;

  function alignFrequencyArrowsToRoundedRoutes(svgEl) {
    const paths = Array.from(svgEl.querySelectorAll("path.route-rounded-path")).filter(function(path) {
      return !path.getAttribute("stroke-dasharray") && path.__routeTurns && path.__routeTurns.length;
    });
    if (!paths.length) return;

    const arrowGroups = Array.from(svgEl.children).filter(function(el) {
      if (el.tagName.toLowerCase() !== "g" || !el.children.length) return false;
      return Array.from(el.children).every(function(child) {
        return child.tagName.toLowerCase() === "polygon" && /^translate\(/.test(child.getAttribute("transform") || "");
      });
    });
    arrowGroups.forEach(function(group) {
      Array.from(group.children).forEach(function(arrow) {
        const fill = arrow.getAttribute("fill");
        const path = paths.find(function(candidate) { return candidate.getAttribute("stroke") === fill; });
        if (!path) return;
        const match = (arrow.getAttribute("transform") || "").match(/translate\(([-0-9.]+),([-0-9.]+)\)/);
        if (!match) return;
        const ax = Number(match[1]), ay = Number(match[2]);
        let best = null;

        path.__routeTurns.forEach(function(t) {
          const vx = ax - t.corner.x, vy = ay - t.corner.y;
          const inBack = -(vx * t.inX + vy * t.inY);
          const outForward = vx * t.outX + vy * t.outY;
          const inSide = Math.abs(vx * t.inY - vy * t.inX);
          const outSide = Math.abs(vx * t.outY - vy * t.outX);
          let progress = null, error = Infinity;
          if (inBack >= -0.5 && inBack <= t.radius + 0.5 && inSide <= 1.5) {
            progress = (t.radius - Math.max(0, Math.min(t.radius, inBack))) / (2 * t.radius);
            error = inSide;
          }
          if (outForward >= -0.5 && outForward <= t.radius + 0.5 && outSide <= 1.5 && outSide < error) {
            progress = (t.radius + Math.max(0, Math.min(t.radius, outForward))) / (2 * t.radius);
            error = outSide;
          }
          if (progress !== null && (!best || error < best.error)) best = { t: t, progress: progress, error: error };
        });
        if (!best) return;

        const t = best.t;
        const centreX = t.before.x + t.outX * t.radius;
        const centreY = t.before.y + t.outY * t.radius;
        const startAngle = Math.atan2(t.before.y - centreY, t.before.x - centreX);
        const dir = t.sweep ? 1 : -1;
        const angle = startAngle + dir * Math.PI * 0.5 * best.progress;
        const x = centreX + Math.cos(angle) * t.radius;
        const y = centreY + Math.sin(angle) * t.radius;
        const tangent = (angle + dir * Math.PI * 0.5) * 180 / Math.PI;
        arrow.setAttribute("transform", "translate(" + x.toFixed(1) + "," + y.toFixed(1) + ") rotate(" + tangent.toFixed(1) + ")");
      });
    });
  }

  function routeMiniaturePoints(route) {
    return (route.tileSeq || []).map(function(point) { return [Number(point[0]), Number(point[1])]; });
  }

  // Offsets EVERY route's miniature points together (not one route at a
  // time): two routes sharing a physical corridor need to negotiate which
  // visual lane each gets, and that negotiation is fundamentally a
  // cross-route question -- no per-route-only formula can answer it. Two
  // requirements, together:
  //   1. Two routes sharing a physical edge must NEVER land on the exact
  //      same drawn point, however each of them happens to be traveling
  //      it (see the "opposite direction" note below).
  //   2. A single route's own line must never appear to swap which side of
  //      another route it's on as you follow it around its own loop (the
  //      original bug report: an L/U-shaped shared corridor with one route
  //      "outer" on one leg and "inner" on the other).
  // A naive per-route formula can satisfy (1) using a fixed reference
  // direction per edge (e.g. sort the edge's own two endpoint tile
  // coordinates) independent of which route or which way it's traversed --
  // exactly what this function used to do -- but that same coordinate-sort
  // reference is what causes (2): "smaller-x-first" points in genuinely
  // different physical directions on a west-running street than on an
  // east-running one, so a route offset a fixed amount from it can be
  // pulled from one side to the other between two differently-oriented
  // street segments even though it never actually changed sides of
  // anything.
  //
  // The fix used here: every route sharing a given edge offsets from the
  // SAME reference direction (guaranteeing (1) exactly as before), but that
  // reference is no longer an arbitrary coordinate sort -- it's the real
  // travel direction of one specific route (the lowest-indexed one present,
  // the "leader") at that edge. Since a route's tileSeq is always a simple,
  // non-self-intersecting closed loop (buildRoute rejects anything else),
  // one route's own real direction turns smoothly with its own physical
  // path and can never itself flip sides of that path (a basic property of
  // any simple closed curve) -- which is what gives (2). Every route in the
  // group (the leader included) gets a fixed rank from its own array index,
  // applied along that shared reference, the same way a fixed per-route
  // sign always did -- which is what still gives (1).
  function offsetAllRoutePoints(allPoints, offsetAmount) {
    if (!offsetAmount || !allPoints.length) return allPoints;

    function tileKey(p) { return p[0] + "," + p[1]; }
    function edgeKey(a, b) {
      const ka = tileKey(a), kb = tileKey(b);
      return ka < kb ? ka + "|" + kb : kb + "|" + ka;
    }
    // Arbitrary but fixed per edge -- used only to compare two routes'
    // relative travel direction on a shared edge, never to decide the
    // drawn offset directly (that direct use is exactly what caused bug
    // (2) above).
    function isForward(a, b) { return tileKey(a) < tileKey(b); }

    // Pass 1: which routes use which physical edge, and which way.
    const edgeUsage = new Map();
    allPoints.forEach(function(points, routeIdx) {
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const key = edgeKey(a, b);
        if (!edgeUsage.has(key)) edgeUsage.set(key, []);
        edgeUsage.get(key).push({ routeIndex: routeIdx, dir: isForward(a, b) ? 1 : -1 });
      }
    });

    // The shift (already scaled by offsetAmount) that separates route
    // `routeIdx`'s directed segment a->b from whichever OTHER routes share
    // this exact physical edge. A route alone on an edge needs no shift --
    // there's nothing to separate it from.
    function shiftForSegment(routeIdx, a, b) {
      const users = edgeUsage.get(edgeKey(a, b));
      if (!users || users.length < 2) return [0, 0];
      const group = users.slice().sort(function(u, v) { return u.routeIndex - v.routeIndex; });
      const leader = group[0];
      const myRank = group.findIndex(function(u) { return u.routeIndex === routeIdx; }) - (group.length - 1) / 2;

      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const forward = isForward(a, b) ? [dx / len, dy / len] : [-dx / len, -dy / len];
      const leaderTangent = [forward[0] * leader.dir, forward[1] * leader.dir];
      const normal = [-leaderTangent[1], leaderTangent[0]];
      const scale = myRank * offsetAmount;
      return [normal[0] * scale, normal[1] * scale];
    }

    // Pass 2: per route, per point. A route's tileSeq is always a closed
    // loop (see buildRoute/rerootRouteForAnchor) -- treat it cyclically so
    // the shared start/end vertex sees its TRUE two neighbouring segments
    // (the closing one wrapping from the far end, and the opening one)
    // instead of each copy only seeing one side, and so a corner (where the
    // incoming and outgoing segments differ in axis) sits at the exact
    // intersection of the two adjacent straight runs' own shift, not an
    // averaged diagonal that can pull a neighbouring straight run off axis.
    // Every segment here joins two adjacent grid tiles, so in these RAW,
    // pre-offset coordinates it is always EXACTLY horizontal or vertical --
    // never ambiguous.
    return allPoints.map(function(points, routeIdx) {
      if (points.length < 2) return points;
      const n = points.length;
      const closed = n > 2 && points[0][0] === points[n - 1][0] && points[0][1] === points[n - 1][1];

      function seg(i, j) {
        const a = points[i], b = points[j];
        return { axis: a[1] === b[1] ? "h" : "v", shift: shiftForSegment(routeIdx, a, b) };
      }
      function before(i) { return seg(i > 0 ? i - 1 : n - 2, i); }
      function after(i) { return seg(i, i < n - 1 ? i + 1 : 1); }

      function offsetOne(p, i) {
        const b = closed || i > 0 ? before(i) : null;
        const a = closed || i < n - 1 ? after(i) : null;
        if (b && a && b.axis !== a.axis) {
          const h = b.axis === "h" ? b : a;
          const v = b.axis === "v" ? b : a;
          return [p[0] + v.shift[0], p[1] + h.shift[1]];
        }
        let sx = 0, sy = 0, count = 0;
        if (b) { sx += b.shift[0]; sy += b.shift[1]; count++; }
        if (a) { sx += a.shift[0]; sy += a.shift[1]; count++; }
        count = count || 1;
        return [p[0] + sx / count, p[1] + sy / count];
      }

      const shifted = points.map(offsetOne);
      // Guarantee an exact seam: index 0 and the last index are the same
      // tile, and with the cyclic neighbours above they resolve to the
      // identical (before, after) pair -- but compute the shared point
      // once and reuse it rather than relying on two separate float
      // computations to agree.
      if (closed) shifted[n - 1] = shifted[0];
      return shifted;
    });
  }

  function currentNetworkSignature() {
    return routes.filter(function(r) { return r.buses > 0; }).map(function(r) {
      return r.buses + "@" + (r.route.edges || []).map(function(e) { return e.u + ">" + e.v; }).join(",");
    }).sort().join("||");
  }

  // What the network serves, for the solution axis's similarity (maps/bus-
  // visual-experiments.js): every directed stop-to-next-stop segment of every
  // route with buses, weighted by the buses per hour running it. Streets are
  // left out on purpose -- two networks that serve the same stops in the same
  // order are the same network to a passenger.
  function currentNetworkSegments() {
    const segments = {};
    routes.filter(function(r) { return r.buses > 0; }).forEach(function(r) {
      const stops = stopsOn(r.route), frequency = fMax(r.route, r.buses);
      if (stops.length < 2 || !(frequency > 0)) return;
      stops.forEach(function(stop, i) {
        const key = stop + ">" + stops[(i + 1) % stops.length];
        segments[key] = (segments[key] || 0) + frequency;
      });
    });
    return segments;
  }

  function snapshotCurrentSolution(score) {
    const routeSnapshots = routes.filter(function(r) { return r.buses > 0; }).map(function(r) {
      // shape: the route's part of the network's signature, without its
      // buses. Networks of the same shapes are one set of routes with the
      // buses shared out differently (the Your networks panel groups them).
      return { color: r.color, frequency: fMax(r.route, r.buses), points: routeMiniaturePoints(r.route),
               shape: r.route.edges.map(function(e) { return e.u + ">" + e.v; }).join(",") };
    }).filter(function(r) { return r.points.length > 1; });
    if (!routeSnapshots.length) return null;
    const allPoints = [];
    routeSnapshots.forEach(function(r) { Array.prototype.push.apply(allPoints, r.points); });
    const xs = allPoints.map(function(p) { return p[0]; });
    const ys = allPoints.map(function(p) { return p[1]; });
    let minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    let minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    const span = Math.max(maxX - minX, maxY - minY);
    const pad = Math.max(1.0, span * 0.12);
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    if (maxX <= minX) maxX = minX + 1;
    if (maxY <= minY) maxY = minY + 1;
    // What Restore puts back (restoreTriedNetwork): each route's shape, colour
    // and buses. Never scored from here: a restore rebuilds every route with
    // buildRoute and lets the game score it as after any edit.
    const network = routes.filter(function(r) { return r.buses > 0; }).map(function(r) {
      return { color: r.color, tiles: r.route.tileSeq.map(function(t) { return t.slice(); }), buses: r.buses };
    });
    return { signature: currentNetworkSignature(), segments: currentNetworkSegments(), score: score, routes: routeSnapshots, network: network, viewBox: [minX, minY, maxX - minX, maxY - minY] };
  }

  // Put a tried network back as one edit (the Your networks panel's Restore,
  // maps/your-networks.js). False if it cannot be restored now.
  function triedNetworkEntry(ordinal) {
    const history = solutionHistoryByLevel[currentLevelIndex] || [];
    return history.find(function(e) { return String(e.ordinal) === String(ordinal); }) || null;
  }

  function restoreTriedNetwork(ordinal) {
    const entry = triedNetworkEntry(ordinal);
    if (!entry || !entry.network || !window.GoodServiceReplaceNetwork) return false;
    if (window.GoodServiceUndo && window.GoodServiceUndo.blockedReason()) return false;
    const ok = window.GoodServiceReplaceNetwork.replace(entry.network.map(function(r) {
      return { tiles: r.tiles.map(function(t) { return t.slice(); }), color: r.color, buses: r.buses };
    }), "restore", String(entry.ordinal), { atOnce: true });
    if (!ok && typeof showBlockedActionHint === "function") showBlockedActionHint("This network can no longer be drawn on this map.");
    return ok;
  }
  window.restoreTriedNetwork = restoreTriedNetwork;

  // Whether the map already shows exactly this tried network as Restore would
  // put it back: the same routes in the same order, with the same colours and
  // buses (PR review: the chart's signature ignores colours, so two routes
  // redrawn in swapped order must still be restorable).
  function triedNetworkOnMap(ordinal) {
    const entry = triedNetworkEntry(ordinal);
    if (!entry || !entry.network) return false;
    const key = function(color, buses, tiles) { return color + "|" + buses + "|" + tiles.map(function(t) { return t.join(","); }).join(";"); };
    const saved = entry.network.map(function(r) { return key(r.color, r.buses, r.tiles); });
    const live = routes.filter(function(r) { return r.buses > 0; }).map(function(r) { return key(r.color, r.buses, r.route.tileSeq); });
    return saved.join("||") === live.join("||");
  }
  window.triedNetworkOnMap = triedNetworkOnMap;

  // What the Your networks panel reads: the current level's tried networks,
  // best first (each with its permanent "#N" ordinal, its score, whether that
  // score is final, and whether Restore can put it back), a miniature of one,
  // and a notice on change.
  const triedNetworkListeners = [];
  let triedNetworkResets = 0;
  function notifyTriedNetworks() {
    triedNetworkListeners.slice().forEach(function(fn) {
      try { fn(); } catch (err) { console.error(err); }
    });
  }
  window.GoodServiceTriedNetworks = {
    list: function() {
      return (solutionHistoryByLevel[currentLevelIndex] || []).map(function(entry) {
        return {
          ordinal: String(entry.ordinal),
          signature: entry.signature,
          score: entry.score,
          segments: entry.segments || {},
          // Edited before its timetable search ended: the score is the best
          // the search had shown, so the final one is that or better.
          provisional: !!entry.provisional,
          // Each route's colour, the minutes between its buses and its shape.
          routes: (entry.routes || []).map(function(r) {
            return { color: r.color, minutes: headwayMinutesText(r.frequency), shape: r.shape || "" };
          }),
          // A network saved without route shapes cannot be restored.
          restorable: !!(entry.network && entry.network.length)
        };
      });
    },
    miniature: appendTriedNetworkMiniature,
    // How many times a map load has emptied the list. Ordinals start at 1
    // again after each, so whatever a reader keeps by ordinal is stale then.
    resets: function() { return triedNetworkResets; },
    onChange: function(fn) { if (typeof fn === "function") triedNetworkListeners.push(fn); }
  };

  // "20" for a bus every 20 minutes, as the route column says it ("every 20
  // min", never "3/h"; owner, 2026-12-25).
  function headwayMinutesText(frequency) {
    return typeof routeHeadwayText === "function" ? routeHeadwayText(frequency).replace(/\s*min$/, "") : String(Math.round(600 / frequency) / 10);
  }
  // Appends a card with the network's miniature, its routes' lines and no
  // words (the panel writes the minutes and the score beside it), to parent,
  // which must be displayed (its size sets the lane gap). Returns the card,
  // or null for an unknown ordinal.
  function appendTriedNetworkMiniature(ordinal, parent) {
    const entry = triedNetworkEntry(ordinal);
    if (!entry || !parent) return null;
    const card = document.createElement("div");
    card.className = "solution-history-card";
    card.dataset.ordinal = String(entry.ordinal);
    const mini = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    mini.setAttribute("viewBox", entry.viewBox.join(" "));
    mini.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const lines = entry.routes.map(function(r) {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", r.color);
      line.setAttribute("stroke-width", "1.5");
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("stroke-linejoin", "round");
      line.setAttribute("vector-effect", "non-scaling-stroke");
      mini.appendChild(line);
      return line;
    });
    card.appendChild(mini);
    parent.appendChild(card);
    // Lane-separation gap from the SVG's TRUE on-screen size, not a guess,
    // so the gap between adjacent routes is a fixed number of screen pixels
    // whatever size the miniature is drawn at. offsetAllRoutePoints places
    // every point exactly (straight runs stay on-axis, corners sit at the
    // true intersection -- see its own comment).
    const rect = mini.getBoundingClientRect();
    const w = rect.width || 130, h = rect.height || 74;
    const scale = Math.min(w / entry.viewBox[2], h / entry.viewBox[3]);
    // Just above the 1.5px stroke width, so adjacent lanes stay visibly
    // separate without the offset itself reading as an exaggerated spread.
    const laneGapPx = 1.7;
    const offsetAmount = scale > 0 ? laneGapPx / scale : 0;
    const shiftedAll = offsetAllRoutePoints(entry.routes.map(function(r) { return r.points; }), offsetAmount);
    shiftedAll.forEach(function(shifted, i) {
      lines[i].setAttribute("points", shifted.map(function(p) { return p[0].toFixed(2) + "," + p[1].toFixed(2); }).join(" "));
    });
    return card;
  }

  function rememberCurrentSolution() {
    // Draft geometry is not part of currentNetworkSignature(); the completed
    // active network is still a valid tried solution while another route is
    // being sketched.
    const scoreNum = document.getElementById("scoreNum");
    const scoreChip = document.getElementById("scoreChip");
    if (!scoreNum || !scoreChip) return;
    // The preview's estimate while the full search runs is not a score, and
    // an unfinished network's is not a try.
    if (/(^|\s)(provisional|unfinished)(\s|$)/.test(scoreChip.className || "")) return;
    // The rolling-digit counter (ScoreCounter) fills the chip with digit
    // wheels; its plain text is in .counter-sr, as screen readers read it.
    const sr = scoreNum.querySelector ? scoreNum.querySelector(".counter-sr") : null;
    const text = (sr && sr.parentNode === scoreNum ? sr : scoreNum).textContent;
    const shown = Number(text);
    if (!Number.isFinite(shown)) return;
    // The chip shows 2 decimals; the game also stores the unrounded score.
    // Use it only when it is the score being shown (never a stale one).
    const exact = Number(scoreNum.getAttribute("data-exact"));
    const score = Number.isFinite(exact) && exact.toFixed(2) === text ? exact : shown;
    const signature = currentNetworkSignature();
    if (!signature) return;
    // A whole-network replacement (Restore, Explore Networks) still giving out
    // its buses: the part-allocated networks on the way are not tries.
    const replacing = typeof window !== "undefined" ? window.GoodServiceReplaceNetwork : null;
    if (replacing && replacing.pending()) return;
    const history = solutionHistoryByLevel[currentLevelIndex] || (solutionHistoryByLevel[currentLevelIndex] = []);
    // This network has its final score: it is no longer waiting for one.
    if (pendingTry && pendingTry.signature === signature) pendingTry = null;
    const known = history.find(function(entry) { return entry.signature === signature; });
    if (known) {
      // Kept with the search's score so far, and now scored to the end (put
      // back, or drawn again): the same card, with its final score.
      if (!known.provisional) return;
      history.splice(history.indexOf(known), 1);
      known.provisional = false;
      known.score = score;
      insertTriedNetwork(history, known);
      return;
    }
    const snapshot = snapshotCurrentSolution(score);
    if (!snapshot) return;
    insertTriedNetwork(history, snapshot);
  }

  // Adds a try to its level's list and tells the listeners.
  function insertTriedNetwork(history, snapshot) {
    // Assigned once, from the monotonic per-level counter -- this is the
    // network's permanent "#N" (see the counter's own comment above),
    // independent of where it ends up displayed.
    if (!snapshot.ordinal) snapshot.ordinal = (solutionOrdinalCounterByLevel[currentLevelIndex] =
      (solutionOrdinalCounterByLevel[currentLevelIndex] || 0) + 1);
    // Best (lowest score) first; a tie goes after the networks already
    // there. Anything tracking a particular card keys on its ordinal, never
    // its position.
    let insertAt = history.findIndex(function(entry) { return entry.score > snapshot.score; });
    if (insertAt < 0) insertAt = history.length;
    history.splice(insertAt, 0, snapshot);
    notifyTriedNetworks();
  }

  // A finished network edited before its timetable search ended is a try too
  // (owner, 2026-12-25: common on five-bus maps, where the search is long).
  // The search's score so far is noted while the network is on the map
  // (notePreview, from the score box's preview), and the network is kept
  // with it once an edit replaces it (flushPendingTry) -- if it stood for
  // TRY_STOOD_MS, so that the allocations passed through on the way to
  // another network are not all kept. The shown score only ever improves
  // (search G), so the kept one is a floor: "at least 84.2%".
  const TRY_STOOD_MS = 1500;
  let pendingTry = null;
  function notePreview(preview) {
    if (!(Number.isFinite(preview) && preview > 0)) return;
    const progress = typeof PLAYER_TIMETABLE_SEARCH_PROGRESS !== "undefined" ? PLAYER_TIMETABLE_SEARCH_PROGRESS : null;
    // An unfinished network's score is not a try (rememberCurrentSolution).
    if (!progress || progress.unfinished) return;
    const replacing = typeof window !== "undefined" ? window.GoodServiceReplaceNetwork : null;
    if (replacing && replacing.pending()) return;
    const signature = currentNetworkSignature();
    if (!signature) return;
    if (pendingTry && pendingTry.level === currentLevelIndex && pendingTry.signature === signature) {
      if (preview < pendingTry.snapshot.score) pendingTry.snapshot.score = preview;
      return;
    }
    const snapshot = snapshotCurrentSolution(preview);
    if (snapshot) pendingTry = { level: currentLevelIndex, signature: signature, snapshot: snapshot, since: Date.now() };
  }
  function flushPendingTry() {
    const waiting = pendingTry;
    if (!waiting) return;
    if (waiting.level !== currentLevelIndex) { pendingTry = null; return; }
    if (waiting.signature === currentNetworkSignature()) return;   // still on the map
    pendingTry = null;
    if (Date.now() - waiting.since < TRY_STOOD_MS) return;
    const history = solutionHistoryByLevel[currentLevelIndex] || (solutionHistoryByLevel[currentLevelIndex] = []);
    const known = history.find(function(entry) { return entry.signature === waiting.signature; });
    if (known) {
      // Put back and searched further than the first time: the better floor.
      if (!known.provisional || !(waiting.snapshot.score < known.score)) return;
      history.splice(history.indexOf(known), 1);
      known.score = waiting.snapshot.score;
      insertTriedNetwork(history, known);
      return;
    }
    waiting.snapshot.provisional = true;
    insertTriedNetwork(history, waiting.snapshot);
  }
  ["setProvisionalScore", "setProvisionalMinutes"].forEach(function(name) {
    // Both take the preview's minutes: (par, preview, ...) and (preview, ...).
    const at = name === "setProvisionalScore" ? 1 : 0;
    if (typeof window[name] !== "function") return;
    const original = window[name];
    window[name] = function() {
      const result = original.apply(this, arguments);
      try { notePreview(Number(arguments[at])); } catch (err) { console.error(err); }
      return result;
    };
  });

  if (typeof drawStopNode === "function") {
    const originalDrawStopNode = drawStopNode;
    drawStopNode = function(svgEl, nodeId, valid) {
      originalDrawStopNode(svgEl, nodeId, valid);
      const g = svgEl.lastElementChild;
      if (!g) return;
      const placeSub = g.querySelector(".node-sublabel");
      if (placeSub) placeSub.remove();
      fitLayoverLabels(g, nodeId);
    };
  }

  if (typeof renderMap === "function") {
    const originalRenderMap = renderMap;
    renderMap = function() {
      originalRenderMap();
      roundRenderedRouteTurns(svg);
      if (!drawing) alignFrequencyArrowsToRoundedRoutes(svg);
      drawPlaceLabels(svg);
      if (typeof raiseFrontRoute === "function") raiseFrontRoute(svg);
    };
  }

  if (typeof renderODPanel === "function") {
    const originalRenderODPanel = renderODPanel;
    renderODPanel = function() {
      originalRenderODPanel();
      drawODLoadMap();
    };
  }

  if (typeof renderControls === "function") {
    const originalRenderControls = renderControls;
    // renderControls() is now async (it awaits computeScore()'s chunked
    // timetable search -- see game_with_real_city-8.html's DECISIONS.md
    // entry on the network-completion freeze fix). Calling it here without
    // awaiting meant rememberCurrentSolution() always ran against whatever
    // scoreNum showed at the SYNCHRONOUS instant this wrapper started --
    // the "..." pending placeholder, never the real resolved score -- so no
    // tried network was ever recorded again after that change (confirmed
    // live: drawing and scoring a certified network left the "Tried
    // networks" panel at 0 cards). Must await the real result first.
    renderControls = async function() {
      // Every edit comes through here: keep the network it replaced, if that
      // one was still being scored.
      flushPendingTry();
      await originalRenderControls();
      rememberCurrentSolution();
      if (!timetablePanel.classList.contains("hidden")) renderTimetablePanel();
    };
  }

  if (typeof loadLevel === "function") {
    const originalLoadLevel = loadLevel;
    // loadLevel() is now async (it awaits verifyParWitness()'s chunked
    // timetable search -- see the network-completion freeze fix). The
    // history reset above is synchronous and already correct either way
    // (it clears state for the incoming level before that level's own data
    // is even read), but not awaiting the real level load left this
    // wrapper's own returned promise resolving before PAR was actually
    // verified -- fragile for any future caller that awaits loadLevel()
    // expecting the level to be fully ready.
    loadLevel = async function(idx) {
      pendingTry = null;
      solutionHistoryByLevel[idx] = [];
      solutionOrdinalCounterByLevel[idx] = 0;
      triedNetworkResets += 1;
      timetablePanel.classList.add("hidden");
      const result = await originalLoadLevel(idx);
      notifyTriedNetworks();
      return result;
    };
  }

  if (typeof renderMap === "function") renderMap();

  function hideHoverTile() {
    const marker = document.getElementById("routeHoverTile");
    if (marker) marker.remove();
    hideHoverPreview();
  }

  // The part of the route a tap would add, dimmed, under the hover circle
  // (owner, 2026-11-28). It comes from the same search that places the
  // circle, so it costs one path update per answered search.
  function hideHoverPreview() {
    const preview = document.getElementById("routeHoverPreview");
    if (preview) preview.remove();
  }
  function showHoverPreview(tiles, colour, marker, key) {
    let preview = document.getElementById("routeHoverPreview");
    if (!preview) {
      preview = document.createElementNS("http://www.w3.org/2000/svg", "path");
      preview.setAttribute("id", "routeHoverPreview");
      preview.setAttribute("class", "route-hover-preview");
      preview.setAttribute("fill", "none");
      preview.setAttribute("stroke-width", "3");
      preview.setAttribute("stroke-dasharray", "6 5");
      preview.setAttribute("stroke-opacity", "0.45");
      preview.setAttribute("pointer-events", "none");
    }
    // Under the circle, so the circle stays on top of its own route.
    if (preview.parentNode !== marker.parentNode || preview.nextSibling !== marker) marker.parentNode.insertBefore(preview, marker);
    preview.setAttribute("stroke", colour);
    preview.dataset.key = key;
    preview.setAttribute("d", tiles.map(function(t, i) {
      const c = cellCenter(t[0], t[1]);
      return (i ? "L" : "M") + c.x.toFixed(1) + " " + c.y.toFixed(1);
    }).join(" "));
  }

  function routeDrawMarkerRadius() {
    try {
      const ctm = (typeof cachedScreenCTM === "function" ? cachedScreenCTM(svg) : svg.getScreenCTM());
      if (!ctm) return 7;
      const scale = (Math.hypot(ctm.a, ctm.b) + Math.hypot(ctm.c, ctm.d)) / 2;
      return scale > 0 && Number.isFinite(scale) ? 7 / scale : 7;
    } catch (_) {
      return 7;
    }
  }

  let routeDrawHoverCache = null;
  let routeDrawHoverSearchToken = 0;

  function cancelRouteDrawHoverSearch() {
    routeDrawHoverSearchToken++;
    routeDrawHoverCache = null;
  }

  function routeDrawPotentialPath(tile) {
    if (!drawing || !tile) return Promise.resolve(null);
    const drawingRef = drawing;
    const prefixLen = drawingRef.tileSeq.length;
    const key = tile[0] + "," + tile[1];
    if (routeDrawHoverCache &&
        routeDrawHoverCache.drawing === drawingRef &&
        routeDrawHoverCache.prefixLen === prefixLen &&
        routeDrawHoverCache.key === key) {
      return routeDrawHoverCache.promise;
    }

    const token = ++routeDrawHoverSearchToken;
    const seq = drawingRef.tileSeq.slice();
    const start = seq[0];
    const existingIdx = seq.findIndex(function(t) {
      return t[0] === tile[0] && t[1] === tile[1];
    });

    // A street the draft uses on one lane: the same choice a tap makes
    // (tapStreetChoice): cut back, or extend to the other lane.
    if (typeof tapStreetTwins === "function" && tapStreetTwins(tile[0], tile[1], drawingRef)) {
      const streetCache = { drawing: drawingRef, prefixLen: prefixLen, key: key, promise: null };
      routeDrawHoverCache = streetCache;
      const streetStale = function() {
        return token !== routeDrawHoverSearchToken || drawing !== drawingRef || drawingRef.tileSeq.length !== prefixLen;
      };
      streetCache.promise = tapStreetChoice(tile[0], tile[1], streetStale).then(function(choice) {
        if (streetStale() || routeDrawHoverCache !== streetCache || !choice) return null;
        if (choice.path) {
          const last = choice.path[choice.path.length - 1];
          return { path: seq.concat(choice.path.map(function(t) { return [t[0], t[1]]; })), target: [last[0], last[1]], from: seq.length };
        }
        return { path: seq.slice(0, choice.cutIdx + 1), target: seq[choice.cutIdx], from: choice.cutIdx };
      }).catch(function() { return null; });
      return streetCache.promise;
    }

    let immediatePath = null;
    if (tile[0] === start[0] && tile[1] === start[1]) {
      // Closing is intentionally not pre-searched on hover: exact closure can
      // be expensive and belongs to the click itself. The existing draft line
      // is still the only route currently implied by hovering the start.
      immediatePath = seq.slice();
    } else if (existingIdx !== -1) {
      const cell = cellAt(tile[0], tile[1]);
      const stop = STOP_TILE_TO_NAME[tile[0] + "," + tile[1]] || null;
      if (!(cell && isJunctionCell(cell) && !stop)) {
        // Clicking an ordinary already-used tile shortens to it.
        immediatePath = seq.slice(0, existingIdx + 1);
      }
    }

    const cache = {
      drawing: drawingRef,
      prefixLen: prefixLen,
      key: key,
      promise: null
    };
    routeDrawHoverCache = cache;

    // Closing the loop arrives at the start in its own lane's direction, the
    // draft's first step; never the draft's distant last step (third review of
    // #334).
    const closingDir = seq.length > 1 ? [seq[1][0] - seq[0][0], seq[1][1] - seq[0][1]] : null;
    if (immediatePath) {
      // from: where the part of the path the tap would add begins.
      const closing = tile[0] === start[0] && tile[1] === start[1];
      cache.promise = Promise.resolve({ path: immediatePath, target: tile, from: immediatePath.length - 1,
                                        dir: closing ? closingDir : undefined });
      return cache.promise;
    }

    // The same choice a real tap makes (laneSnapCandidates, 2026-11-21): the
    // marker previews the lane the route will take, not the tapped lane.
    const onRoute = function(t) { return seq.some(function(s) { return s[0] === t[0] && s[1] === t[1]; }); };
    let candidates = [tile];
    // Distance only where the tap snaps (off the route, several lanes), as in
    // onTileClickCooperative; otherwise the tap's fastest drive (review of #341).
    let snapped = false;
    // Only a tile off the route snaps, as in the tap handler: a tile already
    // on the draft (a junction revisit) keeps its exact meaning (second
    // review of #334).
    if (existingIdx === -1 && typeof laneSnapCandidates === "function") {
      const lanes = laneSnapCandidates(tile[0], tile[1]);
      if (lanes.length > 1) {
        if (drawingRef.stopsVisited.size >= 2 && lanes.some(function(t) { return t[0] === start[0] && t[1] === start[1]; })) {
          cache.promise = Promise.resolve({ path: seq.slice(), target: start, from: seq.length - 1, dir: closingDir });
          return cache.promise;
        }
        candidates = lanes.filter(function(t) { return !onRoute(t); });
        snapped = true;
      }
    }

    // Hover preview must never monopolize the UI thread. Use the same
    // cooperative local-only pathfinder as a real drawing click, and cancel
    // it as soon as the pointer moves to another snapped tile or the draft
    // route changes underneath it.
    if (typeof findFastestFeasibleTilePathToAsync !== "function") {
      cache.promise = Promise.resolve(null);
      return cache.promise;
    }
    const stale = function() {
      return token !== routeDrawHoverSearchToken ||
        drawing !== drawingRef ||
        drawingRef.tileSeq.length !== prefixLen;
    };
    cache.promise = (async function() {
      if (!candidates.length) return null;
      // One search for every candidate, as a real tap: the first one reached
      // is the shortest drive (review of #334; by distance, owner 2026-11-21).
      const best = await findFastestFeasibleTilePathToAsync(candidates[0][0], candidates[0][1], false, stale, false, candidates.slice(1), snapped);
      if (stale() || routeDrawHoverCache !== cache || !best || !best.length) return null;
      const last = best[best.length - 1];
      return { path: seq.concat(best.map(function(t) { return [t[0], t[1]]; })), target: [last[0], last[1]], from: seq.length };
    })().catch(function() { return null; });
    return cache.promise;
  }

  function routeDrawMarkerPoint(tile, clientX, clientY, path) {
    let point = null;
    try {
      point = typeof window.clientToSvgPoint === "function"
        ? window.clientToSvgPoint(svg, clientX, clientY) : null;
    } catch (_) {}
    if (!point) return cellCenter(tile[0], tile[1]);

    try {
      if (path && typeof window.routeEditClosestPointOnPath === "function") {
        const projected = window.routeEditClosestPointOnPath(point, path);
        if (projected) return projected;
      }
    } catch (_) {}

    // While the cooperative prospective search is still running, keep the
    // marker on the snapped target rather than blocking pointermove.
    return cellCenter(tile[0], tile[1]);
  }

  svg.addEventListener("pointerdown", function() {
    if (drawing) cancelRouteDrawHoverSearch();
  });

  svg.addEventListener("pointermove", function(e) {
    if (!drawing) { cancelRouteDrawHoverSearch(); hideHoverTile(); return; }
    const tile = (window.schematicTapStop && window.schematicTapStop(e.clientX, e.clientY, e.pointerType)) ||
      clientToTile(svg, e.clientX, e.clientY);
    if (!tile) { cancelRouteDrawHoverSearch(); hideHoverTile(); return; }
    const cell = cellAt(tile[0], tile[1]);
    if (!cell || cell.surfaceType !== SURFACE_ROAD) {
      cancelRouteDrawHoverSearch();
      hideHoverTile();
      return;
    }

    // A circle on the lane the route will take, with an arrow for the way
    // the bus will travel there (owner, 2026-11-21).
    let marker = document.getElementById("routeHoverTile");
    if (!marker || String(marker.tagName || "").toLowerCase() !== "g") {
      if (marker) marker.remove();
      const NS = "http://www.w3.org/2000/svg";
      marker = document.createElementNS(NS, "g");
      marker.setAttribute("id", "routeHoverTile");
      marker.setAttribute("pointer-events", "none");
      const ring = document.createElementNS(NS, "circle");
      ring.setAttribute("class", "route-hover-ring");
      ring.setAttribute("fill", "var(--bg,#111310)");
      ring.setAttribute("fill-opacity", "0.9");
      ring.setAttribute("stroke-width", "2");
      ring.setAttribute("vector-effect", "non-scaling-stroke");
      marker.appendChild(ring);
      const arrow = document.createElementNS(NS, "polygon");
      arrow.setAttribute("class", "route-hover-arrow");
      arrow.setAttribute("points", "-0.45,-0.42 0.5,0 -0.45,0.42");
      arrow.style.display = "none";
      marker.appendChild(arrow);
      // Hidden until it is placed: on a two-lane street that waits for the
      // search, so the circle never shows on the wrong lane first.
      marker.style.visibility = "hidden";
      svg.appendChild(marker);
    }
    // The draft's colour: the one the route will get when it is closed.
    const colour = typeof draftRouteColor === "function" ? draftRouteColor() : "#EAF2F5";
    const ring = marker.querySelector(".route-hover-ring"), arrow = marker.querySelector(".route-hover-arrow");
    ring.setAttribute("stroke", colour);
    arrow.setAttribute("fill", colour);
    const place = function(point, r, dir) {
      marker.style.visibility = "";
      ring.setAttribute("cx", point.x.toFixed(1));
      ring.setAttribute("cy", point.y.toFixed(1));
      ring.setAttribute("r", r.toFixed(2));
      if (dir) {
        const ang = Math.atan2(dir[1], dir[0]) * 180 / Math.PI;
        arrow.setAttribute("transform", "translate(" + point.x.toFixed(1) + "," + point.y.toFixed(1) + ") rotate(" + ang.toFixed(0) + ") scale(" + r.toFixed(2) + ")");
        arrow.style.display = "";
      } else {
        arrow.style.display = "none";
      }
    };

    const clientX = e.clientX, clientY = e.clientY;
    const key = tile[0] + "," + tile[1];
    // A tile on a two-lane street may snap to the lane across the road, so
    // the circle waits for the search instead of first showing on the
    // hovered lane and then jumping (owner, 2026-11-22). Until then it stays
    // where it was. A tile on the draft, or with one lane, can't snap, so the
    // circle moves there at once.
    const onDraft = drawing.tileSeq.some(function(t) { return t[0] === tile[0] && t[1] === tile[1]; });
    const mayFlip = (!onDraft && typeof laneSnapCandidates === "function" && laneSnapCandidates(tile[0], tile[1]).length > 1) ||
      (typeof tapStreetTwins === "function" && !!tapStreetTwins(tile[0], tile[1], drawing));
    if (!mayFlip) {
      place(cellCenter(tile[0], tile[1]), routeDrawMarkerRadius(), null);
      // The circle has moved on, so a preview of another tile's route would
      // now point the wrong way until the search answers (review of #387).
      // On a tile that may snap, both stay at the previous target instead.
      const preview = document.getElementById("routeHoverPreview");
      if (preview && preview.dataset.key !== key) hideHoverPreview();
    }

    const pending = routeDrawPotentialPath(tile);
    pending.then(function(result) {
      const current = routeDrawHoverCache;
      // Only the search still current may place the circle: leaving a tile
      // and coming back starts a new search with the same key, and the
      // cancelled one's null must not draw the fallback (review of #351).
      if (!drawing || !current || current.promise !== pending ||
          current.drawing !== drawing ||
          current.prefixLen !== drawing.tileSeq.length ||
          current.key !== key) return;
      if (!document.getElementById("routeHoverTile")) return;
      // No route there: show the hovered tile, without an arrow, and no preview.
      if (!result) { hideHoverPreview(); if (mayFlip) place(cellCenter(tile[0], tile[1]), routeDrawMarkerRadius(), null); return; }
      // The circle stays on the previewed route, which ends on the lane the
      // tap will take; the arrow shows the bus's direction at that point.
      const path = result.path;
      const point = routeDrawMarkerPoint(result.target, clientX, clientY, path);
      // Only the steps the tap would add count, never an earlier pass through
      // the same tile (second review of #334).
      let dir = result.dir !== undefined ? result.dir : null, nearest = Infinity;
      for (let i = Math.max(1, result.from || 1); result.dir === undefined && i < path.length; i++) {
        const c = cellCenter(path[i][0], path[i][1]), d = Math.hypot(c.x - point.x, c.y - point.y);
        if (d < nearest && (path[i][0] !== path[i - 1][0] || path[i][1] !== path[i - 1][1])) {
          nearest = d; dir = [path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]];
        }
      }
      place(point, routeDrawMarkerRadius(), dir);
      // The steps a tap would add, from the draft's current end. Only when
      // the path goes past the draft: a hover on the draft (cut back) or on
      // the start (close) adds no new road to show.
      const drawn = drawing.tileSeq.length;
      if (path.length > drawn) showHoverPreview(path.slice(drawn - 1), colour, marker, key);
      else hideHoverPreview();
    });
  });
  svg.addEventListener("pointerleave", function() { cancelRouteDrawHoverSearch(); hideHoverTile(); });
});
