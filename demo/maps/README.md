# Map library

Each certified map lives in its own JavaScript file. `index.js` contains only the file catalogue; on page load the game randomly selects **one** map file from each level tier and loads only those selected files.

Map filenames use a globally unique four-digit ID: the first digit is the level and the last three digits are the map number within that level. For example, Level 4 maps are `map-4001.js`, `map-4002.js`, and so on.

To add a map:

1. Generate and fully certify it with the normal generator/PAR audit.
   - Since 2026-11-13, maps of up to 3 buses are certified without skill
     pruning, and since 2026-11-15, maps of up to 2 buses without the
     network screen. These are the defaults; see `DECISIONS.md`.
   - Since 2026-11-18, 3-bus maps are certified with the "layover" network
     screen.
   - **Before shipping a 3-bus map,** repeat its search over its own
     certified pool with the "achieved" screen:
     `python3 diagnostics/recertify_shipped_map.py <map.js> <out.patch.json> --rescore --screen-mode achieved`.
     - It takes about 10 minutes to 2 hours, checkpointed; rerun the same
       command to resume.
     - Compare the patch's `par` with the map's.
     - If it is lower, the map has a better network. Don't apply the patch
       or edit the map: regenerate it.
   - **Before shipping any map,** hunt the loops a player can draw
     (2026-12-20, `DECISIONS.md`):
     `python3 diagnostics/loop_hunt_and_recertify.py <map.js>`.
     - The candidate rules build the fastest loop for each set of places. A
       slower loop can be better for the riders: one that serves a place at
       both platforms, or takes its places in another order. A tester beat
       3004 with one such line carrying every bus.
     - The step lists every loop the game lets a player draw over the
       fastest stop-to-stop legs: parts of the map for one bus or two, and
       the whole map on one line with all the buses. The loops that do more
       for their own trips than both the fastest loop and the pool's best
       are added to the pool whole (no route pruning: it drops the very
       loops that beat PAR), and the map is recertified with the solver's
       default skill pruning.
     - **Up to three buses** the search walks every network in the order of
       its proof bound and stops at the best score a timetable reached (the
       "achieved" screen; no screen at two buses). The default screens must
       not be used with loops in the pool: they can cut the best network
       (3002). `--walk-gap 0` walks only to the best itself, not 5% past it:
       enough for PAR, and the only way a large pool ends (3002, 262 routes:
       20,000 networks, half a day on one core).
     - **At four buses and more** that walk does not end (4003 with 18 more
       loops: 68,000 networks at 7 s each), so the search uses the screen the
       map's generator used, and its result is the best network found, the
       standard of that map's own certificate. Add only the lines that beat
       PAR alone first (`--beaters-only`): that cannot miss the improvement
       those lines are, and it is the least that must ship. The pool with
       every loop is out of reach at this size (4002: 994 routes, the
       solver's recursion limit).
     - **Mind what the pool costs the lesson data.** The band audit scores
       every covering network of up to four routes, and a whole-map line
       makes every set with it cover: 4004 with 50 lines is 26.6 million
       networks (60 core-hours), 5002 with 119 would be about 219 million.
       Where that is too much, add `--winner-only`: it certifies once more
       over the old pool plus only the lines the new best network runs,
       refuses a different result, and that pool ships (5002: 223 routes).
       The audit itself resumes: `JOBS=<cores> SHARDS=32 bash
       diagnostics/hunt/skills/run.sh <id>`.
     - It edits the map file when PAR improves, and repeats until it adds
       nothing. Then rebuild the skill data
       (`skill-investigation/diagnostics/ship_map_checks.sh`, which runs
       this step first), the chart and the bake.
     - Up to Level 3 the hunt is complete at its headways (parts: one bus
       every 30 min, two every 20; whole map: every 20 min, or every 30
       where no loop is that short) and takes minutes; the recertification
       takes minutes at 2 buses and hours at 3. On Levels 4-5 the whole-map
       search stops at `--whole-limit` routes in a headway class and says
       so; the hunt takes up to 8 hours (5002) and the first pass hours.
     - **Do not edit a root `*.py`, `recertify_shipped_map.py` or the map
       file while a recertification runs**: its checkpoint is tied to all
       of them and starts again from nothing. Start a long run detached
       (`diagnostics/hunt/loops/run.sh [--options] <ids>`); rerunning the
       same command resumes it.
     - `diagnostics/hunt/loops/summary.py` prints what every hunt found.
       Long runs stay off GitHub Actions (owner, 2026-12-21); the workflow
       `.github/workflows/loop-hunt.yml` remains for short ones. Jobs too
       long for a small machine go to the owner's PC:
       `docs/BRIEF_LEVEL45_PC_RUNS.md`.
   - **A candidate certified before these defaults** must have its search
     repeated without pruning (and without the screen at 2 buses) before it
     ships.
   - See `skill-investigation/PAR_BREACH_REPORT.md`, "Recommendation".
2. Save the exported level object with the next ID in that level's range, e.g. the second Level 4 map as `maps/level4/map-4002.js`, wrapped as `registerGameMap(3, <level object>);`.
3. Add that relative path to the corresponding tier in `maps/index.js`.
4. Run `node tools/precompute-starting-traffic.cjs --write --map=1003` (substitute the new map ID) to save starting cars using the game physics.
5. Run `node tools/precompute-starting-traffic.cjs --check`, `node regression_starting_traffic.js`, `python regression_map_library.py` and `node regression_game_frontend_5_.js`.

When publishing changed map payloads or starting-traffic snapshots, bump
`MAP_ASSET_VERSION` in `index.js` and the `maps/index.js?v=` URL in the game HTML,
so browsers request the new map files instead of reusing an older cached copy.

Do not copy map data back into the game HTML. Certificate/PAR data belongs with its map file.

## Skill annotations

Map skill annotations live in `maps/skills.js`, separate from certified
map/PAR payloads. The catalogue is the validated player skill stack; the map
annotations are generated by `skill-investigation/diagnostics/build_map_skills.py`
from exact canary-tripwire scores (see `DEVELOPER_MODE.md`).

Generate and certify maps normally, then re-run the generator (or use
Developer mode to adjust an annotation by hand). Permanent maps are keyed by map ID. The skill
file is editable by hand or through the local `developer_server.py`; changing
skill labels never changes the certified map itself.

See `DEVELOPER_MODE.md`.
