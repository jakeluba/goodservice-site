/* The phone's screen stays on while a map is being played, and sleeps as
   usual after five minutes with no touch, on the title, or with the game in
   the background (owner, 2026-12-29; DECISIONS.md "The screen stays on while
   playing"). The city is saved, so a phone that sleeps loses nothing; the
   rule only spares the player a dark screen while watching the buses.
   The Android app sets or clears its screen-on flag when asked
   (MainActivity.kt, window.GoodServiceAndroid.keepAwake); elsewhere this does
   nothing. View only: nothing here reaches the game's state. */
(function () {
  "use strict";
  const IDLE_MS = 5 * 60 * 1000;
  let lastInput = Date.now(), on = null;

  function wanted() {
    if (document.visibilityState !== "visible") return false;
    if (window.GoodServiceMenu && window.GoodServiceMenu.open()) return false;
    const idle = window.__keepAwakeIdleMs > 0 ? window.__keepAwakeIdleMs : IDLE_MS;   // shorter for the check
    return Date.now() - lastInput < idle;
  }
  function apply() {
    const bridge = window.GoodServiceAndroid;
    const next = wanted();
    if (next === on) return;
    on = next;
    window.__keepAwake = on;
    if (bridge && typeof bridge.keepAwake === "function") { try { bridge.keepAwake(on); } catch (err) {} }
  }
  function input() { lastInput = Date.now(); if (!on) apply(); }
  ["pointerdown", "keydown", "wheel"].forEach(function (t) { window.addEventListener(t, input, { capture: true, passive: true }); });
  document.addEventListener("visibilitychange", apply);
  setInterval(apply, 5000);
  apply();
  window.GoodServiceKeepAwake = { check: apply };
})();
