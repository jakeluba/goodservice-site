/* Saved progress (RELEASE_PLAN.md, M1 "Saved progress"; DECISIONS.md,
   "Saved progress"). One localStorage entry with a version key:

     goodService.progress.v2 = {
       version: 1,
       course: "course-2",     // which course the positions refer to (maps/course.js)
       unlocked: 0,           // highest course position the player may open
       current: 0,            // the course position last opened, resumed on reload
       maps: { "<mapId>": { best: <min>, matched: <bool>, tier: "pass"|"silver"|"gold" } },
       skipped: ["<mapId>"],   // maps opened past without a pass (maps/hint-ladder.js)
       settings: { colourBlind: <bool>, timetableOverlay: <bool>, ... },
       free: { reachedLevel: 0,   // furthest course level open (0-based), for free play's unlocking
               maps: { "<freeMapId>": { best: <min>, ahead: <bool>, stamp: <map data> } } }   // docs/FREE_PLAY.md
     }

   Best scores are kept per map ID, so they survive a change of course
   (levels as ordered map lists, M1). Level numbers are only trusted for the
   course they were saved under. Display and navigation only: nothing here
   feeds scoring. Every read and write is guarded, because storage can be
   missing or refused (private windows, a full disk, the harness). */
(function() {
  "use strict";
  // The tools' tier mode (?tiers=1, maps/index.js) numbers its levels
  // differently, so it keeps its own progress: a tool run on the same origin
  // never moves a player's place in the course (review of #360).
  const TIER_MODE = typeof tierModeRequested === "function" && (function() { try { return tierModeRequested(); } catch (err) { return false; } })();
  // The course's progress moved to a new key with course-2 (review of #388):
  // a tab still running the release before keeps writing the old key, and
  // must not overwrite a migrated save. The old key is read only while the
  // new one is absent, as the save to carry over.
  // The web demo (maps/demo.js) keeps its own progress, so a demo save and a
  // full game's save on the same origin never meet.
  const DEMO = typeof DEMO_BUILD !== "undefined" && !!DEMO_BUILD;
  const KEY = TIER_MODE ? "goodService.progress.tiers.v1" : DEMO ? "goodService.demo.progress.v1" : "goodService.progress.v2";
  const OLD_KEY = TIER_MODE || DEMO ? null : "goodService.progress.v1";
  const VERSION = 1;
  const HINT_KEY = "goodService.hints.v1";  // maps/hint-ladder.js
  const LESSON_KEY = "goodService.lessons.v1";  // maps/lesson-card.js
  // "tiers-1" was one random map per bus tier; "course-1" was the course of
  // ordered map lists (2026-11-23), "course-2" adds map 3005 (2026-11-29).
  // Positions saved under an unknown course are not trusted; best scores,
  // kept per map, carry over.
  const COURSE = "course-2";
  // The web demo's course is its map list (maps/demo.js). Its saves name the
  // list and keep it as `order`, so a later lineup carries a position over by
  // map ID instead of trusting a bare number (review of #422).
  // The order is the one the demo plays (COURSE_ENTRIES, in full-course
  // order), not DEMO_MAPS as listed, since positions index COURSE_ENTRIES
  // (second review of #422).
  const DEMO_ORDER = !DEMO ? null
    : typeof COURSE_ENTRIES !== "undefined" ? COURSE_ENTRIES.map(function(e) { return String(e.mapId); })
    : typeof DEMO_MAPS !== "undefined" ? DEMO_MAPS.map(String) : null;
  const SAVED_COURSE = DEMO_ORDER ? "demo:" + DEMO_ORDER.join(",") : COURSE;
  // The first staged web demo's lineup, saved before demos named theirs.
  const FIRST_DEMO_ORDER = ["1004", "2001", "2003", "3004"];
  // Earlier courses whose positions can be carried over, as their map order.
  // "course-1" is the order before map 3005 joined Level 7 (2026-11-29):
  // a saved position there is the same map's position now (review of #388).
  const OLD_COURSES = {
    "course-1": ["1004", "1003", "1005", "1006", "2001", "2002", "2003", "2004", "2005", "3004",
                 "3001", "3002", "3003", "4002", "4003", "4004", "5002", "5003"]
  };
  // A position in an old course, as a position in today's (-1 if lost).
  function carry(order, pos) {
    const id = order[pos];
    if (id == null || typeof courseIndexOf !== "function") return -1;
    try { return courseIndexOf(id); } catch (err) { return -1; }
  }
  // In the demo a map can leave the list: fall back to the nearest earlier
  // map of the old order that is still in it (-1 if none is).
  function carryBack(order, pos) {
    for (let p = Math.min(pos, order.length - 1); p >= 0; p--) {
      const at = carry(order, p);
      if (at >= 0) return at;
    }
    return -1;
  }

  function blank() {
    const out = { version: VERSION, course: SAVED_COURSE, unlocked: 0, current: 0, maps: {}, settings: {}, skipped: [], free: { reachedLevel: 0, maps: {} } };
    if (DEMO_ORDER) out.order = DEMO_ORDER.slice();
    return out;
  }
  function int(v) { return Number.isInteger(v) && v >= 0 ? v : 0; }
  // Parses the stored record. Returns null when storage can't be read at all,
  // so callers keep their in-memory copy instead.
  function readStored() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(KEY);
      if (raw === null && OLD_KEY) raw = window.localStorage.getItem(OLD_KEY);
    } catch (err) { return null; }
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (err) { data = null; }
    if (!data || typeof data !== "object" || data.version !== VERSION) return blank();
    const out = blank();
    out.maps = data.maps && typeof data.maps === "object" ? data.maps : {};
    out.settings = data.settings && typeof data.settings === "object" ? data.settings : {};
    // Free play's record does not depend on the course's positions.
    if (data.free && typeof data.free === "object")
      out.free = { reachedLevel: int(data.free.reachedLevel), maps: data.free.maps && typeof data.free.maps === "object" ? data.free.maps : {} };
    if (data.course === SAVED_COURSE) {
      out.unlocked = int(data.unlocked);
      out.current = Math.min(int(data.current), out.unlocked);
      out.skipped = Array.isArray(data.skipped) ? data.skipped.map(String) : [];
    } else if (!TIER_MODE && !DEMO && OLD_COURSES[data.course]) {
      // The furthest map open and the map last played stay the same maps.
      const order = OLD_COURSES[data.course];
      const unlocked = carry(order, Math.min(int(data.unlocked), order.length - 1));
      if (unlocked >= 0) {
        out.unlocked = unlocked;
        const current = carry(order, Math.min(int(data.current), int(data.unlocked), order.length - 1));
        out.current = current >= 0 ? Math.min(current, unlocked) : unlocked;
        out.skipped = Array.isArray(data.skipped) ? data.skipped.map(String) : [];
      }
    } else if (DEMO_ORDER && (Array.isArray(data.order) || data.course === COURSE)) {
      // An earlier demo lineup: the same maps keep their place. The first
      // staged demo (game e80fd105) saved "course-2" and no order; its maps
      // were FIRST_DEMO_ORDER (review of goodservice-site#2).
      const order = Array.isArray(data.order) ? data.order.map(String) : FIRST_DEMO_ORDER;
      const unlocked = carryBack(order, int(data.unlocked));
      if (unlocked >= 0) {
        out.unlocked = unlocked;
        const current = carryBack(order, Math.min(int(data.current), int(data.unlocked)));
        out.current = current >= 0 ? Math.min(current, unlocked) : unlocked;
        // A skipped map that left the demo can't be replayed, so it must not
        // block the next skip (second review of #422).
        out.skipped = (Array.isArray(data.skipped) ? data.skipped.map(String) : [])
          .filter(function(id) { return DEMO_ORDER.indexOf(id) >= 0; });
        // A reordered lineup (2003 before 2001, owner 2026-12-13): a map
        // already passed or skipped stays open, and a map the old lineup had not got
        // past, now behind the furthest open one and never passed, counts as
        // skipped, so the demo is not complete without it (review of #430).
        const done = function(id) { const e = out.maps[id]; return !!(e && (e.tier || e.matched)); };
        const reached = Math.min(int(data.unlocked), order.length);
        // A map skipped earlier stays open too, so its debt can be paid at
        // any time (second review of #430).
        DEMO_ORDER.forEach(function(id, i) { if (done(id) || out.skipped.indexOf(id) >= 0) out.unlocked = Math.max(out.unlocked, i); });
        // A passed map at the frontier opens the next, as a pass would (an
        // old tab saving after the new one: review of goodservice-site#3).
        while (out.unlocked < DEMO_ORDER.length - 1 && done(DEMO_ORDER[out.unlocked])) out.unlocked++;
        DEMO_ORDER.slice(0, out.unlocked).forEach(function(id) {
          const was = order.indexOf(id);
          if ((was < 0 || was >= reached) && !done(id) && out.skipped.indexOf(id) < 0) out.skipped.push(id);
        });
      }
    } else if (TIER_MODE && data.course === "course-1") {
      // Tier mode numbers its levels by bus tier: the course change moves none.
      out.unlocked = int(data.unlocked);
      out.current = Math.min(int(data.current), out.unlocked);
      out.skipped = Array.isArray(data.skipped) ? data.skipped.map(String) : [];
    }
    return out;
  }
  let state = readStored() || blank();
  // Every read and change starts from what is stored now, so another tab's
  // newer progress or reset is never overwritten by this tab's old copy
  // (review of #339). Without storage, the in-memory copy carries on.
  // Once a write fails (a full disk, storage that reads but refuses writes),
  // the in-memory copy is the only one that holds this session's progress,
  // so it is kept from then on (second review of #339).
  let memoryOnly = false;
  function fresh() {
    if (!memoryOnly) { const stored = readStored(); if (stored) state = stored; }
    return state;
  }
  // Memory-only also stops writing: if storage recovered later, this tab's
  // copy is stale and would overwrite other tabs' newer progress (third
  // review of #339).
  function save() {
    if (memoryOnly) return;
    try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) { memoryOnly = true; }
  }

  const api = {
    KEY: KEY,
    // The level to open on page load: the last one played, never past the
    // highest unlocked, and inside the course.
    startLevel: function(levelCount) {
      const last = Math.max(0, (int(levelCount) || 1) - 1);
      fresh();
      return Math.min(state.current, state.unlocked, last);
    },
    recordLevel: function(levelIndex) {
      fresh();
      if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > state.unlocked) return;
      if (state.current === levelIndex) return;
      state.current = levelIndex;
      save();
    },
    // After every valid score. A pass (maps/goals.js: pass, silver or gold)
    // unlocks the next map; each map keeps its best tier. Without a tier (an
    // older caller), a match counts as gold and nothing else as a pass.
    recordScore: function(levelIndex, mapId, travelTime, matched, levelCount, tier) {
      if (tier === undefined) tier = matched ? "gold" : null;
      // Happy passengers can pass a map before its network has a score
      // (DECISIONS.md 2026-12-20): a tier with no time keeps the best time.
      const timed = Number.isFinite(travelTime) && travelTime > 0;
      if (mapId == null || (!timed && !tier)) return;
      fresh();
      // A level the stored progress says is locked (another tab reset it)
      // records nothing (second review of #339).
      if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > state.unlocked) return;
      const id = String(mapId);
      const prev = state.maps[id];
      const rank = { pass: 1, silver: 2, gold: 3 };
      const prevTier = prev && rank[prev.tier] ? prev.tier : (prev && prev.matched ? "gold" : null);
      const bestTier = (rank[tier] || 0) > (rank[prevTier] || 0) ? tier : prevTier;
      const prevBest = prev && Number.isFinite(prev.best) ? prev.best : null;
      const entry = { best: !timed ? prevBest : prevBest !== null ? Math.min(prevBest, travelTime) : travelTime,
                      matched: !!(prev && prev.matched) || !!matched };
      if (entry.best === null) delete entry.best;
      if (bestTier) entry.tier = bestTier;
      let changed = !prev || entry.best !== prev.best || entry.matched !== !!prev.matched || entry.tier !== prev.tier;
      state.maps[id] = entry;
      if (tier) {
        const next = Math.min(levelIndex + 1, Math.max(0, (int(levelCount) || 1) - 1));
        if (next > state.unlocked) { state.unlocked = next; changed = true; }
      }
      if (changed) save();
    },
    best: function(mapId) {
      const e = fresh().maps[String(mapId)];
      return e ? { best: e.best, matched: !!e.matched, tier: e.tier || (e.matched ? "gold" : null) } : null;
    },
    unlocked: function() { return fresh().unlocked; },
    // A stuck player may open the next map without a pass (maps/hint-ladder.js;
    // DECISIONS.md 2026-11-27): only from the furthest map open, and only
    // while no other skipped map is still unpassed, so at most one map behind
    // the player is open and unpassed.
    canSkip: function(levelIndex, levelCount) {
      fresh();
      if (!Number.isInteger(levelIndex) || levelIndex !== state.unlocked || levelIndex >= (int(levelCount) || 1) - 1) return false;
      return !state.skipped.some(function(id) { const e = state.maps[id]; return !(e && (e.tier || e.matched)); });
    },
    skip: function(levelIndex, mapId, levelCount) {
      if (!api.canSkip(levelIndex, levelCount) || mapId == null) return false;
      const id = String(mapId);
      if (state.skipped.indexOf(id) < 0) state.skipped.push(id);
      state.unlocked = levelIndex + 1;
      save();
      return true;
    },
    skippedUnpassed: function() {
      fresh();
      return state.skipped.filter(function(id) { const e = state.maps[id]; return !(e && (e.tier || e.matched)); });
    },
    // Free play (docs/FREE_PLAY.md, section 6): the furthest course level
    // reached, noted by the course page (a free-play page loads no course),
    // and per free map the best average trip and whether the player got
    // ahead of the planner there.
    free: {
      reachedLevel: function() { return fresh().free.reachedLevel; },
      noteCourseLevel: function(level) {
        fresh();
        if (!Number.isInteger(level) || level <= state.free.reachedLevel) return;
        state.free.reachedLevel = level; save();
      },
      // stamp: the map's data (maps/free-play-rival.js mapStamp). A best
      // from other data (the map was regenerated) is not this map's best;
      // having got ahead of the planner stays (it opened the next map).
      map: function(id, stamp) {
        const e = fresh().free.maps[String(id)];
        if (!e) return null;
        return { best: stamp === undefined || e.stamp === stamp ? e.best : null, ahead: !!e.ahead, stamp: e.stamp };
      },
      // An entry saved before stamps existed takes this stamp (the map was
      // not regenerated since; maps/free-play-rival.js decides).
      adopt: function(id, stamp) {
        fresh();
        const e = state.free.maps[String(id)];
        if (!e || e.stamp !== undefined || stamp === undefined) return;
        e.stamp = stamp; save();
      },
      record: function(id, travelTime, ahead, stamp) {
        if (id == null || !Number.isFinite(travelTime) || travelTime <= 0) return;
        fresh();
        const prev = state.free.maps[String(id)];
        const same = prev && (stamp === undefined || prev.stamp === stamp);
        const entry = { best: same && Number.isFinite(prev.best) ? Math.min(prev.best, travelTime) : travelTime, ahead: !!(prev && prev.ahead) || !!ahead };
        if (stamp !== undefined) entry.stamp = stamp;
        if (same && prev.best === entry.best && !!prev.ahead === entry.ahead && prev.stamp === entry.stamp) return;
        state.free.maps[String(id)] = entry; save();
      }
    },
    setting: function(name) { return fresh().settings[name]; },
    saveSetting: function(name, value) { fresh().settings[name] = value; save(); },
    // Changes only the given fields of an object setting, so another tab's
    // other switches stay as it saved them.
    mergeSetting: function(name, patch) {
      const now = fresh().settings[name];
      state.settings[name] = Object.assign({}, now && typeof now === "object" ? now : {}, patch);
      save();
    },
    // Settings > Reset progress. Settings stay; levels and bests go.
    reset: function() {
      const settings = fresh().settings;
      state = blank();
      state.settings = settings;
      save();
      // The hints' counts, counted networks and shown routes go too, so a
      // fresh run does not start at the stuck gate (review of #380). Not in
      // the tools' tier mode: its progress is separate, and it has no hints.
      // The lessons met go with them: a fresh run meets them again.
      if (!TIER_MODE) { try { window.localStorage.removeItem(HINT_KEY); window.localStorage.removeItem(LESSON_KEY); } catch (err) {} }
    },
  };
  window.GoodServiceProgress = api;
})();
