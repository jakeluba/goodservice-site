/* The course's map pool (DECISIONS.md 2026-12-26, "A pool behind the course").

   A solved map is remembered, so a second run of the same course is spoiled
   (owner, 2026-12-24). The course itself stays what maps/course.js lists: a
   first run plays exactly those maps, in that order. A map of it can have
   stand-ins here, maps of the same level that may take its place. When the
   player starts over (Settings > Reset progress), each such place draws
   again, from the maps this player has not had yet while there are any.

   Loaded before maps/index.js, which then loads only the maps of this run:
   the course's own without the replaced ones, and the stand-ins drawn.
   maps/course.js puts the stand-ins in their places. Positions in the course
   (maps/progress.js) keep their meaning: a place is the same place whichever
   map fills it.

   A stuck player can be given an easier map instead (owner, 2026-12-29;
   DECISIONS.md, "The easier map takes the stuck map's place"): the maps are
   sorted by difficulty below, and a spare map that lies between the hardest
   map the player has passed and the one they are stuck on takes the stuck
   map's place for the rest of this run, as a stand-in does. The stuck map
   leaves the run; passing the easier one opens the map after.
   maps/hint-ladder.js offers it.

   Not in the web demo (its maps are fixed, maps/demo.js), nor in the tools'
   tier mode or free play, which load their maps their own way. */

// Stand-ins by the course map they can replace. A two-bus map with first-run
// tips (up to COURSE_TIPS_LAST, maps/course.js) has none: the tips are
// written for that map. Level 1's tips are worked out from the network on
// any one-bus map, so its second map has stand-ins (owner, 2026-12-27): the
// three with many networks to draw and two that pass. Its first, 1005, is
// the one with two networks only (owner, 2026-12-29).
const COURSE_STAND_INS = {
  "1004": ["1003", "1006"],
};
// A place whose stand-ins have moved to another course map. Until 2026-12-29
// 1003 and 1006 stood in for 1005, the second map then; a run drawn then
// keeps its stand-in, as 1004's (review of #627: the player on 1003 was put
// on 1005 and 1003 was no longer loaded).
const COURSE_STAND_INS_MOVED = { "1005": "1004" };
// Spare maps: in no run until a stuck player is given one in the stuck map's
// place. A spare map needs what a course map needs (trip limits, starting
// traffic, a bake) and a place in COURSE_BY_DIFFICULTY, and is no stand-in.
// When one is taken out again, the place it held is the course's own map
// again, as with a stand-in.
const COURSE_SPARE = [
];
// Every map the course can load, a list a level (one fleet size each, as in
// maps/course.js), from the easiest to the hardest. The measure is the
// network a player draws after Level 1, one loop with every bus on it:
// tools/loop-pass.cjs plays the map's twelve best-scoring loops in the game,
// three times each, and the easier map is the one where the game passes more
// of those runs (docs/measurements/loop-pass/, read by
// diagnostics/single_loop_ease.js). Not the loops at 95%: a map is passed by
// its passengers, and a loop at 88% passes on one map where one at 98% does
// not on another. It is a stand-in for players' tries (the playtest log),
// which are to put it right. DECISIONS.md 2026-12-29, "The difficulty order
// by the game's own pass".
const COURSE_BY_DIFFICULTY = [
  ["1005", "1003", "1004", "1006"],
  ["2003", "2002", "2004", "2001", "2005"],
  ["3004", "3003", "3005", "3002", "3001"],
  ["4004", "4003", "4002"],
  ["5003", "5002"],
];
// Maps in the catalogue (maps/index.js) that are not in the course yet: the
// shipping tools reach them (bake, kerb trees, starting traffic, soak), the
// game does not load them. A new map waits here until it has its trip limits
// and lesson data and is given a place above.
const COURSE_UNPLACED = [
];

// One draw: for each course map with stand-ins, the map that fills its place
// in the next run. `current` is the last run's { courseMap: standIn };
// `seen` the maps this player has had, the one played longest ago first.
// The map just played there is not drawn again. A map not seen yet goes
// before a seen one (any of them); with every map seen it is the one played
// longest ago, so a place goes round all its maps before one comes back.
// Returns the new swaps (a place filled by its own course map has no entry).
function drawCourseSwaps(standIns, current, seen, random) {
  const swaps = {}, had = {};
  (seen || []).forEach(function(id, i) { had[String(id)] = i + 1; });
  Object.keys(standIns).sort().forEach(function(courseMap) {
    const all = [courseMap].concat(standIns[courseMap].map(String));
    const last = current && current[courseMap] ? String(current[courseMap]) : courseMap;
    let from = all.filter(function(id) { return id !== last; });
    if (!from.length) return;
    const fresh = from.filter(function(id) { return !had[id]; });
    const pick = fresh.length ? fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))] :
      from.reduce(function(a, b) { return had[b] < had[a] ? b : a; });
    if (pick !== courseMap) swaps[courseMap] = pick;
  });
  return swaps;
}

// The easier map for a player stuck on `current`: a map of its level that
// lies between the hardest map they have passed that is easier than
// `current`, and `current`. It is a spare map, or a map of this run the
// player was moved past by a quick pass and has not passed (`behind`: the
// run's maps in the places before `current`, all open; maps/course-pace.js).
// Of several the middle one (the easier of two): halfway back (owner,
// 2026-12-30), so a player stuck on that one too is given one easier
// still. null when there is none, or nothing easier is passed. `levels` is
// COURSE_BY_DIFFICULTY, `lineup` the maps of this run and those it has left
// behind, `passed` a set of map ids.
function easierCourseMap(levels, spare, lineup, passed, current, behind) {
  const flat = [].concat.apply([], levels).map(String), at = flat.indexOf(String(current));
  const level = levels.find(function(l) { return l.map(String).indexOf(String(current)) >= 0; });
  if (at < 0 || !level) return null;
  let below = at - 1;
  while (below >= 0 && !passed[flat[below]]) below--;
  if (below < 0) return null;
  const run = (lineup || []).map(String), own = level.map(String), free = (spare || []).map(String), open = (behind || []).map(String);
  const from = flat.slice(below + 1, at).filter(function(id) {
    return own.indexOf(id) >= 0 && (open.indexOf(id) >= 0 || (free.indexOf(id) >= 0 && run.indexOf(id) < 0));
  });
  return from.length ? from[Math.floor((from.length - 1) / 2)] : null;
}

const GoodServiceCoursePool = (function() {
  "use strict";
  const KEY = "goodService.course.pool.v1";
  const DEMO = typeof DEMO_BUILD !== "undefined" && !!DEMO_BUILD;
  const isSpare = {}, levelOf = {}, standIn = {}, unplaced = {};
  COURSE_SPARE.forEach(function(id) { isSpare[String(id)] = true; });
  COURSE_BY_DIFFICULTY.forEach(function(level, i) { level.forEach(function(id) { levelOf[String(id)] = i; }); });
  Object.keys(COURSE_STAND_INS).forEach(function(courseMap) { COURSE_STAND_INS[courseMap].forEach(function(id) { standIn[String(id)] = true; }); });
  COURSE_UNPLACED.forEach(function(id) { unplaced[String(id)] = true; });
  // A run: `swaps`, the map in each place that is not the course's own (a
  // stand-in drawn at the run's start, or an easier map given since);
  // `left`, the maps a stuck player has left behind in it; `seen`, the maps
  // played in the runs before.
  function read() {
    if (DEMO) return { swaps: {}, seen: [], left: [] };
    try {
      const data = JSON.parse(window.localStorage.getItem(KEY) || "null");
      const out = { swaps: {}, seen: [], left: [] };
      if (!data || typeof data !== "object") return out;
      if (Array.isArray(data.seen)) out.seen = data.seen.map(String);
      if (Array.isArray(data.left)) data.left.forEach(function(id) { if (out.left.indexOf(String(id)) < 0) out.left.push(String(id)); });
      // A stand-in or a spare map that has left the pool since is forgotten:
      // its place is the course's own map again. A spare map fills a place
      // of its own level only, and one place.
      const standsFor = function(courseMap, pick) { return (COURSE_STAND_INS[courseMap] || []).map(String).indexOf(pick) >= 0; };
      const given = function(courseMap, pick) {
        return isSpare[pick] && levelOf[pick] != null && levelOf[pick] === levelOf[courseMap] && !isSpare[courseMap] && !standIn[courseMap] &&
          !Object.keys(out.swaps).some(function(k) { return out.swaps[k] === pick; });
      };
      if (data.swaps && typeof data.swaps === "object") Object.keys(data.swaps).forEach(function(courseMap) {
        const pick = String(data.swaps[courseMap]), moved = COURSE_STAND_INS_MOVED[courseMap];
        if (standsFor(courseMap, pick) || given(courseMap, pick)) out.swaps[courseMap] = pick;
        else if (moved && standsFor(moved, pick) && !(data.swaps[moved] && standsFor(moved, String(data.swaps[moved])))) out.swaps[moved] = pick;
      });
      return out;
    } catch (err) { return { swaps: {}, seen: [], left: [] }; }
  }
  // What makes a run: the map in each place.
  function lineupOf(run) { return JSON.stringify(Object.keys(run.swaps).sort().map(function(k) { return [k, run.swaps[k]]; })); }
  // The run this page was loaded with: a later draw needs a reload to load
  // its maps.
  const loaded = read();
  // The place a map of this run fills: the course's own map there.
  function placeOf(mapId) {
    const id = String(mapId), k = Object.keys(loaded.swaps).filter(function(courseMap) { return loaded.swaps[courseMap] === id; })[0];
    return k || (loaded.swaps[id] ? null : id);
  }
  return {
    // Whether the course loads this catalogue map in this run.
    loads: function(mapId) {
      const id = String(mapId);
      if (unplaced[id]) return false;
      if (standIn[id] || isSpare[id]) return Object.keys(loaded.swaps).some(function(courseMap) { return loaded.swaps[courseMap] === id; });
      return !loaded.swaps[id];
    },
    // The map filling a course map's place in this run.
    inPlaceOf: function(courseMap) { return loaded.swaps[String(courseMap)] || String(courseMap); },
    // The easier map for a player stuck on `current`, or null (see
    // easierCourseMap). `lineup`: this run's maps; `passed`: a set of ids;
    // `behind`: the run's maps in the places before `current`. A map of the
    // run is gone back to; a spare map is given `current`'s place
    // (giveEasier). Never a map the player has left behind in this run.
    easier: function(current, lineup, passed, behind) {
      if (DEMO || placeOf(current) == null) return null;
      return easierCourseMap(COURSE_BY_DIFFICULTY, COURSE_SPARE, (lineup || []).map(String).concat(loaded.left), passed || {}, current, behind);
    },
    // Gives `map` the place of `current` for the rest of this run. True when
    // stored: the page must then be loaded again, as its maps have changed.
    giveEasier: function(current, map) {
      const id = String(map), place = placeOf(current);
      if (DEMO || !isSpare[id] || place == null || levelOf[id] == null || levelOf[id] !== levelOf[place] || isSpare[place] || standIn[place]) return false;
      if (Object.keys(loaded.swaps).some(function(k) { return loaded.swaps[k] === id; })) return false;
      const now = read();
      if (lineupOf(now) !== lineupOf(loaded)) return false;
      now.swaps[place] = id;
      if (now.left.indexOf(String(current)) < 0) now.left.push(String(current));
      try { window.localStorage.setItem(KEY, JSON.stringify(now)); } catch (err) { return false; }
      return true;
    },
    // A new run: `played` are the maps the player had open in the last one.
    // True when the maps of the course change, so the page must be loaded
    // again. With no stand-ins and no easier map given nothing is drawn or
    // stored.
    newRun: function(played) {
      if (DEMO) return false;
      const now = read(), seen = now.seen.slice();
      if (!Object.keys(COURSE_STAND_INS).length && !Object.keys(now.swaps).length && !Object.keys(loaded.swaps).length) return false;
      // Kept in the order played: a map played again moves to the end.
      (played || []).forEach(function(id) {
        const at = seen.indexOf(String(id));
        if (at >= 0) seen.splice(at, 1);
        seen.push(String(id));
      });
      // Only the places with stand-ins are drawn: a place an easier map held
      // is the course's own map again, and nothing is left behind yet.
      const swaps = drawCourseSwaps(COURSE_STAND_INS, now.swaps, seen, Math.random);
      const next = { swaps: swaps, seen: seen, left: [] };
      try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch (err) { return false; }
      return lineupOf(next) !== lineupOf(loaded);
    },
    // Whether the stored run is still the one this page loaded. After a
    // reset in another tab drew other maps, or an easier map was given
    // there, this page's positions are of another lineup (review of #621).
    // Storage that cannot be read says nothing of another run: the page
    // goes on as it was.
    sameRun: function() {
      if (DEMO) return true;
      try { window.localStorage.getItem(KEY); } catch (err) { return true; }
      return lineupOf(read()) === lineupOf(loaded);
    },
  };
})();
