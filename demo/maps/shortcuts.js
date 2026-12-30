/* Single-key shortcuts for a PC (owner, 2026-12-29; DECISIONS.md, "Four keys
   for a PC"): T, W and N press the buttons of the timetables, Who travels
   where and Your networks, F1 the one of How to play, so a second press closes
   the panel; M turns the sound off and back on. Escape is in maps/back-button.js, Ctrl+Z in
   maps/route-undo.js, + and - in maps/map-view-controls.js. All are listed
   in How to play, for a mouse only. */
(function () {
  "use strict";

  const BUTTONS = { t: "timetableBtn", w: "odBtn", n: "yourNetworksBtn", f1: "infoBtn" };

  function say(text) { if (window.GoodServiceUndo) window.GoodServiceUndo.notice(text); }

  document.addEventListener("keydown", function (event) {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const t = event.target;
    if (t && (t.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t.tagName) || (t.tagName === "INPUT" && t.type !== "range"))) return;
    if (document.querySelector("dialog[open]")) return;
    // The letter typed; on a keyboard without Latin letters, the key's place
    // (not punctuation: a French keyboard has its comma on KeyM).
    let key = String(event.key).toLowerCase();
    if (key !== "f1" && !/^[a-z]$/.test(key)) key = /^(?!\p{Script=Latin})\p{L}$/u.test(key) && /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : "";
    if (key === "m" && window.GoodServiceAudio) {
      event.preventDefault();
      say(window.GoodServiceAudio.toggleSound() ? "Sound on" : "Sound off. M turns it back on.");
      return;
    }
    const button = Object.prototype.hasOwnProperty.call(BUTTONS, key) && document.getElementById(BUTTONS[key]);
    if (!button) return;
    event.preventDefault();
    // Only Your networks is ever disabled: nothing scored yet.
    if (button.disabled) say("No network has been scored on this map yet."); else button.click();
  });
})();
