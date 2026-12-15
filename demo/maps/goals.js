/* Tiered goals (RELEASE_PLAN.md, M1 "Tiered goals"; DECISIONS.md, "Pass,
   silver and gold"). Display and progress only: the score is untouched.

   On a map, efficiency is 100 × planner's best / your trip time.
     gold    you matched the planner's best (the game's own "matched");
     silver  efficiency at least the map's silver line;
     pass    efficiency at least the map's pass line. Passing unlocks the
             next map; falling short of it is the "loss".

   Lines (owner, 2026-12-08): every map passes at 95% and has silver at 98%
   (silver was 97% until then; DECISIONS.md, "Silver at 98%").
   Until then a map that taught its level's lesson passed just inside that
   lesson's gap (93.8% to 97.4%); the lessons now follow the player
   (maps/route-notes.js), so no map has a lesson of its own.
   regression_goals.py checks the two numbers and that no map has its own. */
const GOALS = { pass: 95, silver: 98 };
// A map's lines: { pass, silver } in efficiency percent.
function goalLines(mapId) {
  return { pass: GOALS.pass, silver: GOALS.silver };
}
// The tier a score earns: "gold", "silver", "pass" or null (not passed).
// matched: the game's own match (within 0.01 min of the planner's best).
function goalTier(mapId, par, travelTime, matched) {
  if (matched) return "gold";
  if (!(par > 0 && travelTime > 0)) return null;
  // The efficiency as the score shows it (floored to 0.1, with the same
  // tolerance as scorePercentText), so a shown 95.0% always passes a 95% line
  // (review of #361: 95% exactly computed as 94.99999999999999).
  const shown = Math.floor(1000 * par / travelTime + 1e-9) / 10, lines = goalLines(mapId);
  return shown >= lines.silver ? "silver" : shown >= lines.pass ? "pass" : null;
}
const GOAL_TIER_RANK = { pass: 1, silver: 2, gold: 3 };

// Close to the pass line (owner's bucket list, item 12): within
// NEAR_PASS_POINTS of it and short of it, the status line says how far, in
// a sentence, instead of a standing "pass at 95.0%" beside the score. Five
// points: one route swapped or one bus moved from a good network typically
// costs a few points (the near-pass networks of tools/panel-shots.cjs, one
// route away from the planner's, score 91-93% on 2003 and 4004), so a
// player within five is an edit or two from the line, and the number is
// something to aim at. Further away it needs a different network, which a
// percentage left does not tell. Same flooring as the shown percentage, so
// "left" is exactly pass minus what the score shows.
const NEAR_PASS_POINTS = 5;
function nearPassText(mapId, par, travelTime) {
  if (!(par > 0 && travelTime > 0)) return "";
  const shown = Math.floor(1000 * par / travelTime + 1e-9) / 10, pass = goalLines(mapId).pass;
  if (shown >= pass || shown < pass - NEAR_PASS_POINTS) return "";
  return "Only " + (Math.round(10 * (pass - shown)) / 10).toFixed(1) + "% left to pass.";
}
