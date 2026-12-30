/* The resume screen (owner, 2026-12-29: "do it like other successful games
   do"; DECISIONS.md 2026-12-29, "A resume screen"). A map opened with its
   saved network may get its saved city back (maps/sim-save.js), a few
   seconds into the page: 3.5 s on 5501, 9 s on 16501, page load included.
   Until then a fresh city runs, which the player must neither see nor
   change: as a game loads a save, a screen covers the game from the first
   frame until the saved city is the one on it.

   - Shown at once (this script runs just after the keeper) when the keeper
     put a saved network back (__networkKeepPending). Taken away as soon as
     there is no save of this map to wait for, or once the restore is decided:
     with the simulation in its worker, once the page draws the saved city.
   - Opaque, so nothing of the fresh city shows; pointer and key input stop at
     it. The title (maps/menu.js) is a modal above it: Continue pressed early
     shows this screen, then the saved city.
   - Three short lines, as the title's: "Good Service", "Resuming", "Your city,
     as you left it.", and the bar (owner: the first, longer text was too busy).
   - A minute at most, whatever happens.
   - The bar moves while it waits, to say the game is working (CLAUDE.md,
     "The game's state is always clear"); with reduced motion it stands.
   Display only. */
(function () {
  "use strict";
  // Right after the keeper, before the save's own script (maps/sim-save.js),
  // whose prerequisites these are: without them nothing would take it away.
  if (!window.__networkKeepPending || typeof document === "undefined" || typeof Worker !== "function" || !window.indexedDB ||
    typeof CompressionStream !== "function") return;
  if (window.__resumeScreenAway) return;   // nothing to wait for, known already
  const MAX_MS = 60000;

  const style = document.createElement("style");
  style.textContent = [
    "#resumeScreen{position:fixed;inset:0;z-index:2147483000;background:var(--bg,#111310);color:var(--text,#f2efe7);",
    "font-family:var(--sans,sans-serif);display:flex;align-items:center;transition:opacity .25s linear}",
    "#resumeScreen.gone{opacity:0}",
    "#resumeScreen .resume-box{margin-left:72px;width:min(380px,calc(100% - 96px))}",
    "#resumeScreen .resume-kicker{font:600 11px/1 var(--sans,sans-serif);letter-spacing:.14em;text-transform:uppercase;color:var(--accent,#ddb44f)}",
    "#resumeScreen .resume-title{font:620 32px/1.1 var(--display,sans-serif);letter-spacing:-.02em;margin:12px 0 8px}",
    "#resumeScreen .resume-line{font:14px/1.45 var(--sans,sans-serif);color:var(--muted,#a1a69c);margin:0 0 22px}",
    "#resumeScreen .resume-bar{position:relative;height:2px;background:var(--border,#343a31);overflow:hidden}",
    "#resumeScreen .resume-bar i{position:absolute;top:0;bottom:0;left:0;width:30%;background:var(--accent,#ddb44f);animation:resumeBar 1.2s ease-in-out infinite alternate}",
    "@keyframes resumeBar{from{transform:translateX(0)}to{transform:translateX(233%)}}",
    "@media (prefers-reduced-motion:reduce){#resumeScreen .resume-bar i{animation:none;width:100%}}",
    "@media (max-width:520px){#resumeScreen .resume-box{margin-left:24px;width:calc(100% - 48px)}}"
  ].join("");
  document.head.appendChild(style);

  const el = document.createElement("div");
  el.id = "resumeScreen";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.setAttribute("aria-busy", "true");
  el.innerHTML = '<div class="resume-box"><div class="resume-kicker">Good Service</div><div class="resume-title">Resuming</div>' +
    '<div class="resume-line">Your city, as you left it.</div><div class="resume-bar"><i></i></div></div>';
  document.body.appendChild(el);

  // No input reaches the game under it; the title, a modal above, keeps its own.
  const menuOpen = function () { return !!(window.GoodServiceMenu && window.GoodServiceMenu.open && window.GoodServiceMenu.open()); };
  const stopKey = function (e) { if (!menuOpen()) { e.stopImmediatePropagation(); e.preventDefault(); } };
  window.addEventListener("keydown", stopKey, true);
  window.addEventListener("keyup", stopKey, true);

  let done = false;
  function hide(why) {
    if (done) return;
    done = true;
    window.__resumeScreen = { shown: true, hidden: why, at: performance.now() };
    window.removeEventListener("keydown", stopKey, true);
    window.removeEventListener("keyup", stopKey, true);
    el.setAttribute("aria-busy", "false");
    el.classList.add("gone");
    el.style.pointerEvents = "none";
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
  }
  window.__resumeScreen = { shown: true, hidden: null };
  window.GoodServiceResumeScreen = { hide: hide };
  // The save's own ends (maps/sim-save.js calls hide); without the save's
  // script, at the page's load; a minute at most.
  window.addEventListener("load", function () { if (!window.GoodServiceSimSave) hide("no save script"); });
  setTimeout(function () { hide("timeout"); }, MAX_MS);
})();
