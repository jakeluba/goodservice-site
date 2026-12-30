/* Saved progress (RELEASE_PLAN.md, M1 "Saved progress"; DECISIONS.md,
   "Saved progress"). One localStorage entry with a version key:

     goodService.progress.v2 = {
       version: 1,
       course: "course-2",     // which course the positions refer to (maps/course.js)
       unlocked: 0,           // highest course position the player may open
       current: 0,            // the course position last opened, resumed on reload
       maps: { "<mapId>": { best: <min>, matched: <bool>, tier: "pass"|"silver"|"gold" } },
       skipped: ["<mapId>"],   // maps opened past without a pass (maps/hint-ladder.js)
       settings: { colourBlind: <bool>, ... },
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
  // ordered map lists (2026-11-23), "course-2" adds map 3005 (2026-11-29),
  // "course-3" has two Level 1 maps, not four (2026-12-27), "course-4" has
  // them the other way round, 1005 first (2026-12-29), "course-5" plays
  // Levels 3 to 5 easier map first (2026-12-29).
  // Positions saved under an unknown course are not trusted; best scores,
  // kept per map, carry over.
  const COURSE = "course-5";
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
                 "3001", "3002", "3003", "4002", "4003", "4004", "5002", "5003"],
    "course-2": ["1004", "1003", "1005", "1006", "2001", "2002", "2003", "2004", "2005", "3004",
                 "3001", "3002", "3003", "3005", "4002", "4003", "4004", "5002", "5003"],
    "course-3": ["1004", "1005", "2001", "2002", "2003", "2004", "2005", "3004",
                 "3001", "3002", "3003", "3005", "4002", "4003", "4004", "5002", "5003"],
    "course-4": ["1005", "1004", "2001", "2002", "2003", "2004", "2005", "3004",
                 "3001", "3002", "3003", "3005", "4002", "4003", "4004", "5002", "5003"]
  };
  // course-3's second map was 1005 or, in a run after a reset, its stand-in
  // then, 1003 or 1006. The pool carries that stand-in over as 1004's
  // (maps/course-pool.js), and it is the map the position meant (review of
  // #627).
  // course-4's places are today's: each holds the map this run has there (a
  // stand-in, or an easier map given to a stuck player).
  function oldOrder(course) {
    const order = OLD_COURSES[course];
    if (course === "course-4") {
      try { if (typeof GoodServiceCoursePool !== "undefined") return order.map(function(id) { return String(GoodServiceCoursePool.inPlaceOf(id)); }); } catch (err) {}
      return order;
    }
    let drawn = "1004";
    try { if (course === "course-3" && typeof GoodServiceCoursePool !== "undefined") drawn = String(GoodServiceCoursePool.inPlaceOf("1004")); } catch (err) {}
    return drawn === "1004" ? order : order.map(function(id) { return id === "1005" ? drawn : id; });
  }
  // A position in an old course, as a position in today's (-1 if lost).
  function carry(order, pos) {
    const id = order[pos];
    if (id == null || typeof courseIndexOf !== "function") return -1;
    try { return courseIndexOf(id); } catch (err) { return -1; }
  }
  // In the full game a map can leave the course (1003 and 1006 with
  // course-3, unless this run drew one as a stand-in): the player is at the
  // next map of the old order that is still in it. To have reached a map
  // they passed every map before it.
  function carryOn(order, pos) {
    for (let p = Math.max(0, pos); p < order.length; p++) {
      const at = carry(order, p);
      if (at >= 0) return at;
    }
    return -1;
  }
  // A passed map at the furthest place open opens the next, as its pass
  // did. It is passed already when the course's order has changed since
  // (course-4: someone on 1005 had passed 1004, which now follows it), or
  // when a tab on the release before wrote its own positions over these.
  // A skipped map there opens the next too, as its skip did, and stays
  // owed: with course-5 a map skipped earlier can come after the maps the
  // player has yet to pass (3001, now its level's last), and they would
  // stand before it again with no skip left (review of #644).
  function openPassed(st) {
    const today = typeof COURSE_ENTRIES !== "undefined" ? COURSE_ENTRIES.map(function(e) { return String(e.mapId); }) : [];
    const done = function(id) { const e = st.maps[id]; return !!(e && (e.tier || e.matched)) || (st.skipped || []).indexOf(id) >= 0; };
    while (st.unlocked < today.length - 1 && done(today[st.unlocked])) st.unlocked++;
  }
  // A level whose maps are played in another order now (course-5: Levels 3
  // to 5). The old place there is not the same map's place: carried by its
  // map it would open every map now put before it, unplayed, and a map still
  // owed would wait behind ones passed. So the player is at the first map
  // of that level, in today's order, that they have neither passed nor
  // skipped; the levels before stay open as they were. Where the record
  // does not show the level's earlier maps as done (a save from before
  // passes were kept), as many of the level's maps stay open as were.
  // `at` is the old position carried by its map; returns the position to
  // open instead, or `at` where the level's maps come in the order the old
  // course had them. The same where the level has a map the old course did
  // not (an easier map given since, 3005 after course-1). Not Level 1: its
  // two maps changed places with course-4, and there a passed map opens the
  // next (openPassed).
  function inReorderedLevel(order, at, st) {
    const e = typeof COURSE_ENTRIES !== "undefined" ? COURSE_ENTRIES[at] : null;
    if (!e || !Number.isInteger(e.level) || e.level === 0) return at;
    let a = at, b = at;
    while (a > 0 && COURSE_ENTRIES[a - 1].level === e.level) a--;
    while (b < COURSE_ENTRIES.length - 1 && COURSE_ENTRIES[b + 1].level === e.level) b++;
    const now = COURSE_ENTRIES.slice(a, b + 1).map(function(x) { return String(x.mapId); });
    const was = order.map(String).filter(function(id) { return now.indexOf(id) >= 0; });
    if (was.join() === now.join()) return at;
    const done = function(id) { const m = st.maps[id]; return !!(m && (m.tier || m.matched)) || st.skipped.indexOf(id) >= 0; };
    const before = was.slice(0, Math.max(0, was.indexOf(String(e.mapId))));
    if (!before.every(done)) return Math.min(a + before.length, b);
    let to = a;
    while (to < COURSE_ENTRIES.length - 1 && done(String(COURSE_ENTRIES[to].mapId))) to++;
    return to;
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
      if (typeof data.easier === "string") out.easier = data.easier;
    } else if (!TIER_MODE && !DEMO && OLD_COURSES[data.course]) {
      // The furthest map open and the map last played stay the same maps.
      const order = oldOrder(data.course);
      const skippedThen = Array.isArray(data.skipped) ? data.skipped.map(String) : [];
      const byMap = carryOn(order, Math.min(int(data.unlocked), order.length - 1));
      const unlocked = byMap >= 0 ? inReorderedLevel(order, byMap, { maps: out.maps, skipped: skippedThen }) : -1;
      if (unlocked >= 0) {
        out.unlocked = unlocked;
        const current = carryOn(order, Math.min(int(data.current), int(data.unlocked), order.length - 1));
        out.current = current >= 0 ? Math.min(current, unlocked) : unlocked;
        // A passed map at the frontier opens the next, as a pass would. A tab
        // still on the release before does not know this course: it starts
        // its positions over and saves that, with the bests. Read back here,
        // the player is again at the first map they have not passed.
        const today = typeof COURSE_ENTRIES !== "undefined" ? COURSE_ENTRIES.map(function(e) { return String(e.mapId); }) : [];
        // A skipped map that left the course cannot be opened, so it is not
        // owed and does not block the next skip (review of #621).
        out.skipped = (Array.isArray(data.skipped) ? data.skipped.map(String) : []).filter(function(id) { return today.indexOf(id) >= 0; });
        openPassed(out);
      }
    } else if (DEMO_ORDER && (Array.isArray(data.order) || data.course === "course-2")) {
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

  // Another tab's reset drew a run with other maps (maps/course-pool.js): this
  // page's positions are of the run before, so it records nothing of the
  // course, as on a level the reset locked (review of #621).
  function otherRun() {
    try { return !TIER_MODE && typeof GoodServiceCoursePool !== "undefined" && !GoodServiceCoursePool.sameRun(); } catch (err) { return false; }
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
    // Writes the record as this page reads it; false when it could not be
    // written. A record of an earlier course is carried over at every read
    // and written only when something changes: before the run's maps change
    // (an easier map given, maps/course-pool.js) it must be written, or the
    // next page carries the old record over to the new lineup, past the
    // easier map (review of #630). Since course-5 a read of such a record
    // lands on the easier map by itself from Level 2 on (inReorderedLevel:
    // the first map of the level not passed); the write stays, for Level 1
    // and so that the place does not hang on that.
    keep: function() {
      fresh();
      if (otherRun()) return false;
      save();
      return !memoryOnly;
    },
    recordLevel: function(levelIndex) {
      fresh();
      if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > state.unlocked || otherRun()) return;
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
      if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > state.unlocked || otherRun()) return;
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
      // Where its first pass led, when not to the next map (`to`, below).
      if (prev && typeof prev.to === "string") entry.to = prev.to;
      let changed = !prev || entry.best !== prev.best || entry.matched !== !!prev.matched || entry.tier !== prev.tier;
      state.maps[id] = entry;
      if (tier) {
        const last = Math.max(0, (int(levelCount) || 1) - 1);
        const paced = !TIER_MODE && !DEMO && typeof COURSE_ENTRIES !== "undefined";
        const idAt = function(i) { return String(COURSE_ENTRIES[i].mapId); };
        if (levelIndex === state.unlocked && levelIndex < last) {
          // The furthest map open is passed: the next opens, or for a quick
          // pass one further on (maps/course-pace.js; owner, 2026-12-30).
          // The maps between are open and need not be played; the map keeps
          // where its pass led, for Next (nextFrom).
          let to = levelIndex + 1;
          if (paced && typeof GoodServiceCoursePace !== "undefined") {
            const want = GoodServiceCoursePace.after(levelIndex);
            if (Number.isInteger(want)) to = Math.min(Math.max(want, to), last);
          }
          state.unlocked = to;
          if (paced && to > levelIndex + 1) entry.to = idAt(to);
          if (!TIER_MODE && !DEMO) openPassed(state);
          delete state.easier;
          changed = true;
        } else if (paced && state.easier === id && levelIndex < state.unlocked) {
          // The easier map a stuck player went back to (takeEasier), or the
          // map asked for after it: the course goes on from here a step at
          // a time through the maps not passed yet, and so comes to the
          // map the player was stuck on again, with the maps between
          // played (owner, 2026-12-30: it "doesn't push a stuck person
          // forward, but lets it exercise at one level"). No quick pass
          // moves the player on here (owner, same day). The next map is
          // asked for behind the furthest one open (`easier`) until it is
          // that one.
          const out = function(k) { const e = state.maps[idAt(k)]; return !!(e && (e.tier || e.matched)); };
          let to = levelIndex + 1;
          while (to < state.unlocked && out(to)) to++;
          delete entry.to;
          if (to >= state.unlocked) { state.unlocked = to; openPassed(state); delete state.easier; }
          else state.easier = idAt(to);
          if (to !== levelIndex + 1) entry.to = idAt(to);
          changed = true;
        }
      }
      if (changed) save();
    },
    best: function(mapId) {
      const e = fresh().maps[String(mapId)];
      return e ? { best: e.best, matched: !!e.matched, tier: e.tier || (e.matched ? "gold" : null) } : null;
    },
    unlocked: function() { return fresh().unlocked; },
    // The place Next leads to from a passed map: the next one, or where the
    // map's first pass led (a quick pass, or an easier map passed), while
    // that map is in the course and open. `levelCount` at the course's end.
    nextFrom: function(levelIndex, mapId, levelCount) {
      const next = Math.min(levelIndex + 1, int(levelCount) || 1);
      const e = fresh().maps[String(mapId)];
      if (TIER_MODE || DEMO || !e || typeof e.to !== "string" || typeof COURSE_ENTRIES === "undefined") return next;
      const at = COURSE_ENTRIES.findIndex(function(x) { return String(x.mapId) === e.to; });
      return at > levelIndex && at <= state.unlocked ? at : next;
    },
    // A stuck player goes back to an easier map they passed over
    // (maps/hint-ladder.js, maps/course-pool.js): an open map behind the
    // furthest one, which the course asks for from now. The map they were
    // stuck on stays the furthest one open: the course comes back to it.
    // Also keeps the mark on the spare map given in the place of the map
    // asked for.
    takeEasier: function(levelIndex, mapId) {
      fresh();
      if (TIER_MODE || DEMO || mapId == null || !Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= state.unlocked || otherRun()) return false;
      state.easier = String(mapId);
      save();
      return !memoryOnly;
    },
    // The map the course asks for behind the furthest one open: the easier
    // map gone back to, then the maps after it, until the course is at the
    // furthest one again.
    easier: function() { const id = fresh().easier; return typeof id === "string" ? id : null; },
    // A stuck player may open the next map without a pass (maps/hint-ladder.js;
    // DECISIONS.md 2026-11-27): only from the furthest map open, and only
    // while no other skipped map is still unpassed, so at most one map behind
    // the player is open and unpassed.
    canSkip: function(levelIndex, levelCount) {
      fresh();
      if (!Number.isInteger(levelIndex) || levelIndex !== state.unlocked || levelIndex >= (int(levelCount) || 1) - 1 || otherRun()) return false;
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
    // Returns true when the new run has other maps (maps/course-pool.js):
    // the page must then be loaded again, since maps load with the page.
    reset: function() {
      const settings = fresh().settings;
      // The maps the player has had, for the pool's draw: the open ones,
      // without those a quick pass moved them past and they never scored on
      // (maps/course-pace.js).
      let played = [];
      try {
        const st = fresh();
        if (!TIER_MODE && typeof COURSE_ENTRIES !== "undefined") played = COURSE_ENTRIES.slice(0, int(st.unlocked) + 1).map(function(e) { return String(e.mapId); })
          .filter(function(id, i) { return i === st.unlocked || !!st.maps[id] || st.skipped.indexOf(id) >= 0; });
      } catch (err) {}
      state = blank();
      state.settings = settings;
      save();
      // The hints' counts, counted networks and shown routes go too, so a
      // fresh run does not start at the stuck gate (review of #380). Not in
      // the tools' tier mode: its progress is separate, and it has no hints.
      // The lessons met go with them: a fresh run meets them again.
      if (!TIER_MODE) { try { window.localStorage.removeItem(HINT_KEY); window.localStorage.removeItem(LESSON_KEY); } catch (err) {} }
      try { return !TIER_MODE && typeof GoodServiceCoursePool !== "undefined" && GoodServiceCoursePool.newRun(played); } catch (err) { return false; }
    },
  };
  window.GoodServiceProgress = api;
})();
