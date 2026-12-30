/* What the phone's Back button (or back swipe) does, and Escape on a PC.
   The Android app asks GoodServiceBack() on every Back (MainActivity.kt); it
   closes the one thing on top and returns true, or returns false when there
   is nothing left to go back to, and the app then goes to the background with
   the network as it is. It presses the game's own Close, Back and Cancel, so
   each does exactly what it does for a tap. See DECISIONS.md (2026-12-26,
   "Android: the Back button").
   Escape does the same, but on the title, where a PC has nothing to go back
   to, it is Continue: from the map it opens the title and closes it again
   (DECISIONS.md 2026-12-29, "Escape is Back on a PC"). */
(function () {
  "use strict";

  const PANELS = [["yourNetworksPanel", "closeYourNetworksBtn"], ["timetablePanel", "closeTimetableBtn"],
    ["odPanel", "closeOdBtn"], ["infoPanel", "closeInfoBtn"], ["settingsPanel", "closeSettingsBtn"]];

  function byId(id) { return document.getElementById(id); }
  function isOpen(id) { const d = byId(id); return !!d && !!d.open; }

  window.GoodServiceBack = function () {
    // Dialogs, the topmost first: a picture or a lesson card opens over the
    // game or over the title.
    if (isOpen("networkPicture")) { window.GoodServiceNetworkPicture.close(); return true; }
    if (isOpen("lessonCard")) { window.GoodServiceLesson.close(); return true; }
    const menu = window.GoodServiceMenu;
    const view = menu ? menu.view() : null;
    if (view === "title") return false;
    if (view) {
      const back = byId("menuBackBtn");
      if (back) back.click(); else menu.close();
      return true;
    }

    for (const pair of PANELS) {
      const panel = byId(pair[0]);
      if (panel && !panel.classList.contains("hidden")) { byId(pair[1]).click(); return true; }
    }
    if (typeof drawing !== "undefined" && drawing) { byId("cancelBtn").click(); return true; }
    const follow = window.GoodServiceBusFollow;
    if (follow && follow.followed()) { follow.stop(); return true; }

    // Nothing open over the map: the title, and from there out of the game.
    if (!menu) return false;
    menu.showTitle();
    return true;
  };

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    // The browser's own Escape would close the dialog this press just opened,
    // and a held key the ones after it.
    event.preventDefault();
    if (event.repeat) return;
    // Not under a route line in the hand: the mouse button is still down.
    const edit = byId("mapRouteEdit");
    if (edit && edit.classList.contains("route-edit-dragging")) return;
    if (!window.GoodServiceBack() && window.GoodServiceMenu) window.GoodServiceMenu.close();
  });
})();
