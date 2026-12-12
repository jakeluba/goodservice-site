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
             locked map a small grey dot. Pointing at a stop (or focusing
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
      "#gameMenu .line.across .stops{justify-content:center}",
      "#gameMenu .stop{width:26px;height:26px;padding:0;border:0;background:transparent;cursor:pointer;display:flex;align-items:center;justify-content:center}",
      "#gameMenu .stop:disabled{cursor:default}",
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
    const levels = [];
    entries.forEach(function(e, i) {
      const best = progress ? progress.best(e.mapId) : null;
      const open = i <= unlocked;
      const tier = best && best.tier ? best.tier : null;
      const state = !open ? "lock" : tier || "next";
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
    } else {
      inner = '<circle r="' + (r * 0.55) + '" style="fill:' + B + '"/>';
    }
    svg.innerHTML = inner;
    return svg;
  }
  const TIER_WORD = { gold: "Gold", silver: "Silver", pass: "Pass" };
  function stopLabel(m, k) {
    if (m.state === "lock") return "Map " + (k + 1) + " · locked";
    if (m.state === "next") return "Map " + (k + 1) + " · play next";
    const par = read(function() { return LEVEL_POOLS[m.index][0].parWitness.score; }, null);
    const pct = m.state === "gold" ? "100%" :
      (Number.isFinite(par) && m.best ? (Math.min(99.9, Math.floor(1000 * par / m.best + 1e-9) / 10)).toFixed(1) + "%" : "");
    return "Map " + (k + 1) + " · " + TIER_WORD[m.state] + (pct ? " " + pct : "");
  }

  function ensure() {
    if (dialog) return dialog;
    css();
    dialog = document.createElement("dialog");
    dialog.id = "gameMenu";
    dialog.setAttribute("aria-label", "Menu");
    // Escape is Continue on the title, Back on the level select.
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
    const where = e ? "Level " + (e.level + 1) + (e.maps > 1 ? " · " + (e.map + 1) + " of " + e.maps : "") : "";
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
    head.appendChild(back);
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
      if (l.full) {
        st.dataset.full = "1";
        const tag = document.createElement("div");
        tag.className = "full-mark"; tag.textContent = "Full game";
        stops.appendChild(tag);
      }
      l.maps.forEach(function(m, k) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "stop " + m.state;
        b.dataset.map = m.mapId; b.dataset.state = m.state;
        const label = "Level " + (i + 1) + ", " + stopLabel(m, k);
        b.setAttribute("aria-label", label);
        b.appendChild(mark(m.state, 9));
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
      if (across) { st.appendChild(boxEl); st.appendChild(name); st.appendChild(stops); st.style.left = (x0 + i * step) + "px"; st.style.top = (y0 - 17) + "px"; }
      else { st.appendChild(boxEl); text.appendChild(name); text.appendChild(stops); st.appendChild(text); st.style.left = (x0 - 17) + "px"; st.style.top = (y0 + i * step - 17) + "px"; }
      line.appendChild(st);
    });
    d.appendChild(line);
    d.appendChild(tip);
    const legend = document.createElement("div");
    legend.className = "legend";
    [["gold", "Gold"], ["silver", "Silver"], ["pass", "Pass"], ["next", "Next"]].forEach(function(p) {
      const s = document.createElement("span"); s.appendChild(mark(p[0], 7)); s.appendChild(document.createTextNode(p[1])); legend.appendChild(s);
    });
    d.appendChild(legend);
    openModal();
    const focus = d.querySelector(".stop.next") || d.querySelector('.stop[data-map="' + (entries[cur] && entries[cur].mapId) + '"]') || back;
    if (focus && typeof focus.focus === "function") focus.focus();
  }

  // The credits on the end screen: one line each (owner, 2026-11-24: the
  // tools and the font for now; names are added here).
  const CREDITS = ["Built with Claude Code", "Font: Oxanium (SIL Open Font License)"];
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
      const where = e ? "Level " + (e.level + 1) + " \u00b7 " + (e.map + 1) + " of " + e.maps : "";
      box.innerHTML = '<div class="menu-kicker">Almost there</div><h1>One map still to pass.</h1><p class="menu-sub"></p>';
      box.querySelector(".menu-sub").textContent = "You skipped " + (where || "a map") + ". Pass it to complete the course.";
    } else if (DEMO) {
      // The demo's end (DECISIONS.md, "The web demo"): what the full game
      // holds, and the store page when there is one.
      box.innerHTML = '<div class="menu-kicker">Demo complete</div><h1>Thanks for playing.</h1><p class="menu-sub"></p>';
      const played = read(function() { return COURSE_ENTRIES.length; }, 0);
      box.querySelector(".menu-sub").textContent = "That was " + played + " of the full game\u2019s " + DEMO.fullMaps + " maps, from " + n +
        " of its " + DEMO.fullLevels + " levels. " + (DEMO.fullMaps - played) + " more wait there, up to whole cities, with the planner\u2019s best to match on every one.";
    } else
    box.innerHTML = '<div class="menu-kicker">Course complete</div><h1>Good service, every line.</h1>' +
      '<p class="menu-sub">All ' + n + ' levels passed. Go back for gold on any map: the planner\u2019s best is always there to match.</p>';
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
      const s = document.createElement("small"); s.textContent = "\u2197"; w.appendChild(s);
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
    CREDITS.forEach(function(c) { const line = document.createElement("div"); line.textContent = c; cr.appendChild(line); });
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

  window.GoodServiceMenu = { showTitle: showTitle, showLevels: showLevels, showEnd: showEnd, close: close, CREDITS: CREDITS, progressSummary: progressSummary,
    open: function() { return !!dialog && dialog.open; }, view: function() { return dialog && dialog.open ? view : null; } };

  if (typeof window.addEventListener !== "function") return;
  window.addEventListener("load", function() {
    setTimeout(function() {
      const settingsBtn = document.getElementById("settingsBtn");
      if (settingsBtn) settingsBtn.addEventListener("click", progressSummary);
      const btn = document.getElementById("menuBtn");
      // The tools' tier mode has no course (maps/index.js): no level select
      // there, so no Levels button (review of #362).
      const tiers = typeof tierModeRequested === "function" && read(tierModeRequested, false);
      if (btn && tiers) btn.hidden = true;
      else if (btn) btn.onclick = function() { showLevels("game"); };
      let skip = tiers;
      try { if (/(?:^|[?&])title=0(?:&|$)/.test(location.search)) skip = true; } catch (err) {}
      if (!skip) showTitle();
    }, 0);
  });
})();
