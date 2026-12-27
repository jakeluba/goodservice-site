/* "Your networks": every network the player has scored on this map, behind
   one button beside Undo. Undo goes back one step; this goes back to any
   earlier network. A panel like the timetable's lists them best first: one
   picture for each set of routes, and beside it each way its buses were
   shared out, with the wait between buses, the score and Restore. So two
   networks with the same picture differ only in their buses, and another
   picture is another idea (owner, 2026-12-26; DECISIONS.md).

   It replaced the Solution space chart (owner, 2026-12-25; DECISIONS.md):
   the chart's own job, where a network sits among the planner's, is what the
   percentage already says, and it held a row of the score box all the time.
   The list itself, the miniatures and Restore are maps/index.js's
   (GoodServiceTriedNetworks, restoreTriedNetwork); nothing here scores. */
(function () {
  "use strict";

  // maps/index.js publishes the tried networks in its own load handler:
  // defer one task so that they exist.
  window.addEventListener("load", function () { setTimeout(init, 0); });

  const NOTE = "Every network you have scored on this map, best first: a picture for each set of routes, and each way you shared out its buses. Restore puts one back on the map.";
  // The course's search only ever improves the score it shows, so a network
  // changed before the end is worth at least what it showed. Free play's
  // first figure is an estimate, not a floor (maps/free-play-score.js).
  const NOTE_PROVISIONAL = " \u201cAt least\u201d marks one you changed before its score was final.";
  const NOTE_ESTIMATE = " \u201cAbout\u201d marks one you changed before its score was final.";
  const OTHER_PANELS = ["odPanel", "infoPanel", "settingsPanel", "timetablePanel"];
  const OTHER_BUTTONS = ["odBtn", "infoBtn", "settingsBtn", "timetableBtn", "menuBtn"];

  function init() {
    const tried = window.GoodServiceTriedNetworks;
    const button = document.getElementById("yourNetworksBtn");
    const mapWrap = document.getElementById("mapWrap");
    if (!tried || !button || !mapWrap || document.getElementById("yourNetworksPanel")) return;

    const style = document.createElement("style");
    style.id = "yourNetworksCss";
    style.textContent = [
      "#yourNetworksPanel .yn-group{display:grid;grid-template-columns:112px minmax(0,1fr);gap:12px;padding:12px 0;border-top:1px solid var(--border-soft)}",
      "#yourNetworksPanel .yn-group:first-child{border-top:0;padding-top:0}",
      "#yourNetworksPanel .yn-mini{aspect-ratio:1/1;align-self:start;overflow:hidden;border:1px solid var(--border);background:rgba(255,255,255,.03)}",
      // The set of routes on the map: a frame in the accent colour; its row says so in words.
      "#yourNetworksPanel .yn-group.on .yn-mini{border-color:var(--accent)}",
      "#yourNetworksPanel .solution-history-card{display:flex!important;box-sizing:border-box;",
      "width:100%;height:100%;margin:0!important;padding:5px!important;border:0!important;background:transparent!important}",
      "#yourNetworksPanel .solution-history-card svg{flex:1 1 auto;min-height:0;width:100%!important;height:auto!important;margin:0!important}",
      // One set of columns for a group's heading and rows: score, minutes,
      // Restore. The heading names the minutes, so it stands over them.
      "#yourNetworksPanel .yn-rows{display:grid;grid-template-columns:auto minmax(0,1fr) auto;column-gap:8px;align-content:start;min-width:0}",
      "#yourNetworksPanel .yn-head,#yourNetworksPanel .yn-row{display:grid;grid-template-columns:subgrid;grid-column:1/-1;align-items:center}",
      "#yourNetworksPanel .yn-head{font:400 12px/1.2 var(--sans);color:var(--muted);padding-bottom:4px}",
      "#yourNetworksPanel .yn-head span{grid-column:2/-1}",
      "#yourNetworksPanel .yn-row{min-height:var(--ui-control-size,36px);padding:3px 0;border-top:1px solid var(--border-soft)}",
      "#yourNetworksPanel .yn-score{display:flex;flex-direction:column;gap:3px;min-width:46px}",
      "#yourNetworksPanel .yn-least{font:400 12px/1 var(--sans);color:var(--muted)}",
      "#yourNetworksPanel .yn-pct{font:600 16px/1 var(--display);color:var(--text);font-variant-numeric:tabular-nums}",
      "#yourNetworksPanel .yn-row.provisional .yn-pct{color:var(--muted)}",
      "#yourNetworksPanel .yn-mins{display:flex;flex-wrap:wrap;gap:3px 7px;font:600 12px/1.2 var(--display);font-variant-numeric:tabular-nums}",
      "#yourNetworksPanel .yn-here{font:400 12px/1.2 var(--sans);color:var(--accent);text-align:right}",
      "#yourNetworksPanel .yn-restore{min-height:30px!important;padding:4px 10px!important}",
      "#yourNetworksPanel [hidden]{display:none!important}",
      "@media (orientation:portrait) and (max-width:600px){#yourNetworksPanel .yn-restore{min-height:44px!important}}",
    ].join("");
    document.head.appendChild(style);

    const panel = document.createElement("div");
    panel.id = "yourNetworksPanel";
    panel.className = "info-panel hidden";
    panel.innerHTML = '<p class="card-title">Your networks<button class="action-btn" id="closeYourNetworksBtn" style="padding:2px 8px;">Close</button></p>' +
      '<p class="od-note" id="yourNetworksNote"></p><div id="yourNetworksGrid"></div>';
    mapWrap.appendChild(panel);
    const grid = panel.querySelector("#yourNetworksGrid");
    const note = panel.querySelector("#yourNetworksNote");
    const groups = {};         // set of routes -> its picture and rows
    const rows = {};           // ordinal -> its row: a tried network's routes never change

    function isOpen() { return !panel.classList.contains("hidden"); }
    function setOpen(open) {
      panel.classList.toggle("hidden", !open);
      button.setAttribute("aria-expanded", String(!!open));
      if (!open) return;
      OTHER_PANELS.forEach(function (id) {
        const other = document.getElementById(id);
        if (other) other.classList.add("hidden");
      });
      render();
    }
    button.setAttribute("aria-controls", panel.id);
    button.addEventListener("click", function () { setOpen(!isOpen()); });
    panel.querySelector("#closeYourNetworksBtn").addEventListener("click", function (event) {
      event.stopPropagation();
      setOpen(false);
    });
    // One panel at a time, as the others keep it among themselves.
    document.addEventListener("click", function (event) {
      const pressed = event.target && event.target.closest ? event.target.closest("button") : null;
      if (pressed && OTHER_BUTTONS.indexOf(pressed.id) >= 0) setOpen(false);
    }, true);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && isOpen()) setOpen(false);
    });

    function hasPar() { return typeof PAR !== "undefined" && Number(PAR) > 0; }
    function scoreText(minutes) {
      if (hasPar() && minutes > 0 && typeof scorePercentText === "function") return scorePercentText(Number(PAR), minutes);
      // Free play has no planner's best to compare with: the minutes.
      return Number.isFinite(minutes) ? minutes.toFixed(2) + " min" : "";
    }
    function liveSignature() {
      try {
        return routes.filter(function (r) { return r.buses > 0; }).map(function (r) {
          return r.buses + "@" + (r.route.edges || []).map(function (e) { return e.u + ">" + e.v; }).join(",");
        }).sort().join("||");
      } catch (err) { return null; }
    }

    // The set of routes a network runs, whatever buses each has.
    function routeSet(net) {
      const shapes = net.routes.map(function (r) { return r.shape; });
      return shapes.length && shapes.every(Boolean) ? shapes.slice().sort().join("||") : "#" + net.signature;
    }
    function makeGroup(key) {
      const el = document.createElement("div");
      el.className = "yn-group";
      el.innerHTML = '<div class="yn-mini"></div><div class="yn-rows"><div class="yn-head"><span>a bus every \u2026 min</span></div></div>';
      return { key: key, el: el, mini: el.firstChild, rows: el.lastChild, order: [] };
    }
    function makeRow(net, group) {
      const row = document.createElement("div");
      row.className = "yn-row";
      row.dataset.ordinal = net.ordinal;
      row.innerHTML = '<span class="yn-score"><span class="yn-least" hidden>at least</span><span class="yn-pct"></span></span>' +
        '<span class="yn-mins"></span><span class="yn-end"><span class="yn-here" hidden>on the map</span>' +
        '<button type="button" class="action-btn yn-restore">Restore</button></span>';
      // The minutes, in the order and the colours of the picture's routes: a
      // figure is read against its line, whatever colour this try had it in.
      const mins = row.querySelector(".yn-mins");
      const left = net.routes.slice();
      group.order.map(function (drawn) {
        const at = left.findIndex(function (r) { return r.shape === drawn.shape; });
        return at < 0 ? null : { color: drawn.color, minutes: left.splice(at, 1)[0].minutes };
      }).concat(left).forEach(function (r) {
        if (!r) return;
        const span = document.createElement("span");
        span.style.color = r.color;
        span.textContent = r.minutes;
        mins.appendChild(span);
      });
      mins.setAttribute("aria-label", "A bus every " + Array.prototype.map.call(mins.children, function (x) { return x.textContent; }).join(", ") + " minutes");
      row.querySelector(".yn-restore").addEventListener("click", function () {
        const restore = row.querySelector(".yn-restore");
        if (restore.disabled || typeof window.restoreTriedNetwork !== "function") return;
        // The network, its buses and its score request are in place on the
        // next frame; this row then says "on the map".
        restore.disabled = true;
        window.restoreTriedNetwork(net.ordinal);
        sync();
        // A phone's panel covers the map the player wants to see next.
        if (panel.offsetWidth > window.innerWidth * 0.8) setOpen(false);
      });
      return row;
    }

    // The words and switches of each row: its score, whether it is the
    // network on the map, and what Restore will do or why it cannot now (the
    // same guards as undo: maps/route-undo.js).
    function sync() {
      const nets = tried.list();
      const live = liveSignature();
      const blocked = window.GoodServiceUndo && window.GoodServiceUndo.blockedReason ? window.GoodServiceUndo.blockedReason() : null;
      const onGroup = {};
      nets.forEach(function (net) {
        const row = rows[net.ordinal];
        if (!row) return;
        const onMap = typeof window.triedNetworkOnMap === "function" ? window.triedNetworkOnMap(net.ordinal) : live === net.signature;
        if (onMap) onGroup[row.el.parentNode.parentNode.dataset.set] = true;
        row.el.classList.toggle("on", onMap);
        row.el.classList.toggle("provisional", !!net.provisional);
        const pct = row.el.querySelector(".yn-pct"), least = row.el.querySelector(".yn-least");
        const text = scoreText(net.score);
        if (pct.textContent !== text) pct.textContent = text;
        const leastText = hasPar() ? "at least" : "about";
        if (least.textContent !== leastText) least.textContent = leastText;
        least.hidden = !net.provisional;
        pct.title = !net.provisional ? "" : "You changed this network before its timetable search ended" +
          (hasPar() ? ": its final score is this or better." : ". Restore it to have it scored to the end.");
        row.el.querySelector(".yn-here").hidden = !onMap;
        const restore = row.el.querySelector(".yn-restore");
        restore.hidden = onMap;
        let disabled = true, title = "Restore this network as one edit. Undo takes it back.";
        if (!net.restorable) title = "This network was saved without its route shapes, so it cannot be restored.";
        else if (onMap) title = "This is the network on the map.";
        else if (blocked) title = "Restore \u2014 " + blocked;
        else disabled = false;
        if (restore.disabled !== disabled) restore.disabled = disabled;
        if (restore.title !== title) { restore.title = title; restore.setAttribute("aria-label", title); }
      });
      Object.keys(groups).forEach(function (key) { groups[key].el.classList.toggle("on", !!onGroup[groups[key].el.dataset.set]); });
    }

    let setCount = 0, seenResets = tried.resets();
    function render() {
      // Another map (or this one again): its networks are numbered from 1
      // again, so the rows kept by number are the old map's. Dropped here,
      // open or closed (review of #569: a closed panel kept them, and showed
      // the old map's minutes beside the new map's first score).
      if (tried.resets() !== seenResets) {
        seenResets = tried.resets();
        Object.keys(rows).forEach(function (ordinal) { rows[ordinal].el.remove(); delete rows[ordinal]; });
        Object.keys(groups).forEach(function (key) { groups[key].el.remove(); delete groups[key]; });
      }
      const nets = tried.list();
      // Dimmed like Undo with nothing to undo.
      const label = nets.length ? "Your networks" : "Your networks: none scored yet";
      button.disabled = !nets.length && !isOpen();
      if (button.title !== label) { button.title = label; button.setAttribute("aria-label", label); }
      if (!isOpen()) return;
      const text = nets.length ? NOTE + (nets.some(function (n) { return n.provisional; }) ? (hasPar() ? NOTE_PROVISIONAL : NOTE_ESTIMATE) : "")
        : "No network has been scored on this map yet.";
      if (note.textContent !== text) note.textContent = text;
      // The sets of routes, in the order of their best network; each set's
      // networks best first (the list is).
      const sets = [], members = {}, wanted = {};
      nets.forEach(function (net) {
        const key = routeSet(net);
        if (!members[key]) { members[key] = []; sets.push(key); }
        members[key].push(net);
        wanted[net.ordinal] = true;
      });
      Object.keys(rows).forEach(function (ordinal) {
        if (!wanted[ordinal]) { rows[ordinal].el.remove(); delete rows[ordinal]; }
      });
      Object.keys(groups).forEach(function (key) {
        if (!members[key]) { groups[key].el.remove(); delete groups[key]; }
      });
      // A group or a row is moved only when out of place, so a press on a
      // button is never lost to a redraw; a new group gets its picture once
      // it is on the page (its drawn size sets the lane gap).
      sets.forEach(function (key, i) {
        let group = groups[key];
        const fresh = !group;
        if (fresh) { group = groups[key] = makeGroup(key); group.el.dataset.set = String(++setCount); }
        if (grid.children[i] !== group.el) grid.insertBefore(group.el, grid.children[i] || null);
        if (fresh) {
          group.order = members[key][0].routes.map(function (r) { return { shape: r.shape, color: r.color }; });
          tried.miniature(members[key][0].ordinal, group.mini);
        }
        members[key].forEach(function (net, k) {
          let row = rows[net.ordinal];
          if (!row) row = rows[net.ordinal] = { el: makeRow(net, group) };
          // After the group's heading.
          if (group.rows.children[k + 1] !== row.el) group.rows.insertBefore(row.el, group.rows.children[k + 1] || null);
        });
      });
      sync();
    }

    let queued = false;
    function queueRender() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; render(); });
    }
    // Which card is on the map changes with every edit, with or without a
    // new try. maps/index.js has wrapped renderControls by now; it is async,
    // so the refresh waits for the network it resolved to.
    if (typeof renderControls === "function") {
      const original = renderControls;
      renderControls = async function () {
        const result = await original.apply(this, arguments);
        queueRender();
        return result;
      };
    }
    // Drawing starts, drags and checks finish without a redraw.
    setInterval(function () { if (isOpen()) sync(); }, 250);
    tried.onChange(queueRender);
    render();
  }
})();
