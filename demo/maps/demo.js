/* The free web demo (RELEASE_PLAN.md, M2; DECISIONS.md, "The web demo").
   The demo is the same game, staged by tools/stage-demo.cjs with only the
   maps listed here. This file is its whole configuration.

   Off in the game: DEMO_BUILD stays false here, and nothing changes. The
   stage tool sets it to true in the staged copy only: maps/index.js then
   loads only DEMO_MAPS, maps/course.js keeps them in course order (the
   levels without one show locked, as the full game's), maps/progress.js
   saves under its own key, and the end screen (maps/menu.js) offers the
   Steam page. Loaded before maps/index.js. */

// The demo's maps (owner, 2026-12-12: each one introduces something new, and
// together they show the whole game). Each level's maps are played in the
// order listed here (maps/course.js); the levels in course order. The owner
// found 2001 too hard to open Level 2 (2026-12-13), so the demo plays 2003
// first; the full game keeps its own order.
//   1004  the first route and the first bus (tips)
//   2003  two buses: shared link stops (tips)
//   2001  two buses, every place connected (the tips' last map)
//   3004  three buses: one route can do the work of two
const DEMO_MAPS = ["1004", "2003", "2001", "3004"];
// The Steam store page for the end screen's "Wishlist on Steam" button. The
// button stays hidden while this is empty.
const DEMO_WISHLIST_URL = "";
// Set to true by tools/stage-demo.cjs in the staged demo only. Leave false here.
const DEMO_BUILD = true;
