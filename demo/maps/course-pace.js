/* The course's pace (owner, 2026-12-29 and -30; DECISIONS.md 2026-12-30,
   "The course sets its pace by the player's results").

   Passing a map opens the next one, and for a player who passes quickly it
   opens one further on: the maps between stay open and need not be played.

   - By the third complete network tried on the map, the passing one
     counted: the last map of the level, its hardest (maps/course.js lists
     Levels 3 to 5 easier map first). From a level's last map: the last map
     of the next level.
   - By the sixth: halfway there, rounded up.
   - Otherwise, or with a planner's route shown (maps/hint-ladder.js): the
     next map, as before.

   Not on the tips' maps (up to COURSE_TIPS_LAST): no tries are counted
   while the tips run, and the tips are written for those maps in that
   order. Not in the web demo or the tools' tier mode.

   The count is the stuck box's (maps/hint-ladder.js): a complete network
   the game has scored and the player has left on screen. A player who has
   gone too far can take an easier map from the stuck box: one of the maps
   passed over, halfway back (maps/course-pool.js, easierCourseMap). The
   course goes on from that map a step at a time through the maps not
   passed yet, whatever the pace of the passes, and so comes back to the
   map the player was stuck on (owner, 2026-12-30; maps/progress.js).
*/
const COURSE_PACE_FAST = 3, COURSE_PACE_STEADY = 6;

// The place a first pass of the map at place `i` opens. `entries`:
// COURSE_ENTRIES; `networks`: the complete networks tried when it passed,
// the passing one counted (not a number: unknown); `helped`: a planner's
// route was shown; `from`: the first place the pace applies to.
function coursePaceTarget(entries, i, networks, helped, from) {
  const last = entries.length - 1;
  if (i >= last) return last;
  const next = i + 1;
  if (i < from || helped || !Number.isFinite(networks)) return next;
  const endOf = function(at) { let e = at; while (e < last && entries[e + 1].level === entries[at].level) e++; return e; };
  const end = endOf(i), to = i < end ? end : endOf(next);
  if (networks <= COURSE_PACE_FAST) return to;
  if (networks <= COURSE_PACE_STEADY) return i + Math.ceil((to - i) / 2);
  return next;
}

const GoodServiceCoursePace = {
  // Where a first pass of the map on screen, at place `i`, leads.
  after: function(i) {
    try {
      const tried = window.GoodServiceHints.tried();
      return coursePaceTarget(COURSE_ENTRIES, i, tried ? tried.networks : NaN, !tried || tried.helped, courseIndexOf(COURSE_TIPS_LAST) + 1);
    } catch (err) { return i + 1; }
  },
};
