/* The lesson card and the lessons a player has met (DECISIONS.md, "Lesson
   card" and 2026-12-08 "Lessons follow the player").

   A lesson is one of the rules whose advice the game can give (maps/skills.js:
   a skill with a `detail` line). No level opens with one (owner, 2026-12-08):
   a lesson is met when a scored network breaks its rule and the note under
   Next names it (maps/route-notes.js). The note's "Lesson" button opens this
   card: the rule's title, its one-line lesson and a second line, in a native
   modal <dialog> over the dimmed map. Nothing opens it but that button.

   met() lists the lessons met so far, kept in localStorage (LESSON_STORE) and
   cleared with the saved progress (maps/progress.js). The post-pass debrief
   (maps/lesson-debrief.js) recalls only lessons met.

   The same card introduces the game (DECISIONS.md, 2026-11-30): when a new
   player presses Start on the title (maps/menu.js), intro() shows what the
   job is, in the first map's own terms: its places, its trips an hour and
   its buses. Not on later visits (the title then says Continue), and not
   without the title (?title=0, the tools' tier mode). While a card is open
   the tips wait (maps/tutorial.js).

   Display only: it never changes routes, buses, scoring or the simulation. */
(function() {
  "use strict";
  const LESSON_STORE = "goodService.lessons.v1";
  function read(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v; } catch (err) { return fallback; } }

  // A rule's lesson, or null if the game does not teach it.
  function lesson(id) {
    const skill = read(function() { return MAP_SKILLS_DATA.skills[id]; }, null);
    return skill && skill.lesson && skill.detail ? { id: id, title: skill.title || id, lesson: skill.lesson, detail: skill.detail,
      trap: skill.trap || "" } : null;
  }
  // The lessons met, in the order they were met.
  function met() {
    const a = read(function() { return JSON.parse(localStorage.getItem(LESSON_STORE) || "[]"); }, []);
    return Array.isArray(a) ? a.filter(function(id) { return !!lesson(id); }) : [];
  }
  // Marks a lesson met; true if it was new.
  function meet(id) {
    if (!lesson(id)) return false;
    const a = met();
    if (a.indexOf(id) >= 0) return false;
    a.push(id);
    try { localStorage.setItem(LESSON_STORE, JSON.stringify(a)); } catch (err) {}
    return true;
  }

  // The introduction, from the map on screen: "El Camino, Pico and Fremont
  // make 150 trips an hour between them." Only on the course's first map, and
  // only when the map can say all of it.
  function introFor() {
    if (read(function() { return currentLevelIndex; }, -1) !== 0) return null;
    const names = read(function() { return Object.keys(GRAPH.places).map(function(p) { return placeName(p); }); }, []).filter(Boolean);
    const trips = Math.round(read(function() { return Object.keys(DEMAND).reduce(function(n, k) { return n + (+DEMAND[k] || 0); }, 0); }, 0));
    const buses = read(function() { return budget; }, 0);
    if (names.length < 2 || !(trips > 0) || !(buses > 0)) return null;
    const list = names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
    return { id: "intro", kicker: "Good Service \u00b7 The job", title: "Nobody here has a bus",
      lesson: list + " make " + trips + " trips an hour between them. The longer people wait, the more of them drive.",
      detail: (buses === 1 ? "You have one bus. Draw its route" : "You have " + buses + " buses. Draw their routes") +
        " and get everyone there as fast as the best planner could.", trap: "" };
  }

  // A native modal <dialog> (review of #347): showModal() keeps the keyboard
  // inside it (Tab cannot reach the dimmed game behind) and makes the rest of
  // the page inert. Its backdrop dims the whole screen, the HUD and rails
  // included.
  let card = null, shownFor = null;
  function css() {
    if (document.getElementById("lessonCardCss")) return;
    const style = document.createElement("style");
    style.id = "lessonCardCss";
    style.textContent = [
      "#lessonCard{box-sizing:border-box;width:min(440px,calc(100% - 32px));max-width:none;margin:auto;padding:22px 24px;",
      "background:var(--panel);color:var(--text);border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:0}",
      "#lessonCard::backdrop{background:rgba(10,12,14,.55)}",
      "#lessonCard .lesson-kicker{font:600 11px/1 var(--sans);letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}",
      "#lessonCard .lesson-title{font:600 26px/1.15 var(--display);margin:8px 0 6px}",
      // A headline of at most eight words, then a smaller line (the tutorial
      // research's rule; DECISIONS.md 2026-11-25), then the trap's name, which
      // the post-pass debrief asks about (maps/lesson-debrief.js).
      "#lessonCard .lesson-text{font:600 16px/1.35 var(--sans);color:var(--text)}",
      "#lessonCard .lesson-detail{font:13px/1.45 var(--sans);color:var(--muted);margin-top:6px}",
      "#lessonCard .lesson-trap{font:600 12px/1.3 var(--sans);color:var(--accent);margin-top:10px}",
      "#lessonCard .lesson-detail:empty,#lessonCard .lesson-trap:empty{display:none}",
      "#lessonCard .lesson-row{display:flex;justify-content:flex-end;margin-top:16px}",
      "#lessonCard button{font:600 13px var(--sans);background:var(--accent);color:#1a1a1a;border:0;padding:0 18px;min-height:40px;cursor:pointer}",
      "#lessonCard button:hover{filter:brightness(1.08)}",
      "@media (max-width:760px),(max-height:520px){#lessonCard button{min-height:44px}}",
    ].join("");
    document.head.appendChild(style);
  }

  // Without native modal dialogs (every target has them: Chromium, WebView2,
  // Safari 15.4+), the card is skipped and play goes on: a stand-in could not
  // close or isolate input reliably (second review of #347).
  function supported() {
    return typeof window.HTMLDialogElement === "function" &&
      typeof window.HTMLDialogElement.prototype.showModal === "function" &&
      typeof window.HTMLDialogElement.prototype.close === "function";
  }
  function open() { return !!card && card.open === true; }
  function close() {
    if (!open()) return;
    card.close();  // the "close" event tells the tips; focus returns by itself
  }
  // A lesson's card, on request; true if it opened.
  function showCard(id) {
    const l = lesson(id);
    if (!l || !supported()) return false;
    present(l, "Lesson", { level: read(function() { return currentLevelIndex; }, 0), skill: l.id }, "Close");
    return open();
  }
  // The game's introduction; true if it opened.
  function intro() {
    const l = introFor();
    if (!l || !supported() || open()) return false;
    present(l, l.kicker, { level: 0, skill: null, intro: true }, "Start");
    return open();
  }
  function present(l, kicker, shown, button) {
    if (!document.body) return;
    css();
    if (!card) {
      card = document.createElement("dialog");
      card.id = "lessonCard";
      card.setAttribute("aria-labelledby", "lessonTitle");
      card.innerHTML = '<div class="lesson-kicker"></div><div class="lesson-title" id="lessonTitle"></div>' +
        '<div class="lesson-text"></div><div class="lesson-detail"></div><div class="lesson-trap"></div><div class="lesson-row"><button type="button">Start</button></div>';
      card.querySelector("button").addEventListener("click", close);
      // Enter activates the focused Start; Escape is the dialog's own cancel.
      // A tap on the backdrop does nothing, so the card is not dismissed
      // before it is read, and the tap does not reach the map.
      card.addEventListener("close", function() {
        // The tips waited while the card was open.
        if (window.GoodServiceTutorial) window.GoodServiceTutorial.update();
      });
      document.body.appendChild(card);
    }
    card.querySelector(".lesson-kicker").textContent = kicker;
    card.querySelector(".lesson-title").textContent = l.title;
    card.querySelector(".lesson-text").textContent = l.lesson;
    card.querySelector(".lesson-detail").textContent = l.detail;
    card.querySelector(".lesson-trap").textContent = l.trap ? "Trap to avoid: " + l.trap : "";
    card.querySelector("button").textContent = button;
    shownFor = shown;
    if (!card.open) card.showModal();
    const btn = card.querySelector("button");
    if (btn && typeof btn.focus === "function") { try { btn.focus({ preventScroll: true }); } catch (err) {} }
    if (window.GoodServiceTutorial) window.GoodServiceTutorial.update();
  }

  window.GoodServiceLesson = { open: open, close: close, card: showCard, intro: intro, lesson: lesson, met: met, meet: meet,
    shown: function() { return open() ? shownFor : null; } };

  if (typeof window.addEventListener !== "function") return;
  window.addEventListener("load", function() {
    setTimeout(function() {
      // A card belongs to the map it was opened on.
      if (typeof loadLevel === "function") {
        const load = loadLevel;
        loadLevel = function() {
          const out = load.apply(this, arguments);
          close(); shownFor = null;
          return out;
        };
      }
    }, 0);
  });
})();
