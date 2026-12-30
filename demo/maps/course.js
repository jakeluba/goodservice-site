/* The course (RELEASE_PLAN.md, "Level course"; DECISIONS.md, "The course as
   ordered map lists"). Each level is an ordered list of maps, played in turn:
   passing a map unlocks the next, and the last map of a level opens the next
   level (owner, 2026-11-23). A quick pass opens a map further on
   (maps/course-pace.js; owner, 2026-12-30).

   A level is the maps of one fleet size (owner, 2026-12-08: no level teaches
   a lesson of its own any more; a lesson is shown when the player's network
   breaks its rule, maps/route-notes.js). The order of the maps is as before:
   until then Levels 2-6 were named after five rules and held 3, 1, 2, 2 and 2
   of these maps. A level's `name` shows in the level select (maps/menu.js).

   Loaded after every map file (maps/index.js). It rebuilds LEVEL_POOLS in
   course order, one map per entry: the game's level index is a position in
   the course, and COURSE_ENTRIES[i] says which level and which map of it that
   is. */
const COURSE = [
  // Two maps (owner, 2026-12-27, -29). The first has two networks a player
  // can draw through every place, and both pass (1005: its roads allow one
  // way round). The second has seven: two pass, and a loop that also calls
  // at a place's other stop runs less often and scores 53% to 65%. 1003
  // and 1006 are 1004's stand-ins (maps/course-pool.js): 7 and 11 networks.
  { name: "Basics", maps: ["1005", "1004"] },
  // The tips run through the first three (COURSE_TIPS_LAST below), in the
  // order they were written for.
  { name: "Two buses", maps: ["2001", "2002", "2003", "2004", "2005"] },
  // From here the easier map first (owner, 2026-12-29; DECISIONS.md "Levels
  // 3 to 5 are played easier map first"): the order of COURSE_BY_DIFFICULTY
  // (maps/course-pool.js). Until then 3001, the hardest three-bus map, came
  // second, and 4002 and 5002, the hardest of theirs, first.
  { name: "Three buses", maps: ["3004", "3003", "3005", "3002", "3001"] },
  { name: "Whole city, 4 buses", maps: ["4004", "4003", "4002"] },
  { name: "Whole city, 5 buses", maps: ["5003", "5002"] },
];
// This run's stand-ins take their places (maps/course-pool.js), and so does
// an easier map given to a stuck player: the list above is the course of a
// first run, and the places stay the same places.
if (typeof GoodServiceCoursePool !== "undefined") COURSE.forEach(function(level) {
  level.maps = level.maps.map(function(id) { return GoodServiceCoursePool.inPlaceOf(id); });
});
// The first-run tips (maps/tutorial.js) run up to this map. From the next map
// on the player gets the notes and the lessons (maps/route-notes.js) and the
// help for a stuck player (maps/hint-ladder.js) instead.
let COURSE_TIPS_LAST = "2003";

// The web demo (maps/demo.js) keeps only its maps, each level's in the order
// DEMO_MAPS lists them (owner, 2026-12-13: the demo's Level 2 starts on the
// easier 2003). A level with none of them is shown locked in the level
// select ("Full game"), so the demo's levels must come first. The tips run
// up to the last demo map that the full game's tips cover. COURSE_DEMO: the
// full game's counts, those levels' names, and how many maps of each level
// (the demo's, then the left-out ones) only the full game has (`more`; null
// outside the demo). The full game's maps are the course's and their
// stand-ins (maps/course-pool.js); `more` counts places in the level select.
const COURSE_DEMO = typeof DEMO_BUILD !== "undefined" && DEMO_BUILD ? (function() {
  const full = { fullLevels: COURSE.length, fullMaps: 0, locked: [], more: [] };
  const kept = [], tips = [];
  let inTips = true;
  COURSE.forEach(function(level) {
    full.fullMaps += level.maps.length;
    if (typeof COURSE_STAND_INS !== "undefined") level.maps.forEach(function(id) { full.fullMaps += (COURSE_STAND_INS[id] || []).length; });
    level.maps.forEach(function(id) { if (inTips) tips.push(id); if (id === COURSE_TIPS_LAST) inTips = false; });
    const maps = DEMO_MAPS.filter(function(id) { return level.maps.indexOf(id) >= 0; });
    full.more.push(level.maps.length - maps.length);
    if (!maps.length) { full.locked.push(level.name); return; }
    if (full.locked.length) throw new Error("Demo level " + level.name + " comes after a level without demo maps");
    kept.push({ name: level.name, maps: maps });
  });
  COURSE.length = 0;
  kept.forEach(function(level) { COURSE.push(level); });
  kept.forEach(function(level) { level.maps.forEach(function(id) { if (tips.indexOf(id) >= 0) COURSE_TIPS_LAST = id; }); });
  return full;
})() : null;

const COURSE_ENTRIES = [];
(function() {
  const byId = {};
  LEVEL_POOLS.forEach(function(pool) {
    pool.forEach(function(spec) {
      if (byId[spec.mapId]) throw new Error("Map " + spec.mapId + " is registered twice");
      byId[spec.mapId] = spec;
    });
  });
  const used = {};
  COURSE.forEach(function(level, l) {
    if (!level.maps.length) throw new Error("Course level " + (l + 1) + " has no maps");
    level.maps.forEach(function(id, k) {
      if (!byId[id]) throw new Error("Course map " + id + " is not loaded (maps/index.js)");
      if (used[id]) throw new Error("Course map " + id + " is listed twice");
      used[id] = true;
      COURSE_ENTRIES.push({ level: l, map: k, maps: level.maps.length, mapId: id, name: level.name || "" });
    });
  });
  Object.keys(byId).forEach(function(id) {
    if (!used[id]) throw new Error("Map " + id + " is loaded but not in the course (maps/course.js)");
  });
  // In place: the game and its modules hold this array.
  LEVEL_POOLS.length = 0;
  COURSE_ENTRIES.forEach(function(e) { LEVEL_POOLS.push([byId[e.mapId]]); });
})();
// The course position of a map, for checks and tools: -1 if not in it.
function courseIndexOf(mapId) {
  return COURSE_ENTRIES.findIndex(function(e) { return e.mapId === String(mapId); });
}
// The tips at a course position: stage 0 on Level 1, 1 on the two-bus maps
// up to COURSE_TIPS_LAST, 2 after it (no tips); last: the stage's last map.
function courseTips(idx) {
  const e = COURSE_ENTRIES[idx], end = courseIndexOf(COURSE_TIPS_LAST);
  if (!e) return null;
  if (idx > end) return { stage: 2, last: false };
  return e.level === 0 ? { stage: 0, last: e.map === e.maps - 1 } : { stage: 1, last: idx === end };
}
