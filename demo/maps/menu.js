/* The title screen and the level select (RELEASE_PLAN.md, M1 "Title screen
   and level select"; DECISIONS.md, "Title screen and level select").

   One native modal <dialog> with two views, opened over the dimmed map:
   - title:  the game's name, then Continue (the last map played, saved
             progress; Start on a fresh visit), Levels and Settings;
   - levels: the course as one straight transit line (owner, 2026-11-23):
             horizontal on a wide screen, vertical on a narrow one. Each
             level is a station, each of its maps a stop whose shape says
             its tier: gold a solid stop with a star, silver a ring with a
             centre, pass a ring, the next map to play a dashed ring, a
             map passed over and still open (maps/course-pace.js) a
             thinner dashed ring, a locked map a small grey dot. Pointing at a stop (or focusing
             it) shows "Map 2 · Pass 95.6%".
   The title opens on every page load; the Levels button in the rail opens
   the level select during play. While the menu is open the tips and the
   lesson card wait. ?title=0 (checks) and the tools' tier mode skip the
   title. Display and navigation only. */
(function() {
  "use strict";
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (err) { return fallback; } }
  // The web demo (maps/demo.js): the full game's counts and the names of the
  // levels it leaves out (maps/course.js, COURSE_DEMO); null in the game.
  const DEMO = read(function() { return COURSE_DEMO; }, null);
  const WISHLIST = DEMO ? read(function() { return DEMO_WISHLIST_URL; }, "") : "";
  const NS = "http://www.w3.org/2000/svg";
  let dialog = null, view = null;

  function css() {
    if (document.getElementById("gameMenuCss")) return;
    const style = document.createElement("style");
    style.id = "gameMenuCss";
    style.textContent = [
      "#gameMenu{box-sizing:border-box;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;",
      "background:rgba(14,16,13,.88);color:var(--text);font-family:var(--sans)}",
      "#gameMenu::backdrop{background:rgba(10,12,14,.35)}",
      "#gameMenu .menu-title{position:absolute;left:72px;top:0;bottom:0;width:380px;display:flex;flex-direction:column;justify-content:center}",
      "#gameMenu .menu-kicker{font:600 11px/1 var(--sans);letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}",
      "#gameMenu h1{font:620 54px/1 var(--display);letter-spacing:-.03em;margin:12px 0 10px}",
      "#gameMenu .menu-sub{font:14px/1.45 var(--sans);color:var(--muted);margin:0 0 28px}",
      "#gameMenu .menu-btn{display:flex;justify-content:space-between;align-items:center;width:100%;min-height:48px;padding:0 16px;margin:0 0 8px;",
      "font:600 15px var(--sans);color:var(--text);background:var(--panel-2);border:1px solid var(--border);border-left:3px solid var(--border);cursor:pointer;text-align:left}",
      "#gameMenu .menu-btn:hover,#gameMenu .menu-btn:focus-visible{border-left-color:var(--accent)}",
      "#gameMenu .menu-btn.primary{background:var(--accent);color:#1a1a1a;border-color:var(--accent)}",
      "#gameMenu a.menu-btn{box-sizing:border-box;text-decoration:none}",
      "#gameMenu .menu-btn small{font:500 12px var(--sans);opacity:.75}",
      "#gameMenu .menu-btn:disabled{opacity:.55;cursor:default;border-left-color:var(--border)}",
      "#gameMenu .menu-head{position:absolute;left:48px;top:36px;right:48px;display:flex;justify-content:space-between;align-items:center}",
      "#gameMenu .menu-head h2{font:620 22px var(--display);margin:0}",
      "#gameMenu .menu-back{font:600 13px var(--sans);color:var(--text);background:transparent;border:1px solid var(--border);min-height:36px;padding:0 14px;cursor:pointer}",
      // The line spans the screen; only its stations take pointer events, so
      // the header's Back stays clickable above it.
      "#gameMenu .line{position:absolute;pointer-events:none}#gameMenu .line .station{pointer-events:auto}",
      "#gameMenu .line .track,#gameMenu .line .done{position:absolute;background:var(--border)}",
      "#gameMenu .line .done{background:var(--accent)}",
      "#gameMenu .station{position:absolute;display:flex;align-items:center;gap:10px}",
      "#gameMenu .line.across .station{flex-direction:column;transform:translateX(-50%);width:150px;text-align:center}",
      "#gameMenu .box{width:34px;height:34px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;flex:0 0 auto;",
      "background:var(--panel);border:2.5px solid var(--accent);font:650 16px var(--display)}",
      "#gameMenu .station.locked{opacity:.5}#gameMenu .station.locked .box{border-color:var(--border)}",
      "#gameMenu .name{font:600 13px/1.25 var(--sans)}",
      "#gameMenu .full-mark{display:inline-block;margin-top:6px;padding:3px 6px;border:1px solid var(--border);font:600 10px/1 var(--sans);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}",
      "#gameMenu .stops{display:flex;gap:4px;margin-top:6px}",
      // A full-game ring is narrow, so a level's row stays within its
      // station at every width (review of #430).
      "#gameMenu .stop.full{cursor:default;width:14px}#gameMenu .stop:not(.full)+.full-maps>.stop.full:first-child{margin-left:6px}",
      "#gameMenu .end-credits .brand{display:flex;flex-wrap:wrap;align-items:center;gap:0 6px}#gameMenu .end-credits .brand svg{height:18px;width:auto;color:var(--text)}#gameMenu .end-credits .brand a{display:inline-flex}#gameMenu .end-credits .brand a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
      "#gameMenu .line.across .stops{justify-content:center}",
      "#gameMenu .stop{width:26px;height:26px;padding:0;border:0;background:transparent;cursor:pointer;display:flex;align-items:center;justify-content:center}",
      "#gameMenu .stop:disabled{cursor:default}",
      // A passed map's best efficiency under its mark, readable without a
      // hover (touch has none). Percent only (owner, 2026-12-22).
      "#gameMenu .stop.has-pct{height:auto;flex-direction:column;gap:1px}#gameMenu .stop .pct{font:600 9px/1 var(--sans);font-variant-numeric:tabular-nums;color:var(--muted);white-space:nowrap;letter-spacing:-.02em}",
      "#gameMenu .stop:focus-visible{outline:2px solid var(--accent);outline-offset:1px}",
      "#gameMenu .menu-tip{position:absolute;pointer-events:none;background:var(--panel-2);border:1px solid var(--border);border-left:3px solid var(--accent);",
      "padding:6px 10px;font:600 12px var(--sans);white-space:nowrap;display:none}",
      "#gameMenu .legend{position:absolute;left:48px;bottom:24px;display:flex;gap:20px;align-items:center;font:12px var(--sans);color:var(--muted)}",
      "#gameMenu .legend span{display:flex;align-items:center;gap:6px}",
      "#gameMenu .menu-end h1{font-size:46px;line-height:1.05;white-space:normal;text-wrap:balance}",
      "#gameMenu .end-tally{display:flex;gap:22px;margin:0 0 16px;font:600 14px var(--sans)}#gameMenu .end-tally span{display:flex;align-items:center;gap:7px}",
      "#gameMenu .end-rows{border-top:1px solid var(--border-soft);margin-bottom:20px}",
      "#gameMenu .end-row{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--border-soft);font:13px var(--sans)}",
      "#gameMenu .end-n{color:var(--muted);width:18px}#gameMenu .end-name{flex:1}#gameMenu .end-marks{display:flex;gap:2px}",
      "#gameMenu .end-credits{position:absolute;right:72px;bottom:48px;width:300px;font:12px/1.6 var(--sans);color:var(--muted)}",
      "#gameMenu .end-credits b{display:block;color:var(--text);font-weight:600;margin-bottom:4px}",
      "#gameMenu .menu-end{width:460px;white-space:normal}",
      // Phone: one scrolling column, the credits under the buttons.
      "@media (max-width:760px){#gameMenu .menu-title.menu-end{position:relative;left:auto;right:auto;top:auto;bottom:auto;width:auto;margin:0 20px;padding:28px 0 0;justify-content:flex-start}",
      "#gameMenu .menu-end h1{font-size:34px}#gameMenu .end-credits{position:static;width:auto;margin:16px 20px 28px}#gameMenu{overflow:auto}}",
      "@media (max-width:760px){#gameMenu .menu-title{left:20px;right:20px;width:auto;justify-content:flex-end;padding-bottom:40px}",
      "#gameMenu .menu-head{left:20px;right:20px;top:20px}#gameMenu .legend{left:20px;bottom:14px;gap:12px;font-size:11px}}",
      "@media (max-width:760px),(max-height:520px){#gameMenu .menu-btn,#gameMenu .menu-back{min-height:44px}#gameMenu .stop{width:32px;height:32px}}",
    ].join("");
    document.head.appendChild(style);
  }

  // The course, with the saved state of each map.
  function course() {
    const entries = read(function() { return COURSE_ENTRIES; }, []) || [];
    const progress = window.GoodServiceProgress;
    const unlocked = progress ? progress.unlocked() : 0;
    // The maps to play next: the furthest one open, a map skipped and still
    // to pass, the map the course asks for behind the furthest one (the
    // easier map gone back to, then those after it). Any other open map
    // without a pass was passed over by a quick pass (maps/course-pace.js):
    // open, and not asked for.
    const owed = read(function() { return progress.skippedUnpassed(); }, []) || [];
    const easier = read(function() { return progress.easier(); }, null);
    const levels = [];
    entries.forEach(function(e, i) {
      const best = progress ? progress.best(e.mapId) : null;
      const open = i <= unlocked;
      const tier = best && best.tier ? best.tier : null;
      const wanted = i === unlocked || owed.indexOf(String(e.mapId)) >= 0 || easier === String(e.mapId);
      const state = !open ? "lock" : tier || (wanted ? "next" : "open");
      (levels[e.level] = levels[e.level] || { name: e.name, maps: [] }).maps.push({ index: i, mapId: e.mapId, state: state,
        best: best && Number.isFinite(best.best) ? best.best : null });
    });
    return levels;
  }
  // A stop's mark: its shape tells the tier, so it reads without colour.
  function mark(state, r) {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", String(2 * r + 6)); svg.setAttribute("height", String(2 * r + 6));
    svg.setAttribute("viewBox", (-r - 3) + " " + (-r - 3) + " " + (2 * r + 6) + " " + (2 * r + 6));
    svg.setAttribute("aria-hidden", "true");
    const A = "var(--accent)", T = "var(--text)", P = "var(--panel)", B = "var(--border)";
    let inner = "";
    if (state === "gold") {
      let d = "";
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.28 : r * 0.62;
        d += (i ? "L" : "M") + (rr * Math.cos(a)).toFixed(2) + "," + (rr * Math.sin(a)).toFixed(2);
      }
      inner = '<circle r="' + r + '" style="fill:' + A + '"/><path d="' + d + 'Z" style="fill:' + P + '"/>';
    } else if (state === "silver") {
      inner = '<circle r="' + r + '" style="fill:' + P + ';stroke:' + T + ';stroke-width:2.5"/><circle r="' + (r * 0.42) + '" style="fill:' + T + '"/>';
    } else if (state === "pass") {
      inner = '<circle r="' + r + '" style="fill:' + P + ';stroke:' + T + ';stroke-width:2.5"/>';
    } else if (state === "next") {
      inner = '<circle r="' + r + '" style="fill:' + P + ';stroke:' + A + ';stroke-width:2.5;stroke-dasharray:3.5 2.5"/>';
    } else if (state === "open") {
      inner = '<circle r="' + r + '" style="fill:' + P + ';stroke:' + T + ';stroke-width:1.5;stroke-dasharray:3.5 2.5"/>';
    } else if (state === "full") {
      // A map only the full game has (the demo's level select).
      inner = '<circle r="' + r + '" style="fill:none;stroke:' + B + ';stroke-width:1.5"/>';
    } else {
      inner = '<circle r="' + (r * 0.55) + '" style="fill:' + B + '"/>';
    }
    svg.innerHTML = inner;
    return svg;
  }
  const TIER_WORD = { gold: "Gold", silver: "Silver", pass: "Pass" };
  // A passed map's best efficiency ("97.2%", "100%" for gold, more above the planner's best), or "".
  function bestPct(m) {
    if (!TIER_WORD[m.state]) return "";
    const par = read(function() { return LEVEL_POOLS[m.index][0].parWitness.score; }, null);
    if (!(Number.isFinite(par) && m.best > 0)) return m.state === "gold" ? "100%" : "";
    return m.state === "gold" && m.best > par ? "100%" : scorePercentText(par, m.best);
  }
  function stopLabel(m, k) {
    if (m.state === "lock") return "Map " + (k + 1) + " · locked";
    if (m.state === "next") return "Map " + (k + 1) + " · play next";
    if (m.state === "open") return "Map " + (k + 1) + " · open";
    const pct = bestPct(m);
    return "Map " + (k + 1) + " · " + TIER_WORD[m.state] + (pct ? " " + pct : "");
  }

  function ensure() {
    if (dialog) return dialog;
    css();
    dialog = document.createElement("dialog");
    dialog.id = "gameMenu";
    dialog.setAttribute("aria-label", "Menu");
    // A close asked for by the browser; Escape itself is maps/back-button.js.
    dialog.addEventListener("cancel", function(e) {
      e.preventDefault();
      if (view === "levels" && dialog.dataset.from === "title") showTitle();
      else if (view === "levels" && dialog.dataset.from === "end") showEnd();
      else close();
    });
    dialog.addEventListener("close", function() {
      if (window.GoodServiceTutorial) window.GoodServiceTutorial.update();
    });
    document.body.appendChild(dialog);
    return dialog;
  }
  function openModal() {
    const d = ensure();
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
    }
    if (window.GoodServiceTutorial) window.GoodServiceTutorial.update();
  }
  function close() {
    if (!dialog || !dialog.open) return;
    if (typeof dialog.close === "function") dialog.close(); else { dialog.removeAttribute("open"); dialog.dispatchEvent(new Event("close")); }
  }
  function button(cls, text, small, onclick) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = text;
    if (small) { const s = document.createElement("small"); s.textContent = small; b.appendChild(s); }
    b.onclick = onclick;
    return b;
  }

  function showTitle() {
    const d = ensure();
    view = "title";
    d.innerHTML = "";
    const box = document.createElement("div");
    box.className = "menu-title";
    box.innerHTML = '<div class="menu-kicker">' + (DEMO ? "A transit puzzle \u00b7 Free demo" : "A transit puzzle") + '</div><h1>Good Service</h1>' +
      '<p class="menu-sub">Draw bus routes through a small city, and get every passenger there as fast as the planner can.</p>';
    const entries = read(function() { return COURSE_ENTRIES; }, []) || [];
    const progress = window.GoodServiceProgress;
    const played = progress && (progress.unlocked() > 0 || entries.some(function(e) { return progress.best(e.mapId); }));
    const cur = read(function() { return currentLevelIndex; }, 0), e = entries[cur];
    const where = e ? "Level " + (e.level + 1) + (e.maps > 1 ? "." + (e.map + 1) : "") : "";
    const passed = entries.filter(function(x) { const b = progress && progress.best(x.mapId); return b && b.tier; }).length;
    // Start, for a player with no result yet, opens on the game's
    // introduction (maps/lesson-card.js); it is up before the title goes, so
    // no tip shows in between. Escape still just closes the title.
    const go = button("menu-btn primary", played ? "Continue" : "Start", where, played ? close : function() {
      if (window.GoodServiceLesson && window.GoodServiceLesson.intro) window.GoodServiceLesson.intro();
      close();
    });
    go.id = "menuContinueBtn";
    box.appendChild(go);
    const lv = button("menu-btn", "Levels", passed + " of " + entries.length + " maps", function() { showLevels("title"); });
    lv.id = "menuLevelsBtn";
    box.appendChild(lv);
    // Free play (docs/FREE_PLAY.md, section 6): how many maps are open, or
    // what opens the first.
    const free = freeMaps();
    if (free.length) {
      const open = free.filter(function(f) { return f.open; }).length;
      const fp = button("menu-btn", "Free play", open ? open + " of " + free.length + (free.length === 1 ? " map" : " maps") : free[0].why,
        function() { showFree("title"); });
      fp.id = "menuFreeBtn";
      box.appendChild(fp);
    }
    const st = button("menu-btn", "Settings", "", function() {
      close();
      const s = document.getElementById("settingsPanel");
      progressSummary();
      if (s) s.classList.remove("hidden");
    });
    st.id = "menuSettingsBtn";
    box.appendChild(st);
    d.appendChild(box);
    openModal();
    go.focus();
  }

  // ---- Free play (docs/FREE_PLAY.md, section 6) ----
  // Each map of FREE_MAP_LIBRARY (maps/index.js) opens after its course level,
  // or when the player got ahead of the planner on the map before. A free map
  // plays on its own page (?free=<id>), as the course does on its own.
  function freeMaps() {
    const lib = read(function() { return FREE_MAP_LIBRARY; }, []) || [];
    if (!lib.length) return [];   // the web demo has none (maps/index.js)
    const progress = window.GoodServiceProgress, fp = progress && progress.free;
    // On the course page, note the furthest level open, for the free pages.
    const entries = read(function() { return COURSE_ENTRIES; }, []) || [];
    if (fp && entries.length && progress.unlocked) {
      const e = entries[Math.min(progress.unlocked(), entries.length - 1)];
      if (e) fp.noteCourseLevel(e.level);
      // Levels are zero-based and no position lies past the last one, so a
      // pass on the last course map counts its level as complete (review of
      // #463: 16501 opens after Level 5).
      const last = entries[entries.length - 1], b = progress.best && progress.best(last.mapId);
      if (b && b.tier) fp.noteCourseLevel(last.level + 1);
    }
    const reached = fp ? fp.reachedLevel() : 0;
    return lib.map(function(m, i) {
      const prev = i > 0 && fp ? fp.map(lib[i - 1].id) : null;
      // A test build (src-tauri/perf-overlay.js) opens every map, for phone tests.
      // A map once played stays open, so a map put in between (9501 before
      // 16501, 2026-12-27) closes none the player had reached.
      const own = fp ? fp.map(m.id) : null;
      const open = !!window.goodServiceTestBuild || reached >= m.afterLevel || !!(prev && prev.ahead) || !!own;
      const why = open ? "" : "Opens after Level " + m.afterLevel + (i > 0 ? ", or ahead of the planner on the map before" : "");
      return { id: m.id, tiles: m.tiles, buses: m.buses, open: open, why: why, record: own, n: i + 1 };
    });
  }
  function freeUrl(id) {
    const u = new URL(location.href);
    u.searchParams.delete("tiers"); u.searchParams.delete("title");
    if (id) u.searchParams.set("free", id); else u.searchParams.delete("free");
    return u.href;
  }
  function showFree(from) {
    const d = ensure();
    view = "free";
    d.innerHTML = "";
    const inFree = typeof isFreePlay === "function" && read(isFreePlay, false);
    const head = document.createElement("div");
    head.className = "menu-head";
    head.innerHTML = "<h2>Free play</h2>";
    const back = button("menu-back", from === "title" ? "Back" : "Close", "", function() { if (from === "title") showTitle(); else close(); });
    back.id = "menuBackBtn";
    head.appendChild(back);
    d.appendChild(head);
    const box = document.createElement("div");
    box.className = "menu-title menu-free";
    const here = read(function() { return String(sessionLevelPicks[currentLevelIndex].mapId); }, "");
    freeMaps().forEach(function(m) {
      const rec = m.record;
      const small = !m.open ? m.why : m.tiles + " tiles \u00b7 " + m.buses + " buses" +
        (rec && Number.isFinite(rec.best) ? " \u00b7 best " + rec.best.toFixed(2) + " min" : "") + (rec && rec.ahead ? " \u00b7 ahead of the planner" : "");
      const b = button("menu-btn" + (inFree && here === m.id ? " primary" : ""), "Map " + m.n, small, function() {
        if (!m.open) return;
        if (inFree && here === m.id) { close(); return; }
        location.href = freeUrl(m.id);
      });
      b.disabled = !m.open;
      b.dataset.map = m.id;
      box.appendChild(b);
    });
    if (inFree) {
      const c = button("menu-btn", "Back to the course", "", function() { location.href = freeUrl(null); });
      c.id = "menuCourseBtn";
      box.appendChild(c);
    }
    d.appendChild(box);
    openModal();
    const first = box.querySelector("button:not([disabled])") || back;
    if (first && typeof first.focus === "function") first.focus();
  }

  function showLevels(from) {
    const d = ensure();
    view = "levels";
    d.dataset.from = from || "game";
    d.innerHTML = "";
    const head = document.createElement("div");
    head.className = "menu-head";
    head.innerHTML = "<h2>Levels</h2>";
    const back = button("menu-back", from === "title" || from === "end" ? "Back" : "Close", "", function() {
      if (from === "title") showTitle(); else if (from === "end") showEnd(); else close();
    });
    back.id = "menuBackBtn";
    if (from === "title" || from === "end") head.appendChild(back);
    else {
      // From the game, also the way to the main menu, where free play is
      // (owner's phone test, 2026-12-25: no way out of the course).
      const pair = document.createElement("span");
      pair.style.cssText = "display:flex;gap:8px";
      const title = button("menu-back", "Main menu", "", function() { showTitle(); });
      title.id = "menuTitleBtn";
      pair.appendChild(title); pair.appendChild(back);
      head.appendChild(pair);
    }
    d.appendChild(head);
    // Open before measuring: a closed dialog is 0 x 0, which laid the line out
    // down and off screen when the rail opened it during play (review of #362).
    openModal();
    // The demo's left-out levels follow its own, locked, with no maps.
    const levels = course().concat((DEMO ? DEMO.locked : []).map(function(name) { return { name: name, maps: [], full: true }; }));
    const cur = read(function() { return currentLevelIndex; }, 0);
    const entries = read(function() { return COURSE_ENTRIES; }, []) || [];
    const curLevel = entries[cur] ? entries[cur].level : 0;
    const across = d.clientWidth >= 700 && d.clientWidth > d.clientHeight;
    const line = document.createElement("div");
    line.className = "line " + (across ? "across" : "down");
    const W = d.clientWidth, H = d.clientHeight, n = levels.length;
    const pad = across ? 90 : 0;
    const x0 = across ? pad : 44, y0 = across ? Math.round(H * 0.42) : 120;
    const step = across ? (W - 2 * pad) / Math.max(1, n - 1) : (H - 220) / Math.max(1, n - 1);
    line.style.left = "0"; line.style.top = "0"; line.style.width = W + "px"; line.style.height = H + "px";
    // The line: done up to the furthest level open, track after it.
    const reached = levels.reduce(function(a, l, i) { return l.maps.some(function(m) { return m.state !== "lock"; }) ? i : a; }, 0);
    const seg = function(cls, a, b) {
      const s = document.createElement("div");
      s.className = cls;
      if (across) { s.style.left = (x0 + a * step) + "px"; s.style.top = (y0 - 3) + "px"; s.style.width = ((b - a) * step) + "px"; s.style.height = "6px"; }
      else { s.style.left = (x0 - 3) + "px"; s.style.top = (y0 + a * step) + "px"; s.style.height = ((b - a) * step) + "px"; s.style.width = "6px"; }
      line.appendChild(s);
    };
    seg("track", 0, n - 1);
    if (reached > 0) seg("done", 0, reached);
    const tip = document.createElement("div");
    tip.className = "menu-tip";
    levels.forEach(function(l, i) {
      const st = document.createElement("div");
      const locked = l.maps.every(function(m) { return m.state === "lock"; });
      st.className = "station" + (locked ? " locked" : "") + (i === curLevel ? " current" : "");
      st.dataset.level = String(i + 1);
      const boxEl = document.createElement("div");
      boxEl.className = "box"; boxEl.textContent = String(i + 1);
      const text = document.createElement("div");
      const name = document.createElement("div");
      name.className = "name"; name.textContent = l.name;
      const stops = document.createElement("div");
      stops.className = "stops";
      let tag = null;
      if (l.full) {
        st.dataset.full = "1";
        tag = document.createElement("div");
        tag.className = "full-mark"; tag.textContent = "Full game";
      }
      l.maps.forEach(function(m, k) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "stop " + m.state;
        b.dataset.map = m.mapId; b.dataset.state = m.state;
        const label = "Level " + (i + 1) + ", " + stopLabel(m, k);
        b.setAttribute("aria-label", label);
        b.appendChild(mark(m.state, 9));
        const pct = bestPct(m);
        if (pct) {
          const p = document.createElement("span");
          p.className = "pct"; p.textContent = pct; p.setAttribute("aria-hidden", "true");
          b.classList.add("has-pct"); b.appendChild(p);
        }
        b.disabled = m.state === "lock";
        const showTip = function() {
          tip.textContent = stopLabel(m, k);
          tip.style.display = "block";
          const r = b.getBoundingClientRect(), dr = d.getBoundingClientRect();
          tip.style.left = Math.round(Math.min(dr.width - tip.offsetWidth - 8, Math.max(8, r.left - dr.left + r.width / 2 - tip.offsetWidth / 2))) + "px";
          tip.style.top = Math.round(r.bottom - dr.top + 8) + "px";
        };
        b.addEventListener("pointerenter", showTip);
        b.addEventListener("focus", showTip);
        b.addEventListener("pointerleave", function() { tip.style.display = "none"; });
        b.addEventListener("blur", function() { tip.style.display = "none"; });
        b.onclick = function() {
          if (m.state === "lock") return;
          close();
          if (m.index !== read(function() { return currentLevelIndex; }, -1) && typeof loadLevel === "function") {
            Promise.resolve(loadLevel(m.index)).catch(function(err) { console.error("FATAL: level failed PAR witness verification", err); });
          }
        };
        stops.appendChild(b);
      });
      // The demo: the maps only the full game has, as hollow rings after the
      // level's own (owner, 2026-12-13; the legend says "Full game").
      const more = DEMO && DEMO.more ? DEMO.more[i] || 0 : 0;
      if (more) {
        const group = document.createElement("span");
        group.className = "full-maps";
        group.style.display = "contents";
        group.setAttribute("role", "img");
        group.setAttribute("aria-label", more + (more === 1 ? " more map" : " more maps") + " in the full game");
        for (let k = 0; k < more; k++) {
          const ring = document.createElement("span");
          ring.className = "stop full"; ring.dataset.state = "full";
          ring.appendChild(mark("full", 4.5));
          group.appendChild(ring);
        }
        stops.appendChild(group);
      }
      if (across) { st.appendChild(boxEl); st.appendChild(name); st.appendChild(stops); if (tag) st.appendChild(tag); st.style.left = (x0 + i * step) + "px"; st.style.top = (y0 - 17) + "px"; }
      else { st.appendChild(boxEl); text.appendChild(name); text.appendChild(stops); if (tag) text.appendChild(tag); st.appendChild(text); st.style.left = (x0 - 17) + "px"; st.style.top = (y0 + i * step - 17) + "px"; }
      line.appendChild(st);
    });
    d.appendChild(line);
    d.appendChild(tip);
    const legend = document.createElement("div");
    legend.className = "legend";
    // "Open" only when a map is: most players never see one.
    const anyOpen = levels.some(function(l) { return l.maps.some(function(m) { return m.state === "open"; }); });
    [["gold", "Gold"], ["silver", "Silver"], ["pass", "Pass"], ["next", "Next"]].concat(anyOpen ? [["open", "Open"]] : [], DEMO ? [["full", "Full game"]] : []).forEach(function(p) {
      const s = document.createElement("span"); s.appendChild(mark(p[0], p[0] === "full" ? 3.5 : 7)); s.appendChild(document.createTextNode(p[1])); legend.appendChild(s);
    });
    d.appendChild(legend);
    openModal();
    const focus = d.querySelector(".stop.next") || d.querySelector('.stop[data-map="' + (entries[cur] && entries[cur].mapId) + '"]') || back;
    if (focus && typeof focus.focus === "function") focus.focus();
  }

  // The credits on the end screen: one line each (owner, 2026-11-24: the
  // tools and the font for now; names are added here; owner, 2026-12-13:
  // one byline first, then labelled lines, not three verbs in a row).
  const CREDITS = ["A game by Jakub Lubaszewski at Inteltransit", "Tools: Claude Code", "Font: Oxanium (SIL Open Font License)"];
  // The byline ends in the company's logo (owner, 2026-12-13): the original
  // (arrows, black letters) over a white glow of the letters, fading outward,, so they read
  // on the dark screen. Its <title> keeps the line's text "... at Inteltransit".
  const INTELTRANSIT_URL = "https://inteltransit.com";
  const INTELTRANSIT_LOGO = '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Inteltransit" viewBox="48 1156 2056 409"><title>Inteltransit</title><filter id="inteltransit-glow" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="22"/><feComponentTransfer><feFuncA type="linear" slope="2.4"/></feComponentTransfer></filter><g fill="#fff" stroke="#fff" stroke-width="24" stroke-linejoin="round" filter="url(#inteltransit-glow)"><polygon points="219.2,1247.8 269.3,1247.8 269.3,1468.7 219.2,1468.7"/><path d="M317.1 1300.7l40.7 0 3.4 21.3 1.3 0c7.3,-6.8 15.2,-12.7 23.7,-17.8 8.6,-5 18.7,-7.6 30.2,-7.6 18.3,0 31.6,6 39.8,18 8.3,11.9 12.4,28.5 12.4,49.7l0 104.4 -49.8 0 0 -97.9c0,-12.2 -1.7,-20.6 -4.9,-25.1 -3.3,-4.5 -8.6,-6.8 -15.8,-6.8 -6.3,0 -11.7,1.5 -16.3,4.3 -4.5,2.8 -9.4,6.8 -14.9,12l0 113.5 -49.8 0 0 -168 0 0z"/><path d="M517.7 1339.6l-23 0 0 -36.9 25.7 -2 5.8 -44.7 41.3 0 0 44.7 40.4 0 0 38.9 -40.4 0 0 67.4c0,9.5 2,16.3 6,20.5 3.9,4.2 9.2,6.3 15.7,6.3 2.7,0 5.5,-0.4 8.3,-1 2.9,-0.7 5.4,-1.5 7.7,-2.4l7.7 36.2c-4.5,1.4 -9.8,2.7 -15.9,4.1 -6.1,1.3 -13.2,2 -21.3,2 -10.4,0 -19.3,-1.6 -26.6,-4.7 -7.4,-3.2 -13.4,-7.6 -18,-13.2 -4.6,-5.7 -8,-12.5 -10.2,-20.5 -2.1,-8 -3.2,-16.9 -3.2,-26.6l0 -68.1z"/><path d="M627.5 1384.7c0,-13.6 2.3,-25.8 6.8,-36.8 4.5,-10.9 10.4,-20.2 17.8,-27.7 7.3,-7.6 15.7,-13.4 25.2,-17.5 9.5,-4.1 19.3,-6.1 29.5,-6.1 12,0 22.4,2 31.4,6.1 8.9,4.1 16.3,9.7 22.3,16.9 6,7.3 10.5,15.8 13.4,25.6 2.9,9.8 4.4,20.5 4.4,32 0,4.5 -0.2,8.7 -0.7,12.4 -0.4,3.7 -0.9,6.6 -1.3,8.6l-100.7 0c2.3,12.9 7.3,22.2 15.1,28 7.8,5.7 17.4,8.6 28.7,8.6 11.9,0 24,-3.7 36.2,-11.2l16.6 30.2c-8.6,5.8 -18.1,10.5 -28.6,13.8 -10.5,3.4 -20.9,5.1 -31,5.1 -12,0 -23.2,-2 -33.6,-5.9 -10.4,-4 -19.4,-9.7 -27.1,-17.3 -7.7,-7.5 -13.7,-16.7 -17.9,-27.6 -4.3,-10.8 -6.5,-23.2 -6.5,-37.2zm108.5 -17.3c0,-9.7 -2.2,-17.6 -6.5,-23.7 -4.3,-6.1 -11.5,-9.2 -21.7,-9.2 -7.9,0 -14.8,2.7 -20.8,8 -6,5.3 -9.9,13.6 -11.7,24.9l60.7 0z"/><path d="M812.9 1231.3l49.8 0 0 187.2c0,5.2 0.9,8.8 2.9,10.9 1.9,2 3.9,3 5.9,3 1.1,0 2.1,0 2.9,0 0.8,0 1.8,-0.2 3.2,-0.7l6.1 37c-2.7,1.1 -6.2,2 -10.3,2.8 -4.2,0.8 -9.1,1.2 -14.8,1.2 -8.6,0 -15.8,-1.3 -21.7,-4 -5.8,-2.8 -10.5,-6.5 -14,-11.4 -3.5,-4.8 -6.1,-10.7 -7.7,-17.6 -1.5,-6.9 -2.3,-14.6 -2.3,-23.2l0 -185.2z"/><path d="M916.6 1339.6l-23.1 0 0 -36.9 25.8 -2 5.7 -44.7 41.4 0 0 44.7 40.3 0 0 38.9 -40.3 0 0 67.4c0,9.5 2,16.3 5.9,20.5 4,4.2 9.2,6.3 15.8,6.3 2.7,0 5.4,-0.4 8.3,-1 2.8,-0.7 5.3,-1.5 7.6,-2.4l7.8 36.2c-4.5,1.4 -9.8,2.7 -15.9,4.1 -6.1,1.3 -13.3,2 -21.4,2 -10.4,0 -19.2,-1.6 -26.6,-4.7 -7.3,-3.2 -13.3,-7.6 -17.9,-13.2 -4.7,-5.7 -8.1,-12.5 -10.2,-20.5 -2.2,-8 -3.2,-16.9 -3.2,-26.6l0 -68.1z"/><path d="M1039.6 1300.7l40.6 0 3.4 29.4 1.4 0c6.1,-11.5 13.4,-19.9 22,-25.4 8.6,-5.4 17.2,-8.1 25.8,-8.1 4.7,0 8.6,0.3 11.7,0.9 3,0.5 5.8,1.4 8.3,2.5l-8.2 43c-3.1,-0.9 -6.1,-1.6 -8.8,-2 -2.7,-0.5 -5.9,-0.7 -9.5,-0.7 -6.3,0 -12.9,2.3 -19.8,6.8 -6.9,4.5 -12.6,12.5 -17.1,24l0 97.6 -49.8 0 0 -168 0 0z"/><path d="M1158.5 1421.9c0,-17.6 7.5,-31.4 22.4,-41.3 14.9,-9.9 38.9,-16.6 72.2,-20 -0.5,-7.4 -2.8,-13.4 -6.8,-17.8 -4.1,-4.4 -10.6,-6.6 -19.7,-6.6 -7.2,0 -14.4,1.4 -21.7,4.1 -7.2,2.7 -14.9,6.4 -23,11.2l-17.6 -32.9c10.8,-6.5 22.2,-11.8 34,-15.9 11.9,-4.1 24.5,-6.1 37.8,-6.1 21.7,0 38.2,6.2 49.7,18.5 11.4,12.3 17.1,31.4 17.1,57.4l0 96.2 -40.7 0 -3.7 -17.3 -1 0c-7.3,6.3 -14.9,11.4 -22.9,15.4 -8,3.9 -16.8,5.9 -26.3,5.9 -7.7,0 -14.5,-1.3 -20.6,-3.9 -6.1,-2.6 -11.3,-6.2 -15.6,-10.8 -4.3,-4.6 -7.7,-10 -10,-16.1 -2.4,-6.1 -3.6,-12.8 -3.6,-20zm47.5 -3.7c0,5.4 1.7,9.4 5.2,12 3.5,2.6 8.2,3.9 14.1,3.9 5.8,0 10.8,-1.2 14.9,-3.7 4,-2.5 8.3,-6 12.9,-10.5l0 -29.5c-17.9,2.5 -30.2,6.1 -37,10.9 -6.8,4.7 -10.1,10.3 -10.1,16.9z"/><path d="M1345.6 1300.7l40.6 0 3.4 21.3 1.4 0c7.2,-6.8 15.1,-12.7 23.7,-17.8 8.6,-5 18.6,-7.6 30.1,-7.6 18.3,0 31.6,6 39.9,18 8.2,11.9 12.3,28.5 12.3,49.7l0 104.4 -49.8 0 0 -97.9c0,-12.2 -1.6,-20.6 -4.9,-25.1 -3.3,-4.5 -8.5,-6.8 -15.7,-6.8 -6.4,0 -11.8,1.5 -16.3,4.3 -4.5,2.8 -9.5,6.8 -14.9,12l0 113.5 -49.8 0 0 -168 0 0z"/><path d="M1546.8 1418.2c7.7,5.9 15.1,10.3 22.1,13.2 7,2.9 14.1,4.4 21.3,4.4 7.5,0 12.9,-1.2 16.3,-3.7 3.4,-2.5 5.1,-6 5.1,-10.5 0,-2.7 -1,-5.2 -2.9,-7.3 -1.9,-2.1 -4.5,-4.1 -7.8,-5.9 -3.3,-1.8 -7,-3.5 -11,-4.9 -4.1,-1.5 -8.3,-3.1 -12.6,-4.9 -5.2,-2.1 -10.3,-4.4 -15.5,-7.2 -5.2,-2.7 -10,-6 -14.3,-9.9 -4.3,-4 -7.8,-8.6 -10.5,-13.9 -2.7,-5.3 -4,-11.5 -4,-18.5 0,-7.7 1.5,-14.8 4.5,-21.3 3.1,-6.6 7.4,-12.1 13.1,-16.6 5.6,-4.5 12.4,-8.1 20.3,-10.7 7.9,-2.6 16.7,-3.9 26.4,-3.9 12.9,0 24.2,2.2 33.9,6.6 9.7,4.4 18.2,9.3 25.4,14.8l-22.3 29.8c-6.1,-4.6 -12.1,-8.1 -18,-10.5 -5.9,-2.5 -11.7,-3.8 -17.6,-3.8 -12.7,0 -19,4.4 -19,13.2 0,2.7 0.9,5.1 2.7,7 1.8,1.9 4.3,3.6 7.3,5.2 3.1,1.6 6.6,3.1 10.5,4.6 4,1.5 8.1,3 12.4,4.6 5.4,2 10.8,4.3 16.1,6.9 5.3,2.6 10.1,5.8 14.6,9.7 4.4,3.8 7.9,8.5 10.6,14 2.7,5.6 4.1,12.2 4.1,19.8 0,7.7 -1.5,14.8 -4.4,21.4 -2.9,6.5 -7.4,12.2 -13.2,17.1 -5.9,4.8 -13.1,8.7 -21.7,11.5 -8.6,2.8 -18.5,4.2 -29.8,4.2 -11.1,0 -22.5,-2.1 -34.1,-6.4 -11.6,-4.3 -21.7,-9.9 -30.3,-16.9l22.3 -31.2z"/><path d="M1710.9 1276c-8.4,0 -15.3,-2.5 -20.7,-7.3 -5.4,-4.9 -8.1,-11.1 -8.1,-18.8 0,-7.7 2.7,-13.9 8.1,-18.6 5.4,-4.8 12.3,-7.2 20.7,-7.2 8.5,0 15.5,2.4 20.8,7.2 5.3,4.7 8,10.9 8,18.6 0,7.7 -2.7,13.9 -8,18.8 -5.3,4.8 -12.3,7.3 -20.8,7.3zm-24.8 24.7l49.8 0 0 168 -49.8 0 0 -168z"/><path d="M1786.4 1339.6l-23 0 0 -36.9 25.7 -2 5.8 -44.7 41.3 0 0 44.7 40.4 0 0 38.9 -40.4 0 0 67.4c0,9.5 2,16.3 6,20.5 3.9,4.2 9.2,6.3 15.7,6.3 2.7,0 5.5,-0.4 8.3,-1 2.8,-0.7 5.4,-1.5 7.6,-2.4l7.8 36.2c-4.5,1.4 -9.8,2.7 -15.9,4.1 -6.1,1.3 -13.2,2 -21.3,2 -10.4,0 -19.3,-1.6 -26.6,-4.7 -7.4,-3.2 -13.4,-7.6 -18,-13.2 -4.6,-5.7 -8,-12.5 -10.2,-20.5 -2.1,-8 -3.2,-16.9 -3.2,-26.6l0 -68.1z"/></g><polygon fill="#00CCCC" points="1951.5,1564.8 2103.5,1360.7 1951.5,1156.7 1722.2,1156.7 1722.2,1564.8"/><polygon fill="#00CCCC" points="277.9,1564.8 429.9,1360.7 277.9,1156.7 48.7,1156.7 48.7,1564.8"/><polygon fill="#99FFFF" points="1126.2,1564.8 1278.2,1360.7 1126.2,1156.7 896.9,1156.7 896.9,1564.8"/><g fill="#000"><polygon points="219.2,1247.8 269.3,1247.8 269.3,1468.7 219.2,1468.7"/><path d="M317.1 1300.7l40.7 0 3.4 21.3 1.3 0c7.3,-6.8 15.2,-12.7 23.7,-17.8 8.6,-5 18.7,-7.6 30.2,-7.6 18.3,0 31.6,6 39.8,18 8.3,11.9 12.4,28.5 12.4,49.7l0 104.4 -49.8 0 0 -97.9c0,-12.2 -1.7,-20.6 -4.9,-25.1 -3.3,-4.5 -8.6,-6.8 -15.8,-6.8 -6.3,0 -11.7,1.5 -16.3,4.3 -4.5,2.8 -9.4,6.8 -14.9,12l0 113.5 -49.8 0 0 -168 0 0z"/><path d="M517.7 1339.6l-23 0 0 -36.9 25.7 -2 5.8 -44.7 41.3 0 0 44.7 40.4 0 0 38.9 -40.4 0 0 67.4c0,9.5 2,16.3 6,20.5 3.9,4.2 9.2,6.3 15.7,6.3 2.7,0 5.5,-0.4 8.3,-1 2.9,-0.7 5.4,-1.5 7.7,-2.4l7.7 36.2c-4.5,1.4 -9.8,2.7 -15.9,4.1 -6.1,1.3 -13.2,2 -21.3,2 -10.4,0 -19.3,-1.6 -26.6,-4.7 -7.4,-3.2 -13.4,-7.6 -18,-13.2 -4.6,-5.7 -8,-12.5 -10.2,-20.5 -2.1,-8 -3.2,-16.9 -3.2,-26.6l0 -68.1z"/><path d="M627.5 1384.7c0,-13.6 2.3,-25.8 6.8,-36.8 4.5,-10.9 10.4,-20.2 17.8,-27.7 7.3,-7.6 15.7,-13.4 25.2,-17.5 9.5,-4.1 19.3,-6.1 29.5,-6.1 12,0 22.4,2 31.4,6.1 8.9,4.1 16.3,9.7 22.3,16.9 6,7.3 10.5,15.8 13.4,25.6 2.9,9.8 4.4,20.5 4.4,32 0,4.5 -0.2,8.7 -0.7,12.4 -0.4,3.7 -0.9,6.6 -1.3,8.6l-100.7 0c2.3,12.9 7.3,22.2 15.1,28 7.8,5.7 17.4,8.6 28.7,8.6 11.9,0 24,-3.7 36.2,-11.2l16.6 30.2c-8.6,5.8 -18.1,10.5 -28.6,13.8 -10.5,3.4 -20.9,5.1 -31,5.1 -12,0 -23.2,-2 -33.6,-5.9 -10.4,-4 -19.4,-9.7 -27.1,-17.3 -7.7,-7.5 -13.7,-16.7 -17.9,-27.6 -4.3,-10.8 -6.5,-23.2 -6.5,-37.2zm108.5 -17.3c0,-9.7 -2.2,-17.6 -6.5,-23.7 -4.3,-6.1 -11.5,-9.2 -21.7,-9.2 -7.9,0 -14.8,2.7 -20.8,8 -6,5.3 -9.9,13.6 -11.7,24.9l60.7 0z"/><path d="M812.9 1231.3l49.8 0 0 187.2c0,5.2 0.9,8.8 2.9,10.9 1.9,2 3.9,3 5.9,3 1.1,0 2.1,0 2.9,0 0.8,0 1.8,-0.2 3.2,-0.7l6.1 37c-2.7,1.1 -6.2,2 -10.3,2.8 -4.2,0.8 -9.1,1.2 -14.8,1.2 -8.6,0 -15.8,-1.3 -21.7,-4 -5.8,-2.8 -10.5,-6.5 -14,-11.4 -3.5,-4.8 -6.1,-10.7 -7.7,-17.6 -1.5,-6.9 -2.3,-14.6 -2.3,-23.2l0 -185.2z"/><path d="M916.6 1339.6l-23.1 0 0 -36.9 25.8 -2 5.7 -44.7 41.4 0 0 44.7 40.3 0 0 38.9 -40.3 0 0 67.4c0,9.5 2,16.3 5.9,20.5 4,4.2 9.2,6.3 15.8,6.3 2.7,0 5.4,-0.4 8.3,-1 2.8,-0.7 5.3,-1.5 7.6,-2.4l7.8 36.2c-4.5,1.4 -9.8,2.7 -15.9,4.1 -6.1,1.3 -13.3,2 -21.4,2 -10.4,0 -19.2,-1.6 -26.6,-4.7 -7.3,-3.2 -13.3,-7.6 -17.9,-13.2 -4.7,-5.7 -8.1,-12.5 -10.2,-20.5 -2.2,-8 -3.2,-16.9 -3.2,-26.6l0 -68.1z"/><path d="M1039.6 1300.7l40.6 0 3.4 29.4 1.4 0c6.1,-11.5 13.4,-19.9 22,-25.4 8.6,-5.4 17.2,-8.1 25.8,-8.1 4.7,0 8.6,0.3 11.7,0.9 3,0.5 5.8,1.4 8.3,2.5l-8.2 43c-3.1,-0.9 -6.1,-1.6 -8.8,-2 -2.7,-0.5 -5.9,-0.7 -9.5,-0.7 -6.3,0 -12.9,2.3 -19.8,6.8 -6.9,4.5 -12.6,12.5 -17.1,24l0 97.6 -49.8 0 0 -168 0 0z"/><path d="M1158.5 1421.9c0,-17.6 7.5,-31.4 22.4,-41.3 14.9,-9.9 38.9,-16.6 72.2,-20 -0.5,-7.4 -2.8,-13.4 -6.8,-17.8 -4.1,-4.4 -10.6,-6.6 -19.7,-6.6 -7.2,0 -14.4,1.4 -21.7,4.1 -7.2,2.7 -14.9,6.4 -23,11.2l-17.6 -32.9c10.8,-6.5 22.2,-11.8 34,-15.9 11.9,-4.1 24.5,-6.1 37.8,-6.1 21.7,0 38.2,6.2 49.7,18.5 11.4,12.3 17.1,31.4 17.1,57.4l0 96.2 -40.7 0 -3.7 -17.3 -1 0c-7.3,6.3 -14.9,11.4 -22.9,15.4 -8,3.9 -16.8,5.9 -26.3,5.9 -7.7,0 -14.5,-1.3 -20.6,-3.9 -6.1,-2.6 -11.3,-6.2 -15.6,-10.8 -4.3,-4.6 -7.7,-10 -10,-16.1 -2.4,-6.1 -3.6,-12.8 -3.6,-20zm47.5 -3.7c0,5.4 1.7,9.4 5.2,12 3.5,2.6 8.2,3.9 14.1,3.9 5.8,0 10.8,-1.2 14.9,-3.7 4,-2.5 8.3,-6 12.9,-10.5l0 -29.5c-17.9,2.5 -30.2,6.1 -37,10.9 -6.8,4.7 -10.1,10.3 -10.1,16.9z"/><path d="M1345.6 1300.7l40.6 0 3.4 21.3 1.4 0c7.2,-6.8 15.1,-12.7 23.7,-17.8 8.6,-5 18.6,-7.6 30.1,-7.6 18.3,0 31.6,6 39.9,18 8.2,11.9 12.3,28.5 12.3,49.7l0 104.4 -49.8 0 0 -97.9c0,-12.2 -1.6,-20.6 -4.9,-25.1 -3.3,-4.5 -8.5,-6.8 -15.7,-6.8 -6.4,0 -11.8,1.5 -16.3,4.3 -4.5,2.8 -9.5,6.8 -14.9,12l0 113.5 -49.8 0 0 -168 0 0z"/><path d="M1546.8 1418.2c7.7,5.9 15.1,10.3 22.1,13.2 7,2.9 14.1,4.4 21.3,4.4 7.5,0 12.9,-1.2 16.3,-3.7 3.4,-2.5 5.1,-6 5.1,-10.5 0,-2.7 -1,-5.2 -2.9,-7.3 -1.9,-2.1 -4.5,-4.1 -7.8,-5.9 -3.3,-1.8 -7,-3.5 -11,-4.9 -4.1,-1.5 -8.3,-3.1 -12.6,-4.9 -5.2,-2.1 -10.3,-4.4 -15.5,-7.2 -5.2,-2.7 -10,-6 -14.3,-9.9 -4.3,-4 -7.8,-8.6 -10.5,-13.9 -2.7,-5.3 -4,-11.5 -4,-18.5 0,-7.7 1.5,-14.8 4.5,-21.3 3.1,-6.6 7.4,-12.1 13.1,-16.6 5.6,-4.5 12.4,-8.1 20.3,-10.7 7.9,-2.6 16.7,-3.9 26.4,-3.9 12.9,0 24.2,2.2 33.9,6.6 9.7,4.4 18.2,9.3 25.4,14.8l-22.3 29.8c-6.1,-4.6 -12.1,-8.1 -18,-10.5 -5.9,-2.5 -11.7,-3.8 -17.6,-3.8 -12.7,0 -19,4.4 -19,13.2 0,2.7 0.9,5.1 2.7,7 1.8,1.9 4.3,3.6 7.3,5.2 3.1,1.6 6.6,3.1 10.5,4.6 4,1.5 8.1,3 12.4,4.6 5.4,2 10.8,4.3 16.1,6.9 5.3,2.6 10.1,5.8 14.6,9.7 4.4,3.8 7.9,8.5 10.6,14 2.7,5.6 4.1,12.2 4.1,19.8 0,7.7 -1.5,14.8 -4.4,21.4 -2.9,6.5 -7.4,12.2 -13.2,17.1 -5.9,4.8 -13.1,8.7 -21.7,11.5 -8.6,2.8 -18.5,4.2 -29.8,4.2 -11.1,0 -22.5,-2.1 -34.1,-6.4 -11.6,-4.3 -21.7,-9.9 -30.3,-16.9l22.3 -31.2z"/><path d="M1710.9 1276c-8.4,0 -15.3,-2.5 -20.7,-7.3 -5.4,-4.9 -8.1,-11.1 -8.1,-18.8 0,-7.7 2.7,-13.9 8.1,-18.6 5.4,-4.8 12.3,-7.2 20.7,-7.2 8.5,0 15.5,2.4 20.8,7.2 5.3,4.7 8,10.9 8,18.6 0,7.7 -2.7,13.9 -8,18.8 -5.3,4.8 -12.3,7.3 -20.8,7.3zm-24.8 24.7l49.8 0 0 168 -49.8 0 0 -168z"/><path d="M1786.4 1339.6l-23 0 0 -36.9 25.7 -2 5.8 -44.7 41.3 0 0 44.7 40.4 0 0 38.9 -40.4 0 0 67.4c0,9.5 2,16.3 6,20.5 3.9,4.2 9.2,6.3 15.7,6.3 2.7,0 5.5,-0.4 8.3,-1 2.8,-0.7 5.4,-1.5 7.6,-2.4l7.8 36.2c-4.5,1.4 -9.8,2.7 -15.9,4.1 -6.1,1.3 -13.2,2 -21.3,2 -10.4,0 -19.3,-1.6 -26.6,-4.7 -7.4,-3.2 -13.4,-7.6 -18,-13.2 -4.6,-5.7 -8,-12.5 -10.2,-20.5 -2.1,-8 -3.2,-16.9 -3.2,-26.6l0 -68.1z"/></g></svg>';
  // The end screen, after the course's last map is passed (owner, 2026-11-24):
  // the tier of every map by level, the tally, Levels and the title, credits.
  function showEnd() {
    const d = ensure();
    view = "end";
    d.innerHTML = "";
    const levels = course();
    const box = document.createElement("div");
    box.className = "menu-title menu-end";
    const n = levels.length;
    // A map opened past without a pass (maps/hint-ladder.js) is still to pass:
    // the course is not complete yet (review of #380).
    const owed = read(function() { return window.GoodServiceProgress.skippedUnpassed(); }, []) || [];
    const owedAt = owed.map(function(id) { return read(function() { return courseIndexOf(id); }, -1); }).filter(function(i) { return i >= 0; });
    if (owedAt.length) {
      const e = read(function() { return COURSE_ENTRIES[owedAt[0]]; }, null);
      const where = e ? "Level " + (e.level + 1) + (e.maps > 1 ? "." + (e.map + 1) : "") : "";
      box.innerHTML = '<div class="menu-kicker">Almost there</div><h1>One map still to pass.</h1><p class="menu-sub"></p>';
      box.querySelector(".menu-sub").textContent = "You skipped " + (where || "a map") + ". Pass it to complete the course.";
    } else if (DEMO) {
      // The demo's end (DECISIONS.md, "The web demo"): what the full game
      // holds, and the store page when there is one.
      box.innerHTML = '<div class="menu-kicker">Demo complete</div><h1>Thanks for playing.</h1><p class="menu-sub"></p>';
      const played = read(function() { return COURSE_ENTRIES.length; }, 0);
      box.querySelector(".menu-sub").textContent = "That was " + played + " of the full game\u2019s " + DEMO.fullMaps + " maps, from " + n +
        " of its " + DEMO.fullLevels + " levels. " + (DEMO.fullMaps - played) + " more wait there, up to whole cities, with the planner\u2019s best to match on every one.";
    } else {
      // Maps a quick pass moved the player past (maps/course-pace.js) are
      // open and not owed: the course is complete, and the screen says
      // they are there.
      let open = 0;
      levels.forEach(function(l) { l.maps.forEach(function(m) { if (m.state === "open" || m.state === "next") open++; }); });
      box.innerHTML = '<div class="menu-kicker">Course complete</div><h1>Good service, every line.</h1>' +
        '<p class="menu-sub">All ' + n + ' levels passed. ' + (open ? (open === 1 ? 'One more map is' : open + ' more maps are') + ' open in Levels. ' : '') +
        'Go back for gold on any map: the planner\u2019s best is always there to match.</p>';
    }
    const tally = { gold: 0, silver: 0, pass: 0 };
    levels.forEach(function(l) { l.maps.forEach(function(m) { if (tally[m.state] !== undefined) tally[m.state]++; }); });
    const t = document.createElement("div");
    t.className = "end-tally";
    ["gold", "silver", "pass"].forEach(function(k) {
      const sp = document.createElement("span"); sp.dataset.tier = k; sp.appendChild(mark(k, 8));
      sp.appendChild(document.createTextNode(tally[k] + " " + k)); t.appendChild(sp);
    });
    box.appendChild(t);
    const rows = document.createElement("div");
    rows.className = "end-rows";
    levels.forEach(function(l, i) {
      const r = document.createElement("div");
      r.className = "end-row";
      r.innerHTML = '<span class="end-n">' + (i + 1) + '</span><span class="end-name"></span><span class="end-marks"></span>';
      r.querySelector(".end-name").textContent = l.name;
      l.maps.forEach(function(m, k) {
        const w = document.createElement("span");
        w.dataset.state = m.state;
        w.setAttribute("title", stopLabel(m, k));
        w.appendChild(mark(m.state, 7));
        r.querySelector(".end-marks").appendChild(w);
      });
      rows.appendChild(r);
    });
    box.appendChild(rows);
    if (owedAt.length) {
      const go = button("menu-btn primary", "Play it", "", function() {
        close();
        Promise.resolve(loadLevel(owedAt[0])).catch(function(err) { console.error("FATAL: level failed PAR witness verification", err); });
      });
      go.id = "menuEndOwedBtn";
      box.appendChild(go);
    }
    if (WISHLIST) {
      const w = document.createElement("a");
      w.className = owedAt.length ? "menu-btn" : "menu-btn primary";
      w.id = "menuEndWishlistBtn";
      w.href = WISHLIST; w.target = "_blank"; w.rel = "noopener";
      w.textContent = "Wishlist on Steam";
      box.appendChild(w);
    }
    const lv = button(owedAt.length || WISHLIST ? "menu-btn" : "menu-btn primary", "Levels", "replay any map", function() { showLevels("end"); });
    lv.id = "menuEndLevelsBtn";
    box.appendChild(lv);
    const ti = button("menu-btn", "Title screen", "", showTitle);
    ti.id = "menuEndTitleBtn";
    box.appendChild(ti);
    d.appendChild(box);
    const cr = document.createElement("div");
    cr.className = "end-credits";
    cr.innerHTML = "<b>Credits</b>";
    CREDITS.forEach(function(c) {
      const line = document.createElement("div");
      if (/ at Inteltransit$/.test(c)) {
        line.className = "brand";
        // The web demo links the logo (owner, 2026-12-13); the apps have no
        // tested way to open an outside page, so there it stays a picture.
        line.innerHTML = c.replace(/Inteltransit$/, "") + (DEMO ? '<a href="' + INTELTRANSIT_URL + '" target="_blank" rel="noopener">' + INTELTRANSIT_LOGO + "</a>" : INTELTRANSIT_LOGO);
      }
      else line.textContent = c;
      cr.appendChild(line);
    });
    d.appendChild(cr);
    openModal();
    (box.querySelector("#menuEndOwedBtn") || box.querySelector("#menuEndWishlistBtn") || lv).focus();
  }

  // The settings panel's progress line: how far the course is played.
  function progressSummary() {
    const el = document.getElementById("settingsProgressSummary");
    const entries = read(function() { return COURSE_ENTRIES; }, []) || [];
    const progress = window.GoodServiceProgress;
    if (!el || !progress || !entries.length) return;
    let passed = 0, gold = 0;
    entries.forEach(function(e) { const b = progress.best(e.mapId); if (b && b.tier) { passed++; if (b.tier === "gold") gold++; } });
    el.textContent = passed + " of " + entries.length + " maps passed \u00b7 " + gold + " gold";
  }

  window.GoodServiceMenu = { showTitle: showTitle, showLevels: showLevels, showFree: showFree, freeMaps: freeMaps, showEnd: showEnd, close: close, CREDITS: CREDITS, progressSummary: progressSummary,
    open: function() { return !!dialog && dialog.open; }, view: function() { return dialog && dialog.open ? view : null; } };

  if (typeof window.addEventListener !== "function") return;
  window.addEventListener("load", function() {
    setTimeout(function() {
      const settingsBtn = document.getElementById("settingsBtn");
      if (settingsBtn) settingsBtn.addEventListener("click", progressSummary);
      const btn = document.getElementById("menuBtn");
      // The tools' tier mode has no course (maps/index.js): no level select
      // there, so no Levels button (review of #362). Nor has free play
      // from the developer URL (?free=<id>): it opens straight on its map.
      const free = typeof freePlayMapRequested === "function" && !!read(freePlayMapRequested, null);
      const tiers = (typeof tierModeRequested === "function" && read(tierModeRequested, false)) || free;
      // On a free-play map the menu button opens free play's list, with the
      // way back to the course.
      if (btn && free) btn.onclick = function() { showFree("game"); };
      else if (btn && tiers) btn.hidden = true;
      else if (btn) btn.onclick = function() { showLevels("game"); };
      let skip = tiers;
      try { if (/(?:^|[?&])title=0(?:&|$)/.test(location.search)) skip = true; } catch (err) {}
      if (!skip) showTitle();
    }, 0);
  });
})();
