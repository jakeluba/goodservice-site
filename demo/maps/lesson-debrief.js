/* The post-pass debrief (owner, 2026-11-25; docs/research/HINTS_AND_HELP_RESEARCH.md
   and BIRKENBIHL_RESEARCH.md). A lesson taught by a trap the best network
   avoids is invisible in that network, so after a pass the game shows the
   trap the player's network avoided: dashed on the map, with its score.

   No pop-up: a few lines in the score panel, under Next (owner: "not too
   much of reading and closing pop-ups"). Ignoring it costs nothing; it goes
   with the next edit or map.
   - First pass of a map: "Which trap did your network avoid?" and the names
     of the traps taught so far (Birkenbihl: the player makes the recap). Any
     answer reveals the trap. With only one trap taught yet, it is shown at
     once.
   - Later passes: one small "Show the trap" button.
   - Avoiding the trap is credited only where the trap scores under the pass
     line, so that any pass beats it. On 4002, 4003 and 5003 the trap itself
     passes (silver), and a pass proves nothing (review of #378): there the
     wording is neutral ("Which trap does this map set?", "This map's trap").
   - Routes both networks share with other bus counts are named in words
     (3003: the same two loops, buses the other way round; review of #378).
   Shown on maps whose trap (maps/lesson-traps.js) belongs to a lesson the
   player has met (owner, 2026-12-08: a lesson is met when a network of
   theirs breaks its rule, maps/route-notes.js; until then, to a lesson an
   earlier level had taught). The traps taught so far are those of the
   lessons met. Display only: nothing here is scored or simulated. */
(function() {
  "use strict";
  const STORE = "goodService.debrief.v1", REFRESH_MS = 400;
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }
  function answered() { try { return JSON.parse(localStorage.getItem(STORE) || "[]"); } catch (e) { return []; } }
  function markAnswered(id) {
    try { const a = answered(); if (a.indexOf(id) < 0) { a.push(id); localStorage.setItem(STORE, JSON.stringify(a)); } } catch (e) {}
  }

  // The trap for the current map, if the player has met its lesson.
  function current() {
    const id = read(function() { return currentMapId(); }, null);
    const traps = read(function() { return LESSON_TRAPS; }, null), data = read(function() { return MAP_SKILLS_DATA; }, null);
    const met = read(function() { return window.GoodServiceLesson.met(); }, []);
    if (!id || !traps || !traps[id] || !data) return null;
    const trap = traps[id], skill = data.skills[trap.skill];
    if (!skill || !skill.trap || met.indexOf(trap.skill) < 0) return null;
    // The traps of the lessons met, for the question.
    const names = met.map(function(k) { return data.skills[k] && data.skills[k].trap; })
      .filter(function(n, i, a) { return n && a.indexOf(n) === i; });
    return { id: id, trap: trap, name: skill.trap, names: names };
  }
  function closedTiles(sig) {
    let x = sig.split(";").map(function(p) { return p.split(",").map(Number); });
    const si = x.findIndex(function(q) { return !!STOP_TILE_TO_NAME[q.join(",")]; });
    x = x.slice(si).concat(x.slice(0, si)); x.push(x[0].slice());
    return x;
  }
  function sig(r) { return read(function() { return canonicalClosedTilePathSignature(r.route.tileSeq); }, null); }
  function trapSig(s) { return read(function() { return canonicalClosedTilePathSignature(closedTiles(s)); }, null); }
  // A pass beats the trap only where the trap is under the pass line.
  function passBeatsTrap(c) {
    const lines = read(function() { return goalLines(c.id); }, null);
    return !!lines && percent(c.trap) < lines.pass;
  }
  // The trap's routes the player's network lacks (drawn dashed), and the ones
  // both have with other bus counts (named in words).
  function compare(c) {
    const mine = {};
    read(function() { return routes; }, []).forEach(function(r) { const k = sig(r); if (k) mine[k] = r; });
    const missing = [], buses = [];
    c.trap.routes.forEach(function(s, i) {
      const r = mine[trapSig(s)];
      if (!r) missing.push(s);
      else if (r.buses !== c.trap.buses[i]) buses.push({ n: read(function() { return routeNumberOf(r); }, "?"), there: c.trap.buses[i], yours: r.buses });
    });
    return { missing: missing, buses: buses };
  }
  function busWords(d) {
    return "Route " + d.n + " has " + d.there + (d.there === 1 ? " bus" : " buses") + " there (yours: " + d.yours + ").";
  }
  function percent(t) { return Math.floor(1000 * t.par / t.score + 1e-9) / 10; }
  function verdict(c, d) {
    const pct = percent(c.trap), lines = read(function() { return goalLines(c.id); }, null);
    const tail = lines && pct < lines.pass ? ", under the pass line." : ", short of gold.";
    if (!d.missing.length && !d.buses.length) return "Your network is that one: " + pct.toFixed(1) + "%" + tail;
    return (d.missing.length ? "Dashed: that" : "That") + " network scores " + pct.toFixed(1) + "%" + tail;
  }

  // Dashed lines for the trap's routes the player's network does not have.
  let ghost = null;
  function showGhost(missing) {
    hideGhost();
    const dyn = document.getElementById("mapDynamic");
    if (!dyn || !missing.length) return;
    const NS = "http://www.w3.org/2000/svg";
    ghost = document.createElementNS(NS, "g");
    ghost.id = "lessonDebriefGhost";
    ghost.setAttribute("pointer-events", "none");
    const w = read(function() { return TILE * 0.16; }, 6);
    missing.forEach(function(s) {
      const tiles = closedTiles(s);
      const pl = document.createElementNS(NS, "polyline");
      pl.setAttribute("points", tiles.map(function(t) { const p = cellCenter(t[0], t[1]); return p.x + "," + p.y; }).join(" "));
      pl.setAttribute("class", "lesson-debrief-ghost");
      pl.setAttribute("fill", "none");
      pl.setAttribute("stroke-width", String(w));
      pl.setAttribute("stroke-dasharray", (w * 2) + "," + (w * 1.6));
      ghost.appendChild(pl);
    });
    dyn.appendChild(ghost);
  }
  function hideGhost() { if (ghost) { ghost.remove(); ghost = null; } }
  // A redraw of the map (renderMap, e.g. a route's eye button) empties
  // mapDynamic without changing the network: put the open trap back (review
  // of #378).
  function keepGhost() {
    if (!ghost || ghost.isConnected) return;
    const dyn = document.getElementById("mapDynamic");
    if (dyn) dyn.appendChild(ghost);
  }

  let box = null, shownKey = null;
  function ensureBox() {
    if (box && box.isConnected) return box;
    const next = document.getElementById("nextLevelBtn");
    if (!next || !next.parentNode) return null;
    box = document.createElement("div");
    box.id = "lessonDebrief";
    box.setAttribute("role", "status");
    next.parentNode.insertBefore(box, next.nextSibling);
    return box;
  }
  function button(text, cls, fn) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = text;
    b.addEventListener("click", fn);
    return b;
  }
  function line(text, cls) { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; }

  function reveal(c, head) {
    const b = ensureBox(); if (!b) return;
    b.innerHTML = "";
    const d = compare(c);
    b.appendChild(line(head, "debrief-head"));
    b.appendChild(line(verdict(c, d), "debrief-detail"));
    d.buses.forEach(function(x) { b.appendChild(line(busWords(x), "debrief-detail")); });
    b.appendChild(button("Hide", "debrief-btn", function() { hideGhost(); collapsed(c); }));
    showGhost(d.missing);
  }
  function collapsed(c) {
    const b = ensureBox(); if (!b) return;
    b.innerHTML = "";
    b.appendChild(button("Show the trap: " + c.name, "debrief-btn", function() { reveal(c, "The trap: " + c.name + "."); }));
  }
  function ask(c) {
    const b = ensureBox(); if (!b) return;
    b.innerHTML = "";
    b.appendChild(line(c.avoided ? "Which trap did your network avoid?" : "Which trap does this map set?", "debrief-head"));
    const row = document.createElement("div");
    row.className = "debrief-choices";
    // The taught traps, in a fixed order per map, so a retry looks the same.
    const seed = Number(c.id) || 0;
    const opts = c.names.slice(-3);
    if (opts.indexOf(c.name) < 0) opts[0] = c.name;
    opts.sort(function(a, x) { return ((a.length * 7 + seed) % 5) - ((x.length * 7 + seed) % 5) || (a < x ? -1 : 1); });
    opts.forEach(function(n) {
      row.appendChild(button(n, "debrief-btn", function() {
        markAnswered(c.id);
        reveal(c, (n === c.name ? "Yes: " : "Not quite: ") + (c.avoided ? "" : "this map's trap is ") + c.name + ".");
      }));
    });
    b.appendChild(row);
  }
  function clear() {
    hideGhost();
    if (box) { box.innerHTML = ""; box.style.display = "none"; }
    shownKey = null;
  }

  function refresh() {
    const passed = read(function() { return !!levelPassed; }, false);
    const c = passed ? current() : null;
    if (!c) { if (shownKey) clear(); return; }
    // The network as it is: an edit is a new situation (the box goes, and
    // comes back if the new network passes too).
    const net = read(function() { return routes.map(function(r) { return canonicalClosedTilePathSignature(r.route.tileSeq) + "x" + r.buses; }).sort().join("|"); }, "");
    const key = c.id + "|" + net;
    if (key === shownKey) { keepGhost(); return; }
    c.avoided = passBeatsTrap(c);
    clear();
    shownKey = key;
    const b = ensureBox(); if (!b) return;
    b.style.display = "";
    if (answered().indexOf(c.id) >= 0) collapsed(c);
    else if (c.names.length < 2) { markAnswered(c.id); reveal(c, (c.avoided ? "The trap you avoided: " : "This map's trap: ") + c.name + "."); }
    else ask(c);
  }

  function addStyle() {
    if (document.getElementById("lessonDebriefStyle")) return;
    const st = document.createElement("style");
    st.id = "lessonDebriefStyle";
    st.textContent = [
      "#lessonDebrief{margin:0 14px 12px;font:13px/1.4 var(--sans);color:var(--text)}",
      "#lessonDebrief .debrief-head{font-weight:600}",
      "#lessonDebrief .debrief-detail{color:var(--muted);margin-top:2px}",
      "#lessonDebrief .debrief-choices{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}",
      "#lessonDebrief .debrief-btn{font:600 12px var(--sans);color:var(--text);background:transparent;border:1px solid var(--border);",
      "padding:0 10px;min-height:32px;margin-top:6px;cursor:pointer}",
      "#lessonDebrief .debrief-choices .debrief-btn{margin-top:0}",
      "#lessonDebrief .debrief-btn:hover,#lessonDebrief .debrief-btn:focus-visible{border-color:var(--accent)}",
      "@media (max-width:760px),(max-height:520px){#lessonDebrief .debrief-btn{min-height:40px}}",
      // Portrait phones lay the HUD out as a grid (layout-shell.css): a full row under Next.
      "@media (orientation:portrait) and (max-width:600px){#layoutTopHud #lessonDebrief{grid-column:1 / -1;grid-row:3;margin:0 12px 10px}}",
      "svg#mapDynamic .lesson-debrief-ghost{stroke:#f2efe7;opacity:.9}"
    ].join("\n");
    document.head.appendChild(st);
  }

  window.GoodServiceDebrief = { refresh: refresh, clear: clear, current: current, percent: percent, STORE: STORE };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    addStyle();
    setInterval(refresh, REFRESH_MS);
  });
})();
