/* Phone notes line (owner, 2026-12-22, option A; DECISIONS.md, same date).

   On a phone the notes under the score (the route note, the hints, the
   lesson debrief and the bus notice) stacked up and covered most of the
   map. Where the score box is compact (the media query below, also in
   maps/layout-shell.css), they fold into one line under the score: the most
   important note's headline, and a button that opens them all ("3 notes ▾")
   and closes them again ("Hide ▴"). Opened notes close by themselves when
   the player starts drawing, edits the network or changes map, so the map
   comes back for the next move. The score, the status line and Next stay
   as they are. The desktop layout is unchanged.

   Display only: it never changes routes, buses, scoring or the simulation.
   The notes' own modules (maps/route-notes.js, maps/hint-ladder.js,
   maps/lesson-debrief.js, transitionStatus in the page) are unchanged; this
   reads what they show, on its own clock. Hiding and opening are a class on
   the score box, so a tap answers in the same frame. */
(function() {
  "use strict";
  const COMPACT = "(orientation:portrait) and (max-width:600px), (max-height:520px)";
  // Most important first: the one whose headline the line shows.
  const NOTES = ["routeNote", "lessonDebrief", "hintLadder", "transitionStatus"];
  const REFRESH_MS = 250;
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }

  let strip = null, text = null, button = null, open = false, openedFor = null, shownKey = "";
  const media = typeof window.matchMedia === "function" ? window.matchMedia(COMPACT) : null;
  function compact() { return !!(media && media.matches); }

  // A note its module shows (its own display, not this module's hiding).
  function shown(el) {
    return !!el && !el.hidden && el.style.display !== "none" && el.textContent.trim() !== "";
  }
  function headline(el) {
    const head = el.querySelector("[class$='-head']");
    const lesson = el.querySelector(".note-lesson");
    // "New lesson: Swap for a better route" -> "New lesson:": the note's
    // head names the route and the change; the lesson's name is one tap away.
    return { lesson: lesson ? lesson.textContent.split(":")[0].trim() : "",
             head: (head ? head.textContent : el.textContent).replace(/\s+/g, " ").trim() };
  }
  // What decides whether opened notes should close: the map, the drawing,
  // the network on screen.
  function workKey() {
    return read(function() {
      return currentLevelIndex + "|" + (drawing ? "d" : "") + "|" +
        activeNetworkSignature(routes.filter(function(r) { return r.buses > 0; }));
    }, null);
  }

  function ensure() {
    if (strip && strip.isConnected) return strip;
    const hud = document.getElementById("layoutTopHud");
    if (!hud) return null;
    strip = document.createElement("div");
    strip.id = "hudNotes";
    text = document.createElement("div");
    text.className = "hud-notes-text";
    text.setAttribute("role", "status");
    button = document.createElement("button");
    button.type = "button";
    button.className = "hud-notes-btn";
    button.setAttribute("aria-controls", NOTES.join(" "));
    button.addEventListener("click", function() { setOpen(!open); });
    strip.appendChild(text);
    strip.appendChild(button);
    hud.appendChild(strip);
    return strip;
  }
  function setOpen(value) {
    open = !!value;
    openedFor = open ? workKey() : null;
    const hud = document.getElementById("layoutTopHud");
    if (hud) hud.classList.toggle("notes-open", open);
    shownKey = "";
    refresh();
  }

  function refresh() {
    const hud = document.getElementById("layoutTopHud");
    if (!hud || !ensure()) return;
    const list = NOTES.map(function(id) { return document.getElementById(id); }).filter(shown);
    if (open && (!list.length || workKey() !== openedFor)) { setOpen(false); return; }
    const on = compact() && list.length > 0;
    hud.classList.toggle("has-notes", on);
    if (!on) return;
    const h = headline(list[0]);
    const label = open ? "Hide \u25b4" : (list.length > 1 ? list.length + " notes \u25be" : "More \u25be");
    const key = open + "|" + h.lesson + "|" + h.head + "|" + label;
    if (key === shownKey) return;
    shownKey = key;
    text.textContent = "";
    if (!open) {
      if (h.lesson) {
        const b = document.createElement("span");
        b.className = "hud-notes-lesson";
        b.textContent = h.lesson + ": ";
        text.appendChild(b);
      }
      text.appendChild(document.createTextNode(h.head));
    }
    button.textContent = label;
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Hide the notes" : "Show " + (list.length > 1 ? "all " + list.length + " notes" : "the whole note"));
  }

  window.GoodServiceHudNotes = { refresh: refresh, setOpen: setOpen, isOpen: function() { return open; }, COMPACT: COMPACT };
  if (typeof window.addEventListener === "function") window.addEventListener("load", function() {
    setInterval(refresh, REFRESH_MS);
    if (media && typeof media.addEventListener === "function") media.addEventListener("change", refresh);
  });
})();
