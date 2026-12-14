/* Responsive map-first shell: reuses game controls, no simulation state. */
(function () {
  "use strict";
  window.addEventListener("load", function () { setTimeout(init, 0); });

  // The GUI panels grow with the window like a game's UI: 100% up to 900 px
  // of height, 120% at 1080, 133% at 1440, at most 140%. Height counts up to
  // 9/16 of the width, so a narrow window does not grow it. Applied as CSS
  // zoom only with a mouse (maps/layout-shell.css); DECISIONS.md 2026-11-29.
  function guiScale() {
    const e = Math.min(window.innerHeight, window.innerWidth * 9 / 16);
    if (!(e > 900)) return 1;
    if (e <= 1080) return 1 + 0.2 * (e - 900) / 180;
    return Math.min(1.4, 1.2 + (0.4 / 3) * (e - 1080) / 360);
  }
  function applyGuiScale() {
    const value = guiScale().toFixed(3);
    const root = document.documentElement;
    if (root.style.getPropertyValue("--gui-scale") !== value) root.style.setProperty("--gui-scale", value);
  }
  applyGuiScale();
  window.addEventListener("resize", applyGuiScale);

  function init() {
    const mapWrap = document.getElementById("mapWrap");
    const topBar = document.getElementById("topBar");
    const status = document.getElementById("statusLine");
    const score = document.getElementById("scoreChip");
    const bottomBar = document.getElementById("bottomBar");
    const routeRows = document.getElementById("routesRow");
    const clock = document.getElementById("clockBadge");
    const nextBtn = document.getElementById("nextLevelBtn");
    if (!mapWrap || !topBar || !status || !score || !bottomBar ||
        !routeRows || !clock || !nextBtn ||
        document.getElementById("layoutTopHud")) return;

    const make = function (tag, id, label) {
      const el = document.createElement(tag);
      el.id = id;
      if (label) el.setAttribute("aria-label", label);
      return el;
    };
    const topHud = make("div", "layoutTopHud", "Network score and status");
    const leftToggle = make("button", "layoutLeftToggle", "Expand solution space");
    leftToggle.type = "button";
    leftToggle.className = "icon-btn";
    leftToggle.textContent = "Solution space";
    leftToggle.setAttribute("aria-controls", "layoutLeftPanel");
    const scoreStatus = make("div", "layoutScoreStatus", "Score and status");
    // The score/status and completion action always remain visible.
    // Only the detail section underneath its own heading is collapsible.
    topHud.appendChild(scoreStatus);
    topHud.appendChild(leftToggle);

    const leftPanel = make("section", "layoutLeftPanel", "Network information and tried networks");
    topHud.appendChild(leftPanel);
    const rail = make("nav", "layoutRightRail", "Map and route controls");
    const railActions = make("div", "layoutRailActions", "Map tools");
    const railRoutes = make("section", "layoutRailRoutes", "Routes and bus allocations");
    rail.appendChild(railActions);
    rail.appendChild(railRoutes);

    const quick = make("div", "layoutBottomFloat", "Clock and level controls");
    const dock = make("div", "layoutBottomDock");
    dock.appendChild(quick);
    dock.appendChild(rail);
    const quickActions = bottomBar.querySelector(".row.between");
    if (quickActions) quickActions.id = "layoutQuickActions";
    // Developer controls belong with the other tool icons, not behind the
    // expandable left information box. Keep the same DOM nodes and handlers.
    // The Levels button (maps/menu.js) comes first: the way out of a map.
    const toolbarIds = ["menuBtn", "undoBtn", "schematicModeBtn", "realisticZoomBtn", "realisticZoomOutBtn", "odBtn", "timetableBtn", "networkSearchBtn", "infoBtn", "settingsBtn",
                        "debugToggleBtn"];
    const toolbarButtons = toolbarIds.map(function (id) {
      return document.getElementById(id);
    }).filter(Boolean);
    const history = document.getElementById("solutionHistoryWrap");
    const axis = document.getElementById("solutionAxis");
    const chart = document.getElementById("scoreDistChart");

    [topHud, dock].forEach(function (el) { mapWrap.appendChild(el); });
    // Phone layout: the developer panel stops above the bottom dock so the
    // tool row (developer toggles included) stays usable while it is open.
    // The dock's height varies with the route list, so publish it live.
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(function () {
        mapWrap.style.setProperty("--shell-dock-height", dock.offsetHeight + "px");
      }).observe(dock);
    }
    let leftOpen = false;
    function setLeft(open) {
      leftOpen = !!open;
      leftPanel.classList.toggle("is-open", leftOpen);
      topHud.classList.toggle("is-open", leftOpen);
      leftToggle.setAttribute("aria-expanded", String(leftOpen));
      leftToggle.textContent = "Solution space";
      leftToggle.title = leftOpen ? "Collapse solution space" : "Expand solution space";
      leftToggle.setAttribute("aria-label", leftToggle.title);
    }
    leftToggle.addEventListener("click", function () { setLeft(!leftOpen); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") setLeft(false);
    });

    // Mount once: browser zoom and orientation never restore the old GUI.
    leftPanel.appendChild(topBar);
    scoreStatus.appendChild(score);
    scoreStatus.appendChild(status);
    // On narrow screens the status is cut to two lines, which can hide the
    // fix at the end of a long message (review of #333). A tap shows it whole;
    // a different message is compact again. Hover shows it on desktop.
    // While the text is cut off, the status is a disclosure the keyboard can
    // reach as well (Tab, then Enter or Space); otherwise a plain paragraph,
    // with no extra Tab stop (second review of #333).
    let shownStatus = status.textContent;
    // The line is cut to two lines only up to 1040 px wide (layout-shell.css,
    // @media (max-width:1040px)); wider, or empty (display:none), it cannot
    // be clipped, and reading scrollHeight there only forced a layout of the
    // whole page after every edit and score update (edit-cost study,
    // 2026-12-14). innerWidth is rounded, hence the extra pixel.
    const syncStatusDisclosure = function () {
      const expanded = status.classList.contains("status-expanded");
      const clipped = expanded || (window.innerWidth <= 1041 && status.textContent !== "" &&
        status.scrollHeight > status.clientHeight + 1);
      if (clipped) {
        status.tabIndex = 0;
        status.setAttribute("role", "button");
        status.setAttribute("aria-expanded", expanded ? "true" : "false");
      } else {
        status.removeAttribute("tabindex");
        status.removeAttribute("role");
        status.removeAttribute("aria-expanded");
      }
    };
    const toggleStatus = function () {
      if (!status.hasAttribute("role")) return;
      status.classList.toggle("status-expanded");
      syncStatusDisclosure();
    };
    status.addEventListener("click", toggleStatus);
    status.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggleStatus();
    });
    new MutationObserver(function () {
      if (status.textContent === shownStatus) return;
      shownStatus = status.textContent;
      status.classList.remove("status-expanded");
      status.title = shownStatus;
      syncStatusDisclosure();
    }).observe(status, { childList: true, characterData: true, subtree: true });
    window.addEventListener("resize", syncStatusDisclosure);
    const transitionStatus=document.getElementById("transitionStatus");
    if(transitionStatus)scoreStatus.appendChild(transitionStatus);
    topHud.insertBefore(nextBtn, leftToggle);
    if (chart) leftPanel.appendChild(chart);
    if (axis) leftPanel.appendChild(axis);
    if (history) leftPanel.appendChild(history);
    toolbarButtons.forEach(function (button) { railActions.appendChild(button); });
    quick.appendChild(clock);
    if (quickActions) quick.appendChild(quickActions);
    railRoutes.appendChild(bottomBar);
    mapWrap.classList.add("layout-shell-active");
    setLeft(false);
    // Camera and map label observers already watch #mapWrap.
  }
})();

