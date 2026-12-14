/* Realistic mode uses the detail camera; schematic mode uses fit.
   The native Citaro roof option is only shown in realistic mode. */
(function() {
  "use strict";

  window.addEventListener("load", function() {
    // Wait for the schematic and camera controls created by other load handlers.
    setTimeout(function() { setTimeout(initViewModePolicy, 0); }, 0);
  });

  function initViewModePolicy() {
    const wrap = document.getElementById("mapWrap");
    const schematicBtn = document.getElementById("schematicModeBtn");
    const zoomBtn = document.getElementById("mapViewBtn");
    const roofBtn = document.getElementById("perf-openBusRoof");
    const zoomStepsBtn = document.getElementById("realisticZoomBtn");
    if (!wrap || !schematicBtn || !zoomBtn || !roofBtn || !zoomStepsBtn) return;

    const roofRow = roofBtn.parentElement;
    const roofHint = roofRow && roofRow.previousElementSibling &&
      roofRow.previousElementSibling.classList.contains("hint")
      ? roofRow.previousElementSibling : null;
    let syncing = false;

    // Detail/Fit camera is part of Realistic/Schematic, not a second player choice.
    zoomBtn.style.display = "none";
    zoomBtn.setAttribute("aria-hidden", "true");
    zoomBtn.tabIndex = -1;

    function schematic() { return wrap.classList.contains("schematic-mode"); }

    function syncCamera() {
      // The zoom-blend prototype (?zoomblend=1) reaches schematic by zooming
      // out in the detail camera, and zooms back in from there.
      const wantedDetail = !schematic() || !!window.mapZoomBlend;
      if ((zoomBtn.getAttribute("aria-pressed") === "true") !== wantedDetail) zoomBtn.click();
    }

    function syncAll() {
      if (syncing) return;
      syncing = true;
      try {
        syncCamera();
        const showRoof = !schematic();
        zoomStepsBtn.hidden = false;
        // The camera owns zoom bounds and disables both controls in fit mode.
        if (roofRow) roofRow.style.display = showRoof ? "" : "none";
        if (roofHint) roofHint.style.display = showRoof ? "" : "none";
        schematicBtn.setAttribute("aria-label", schematic() ? "Use realistic map view" : "Use schematic map view");
        schematicBtn.title = schematic() ? "Realistic view" : "Schematic view";
      } finally { syncing = false; }
    }

    // Existing view controllers own their respective settings; keep only
    // these two view-dependent presentation rules in sync.
    new MutationObserver(syncAll).observe(wrap, {attributes:true,attributeFilter:["class"]});
    new MutationObserver(function() {
      if (!syncing) syncCamera();
    }).observe(zoomBtn, {attributes:true,attributeFilter:["aria-pressed"]});
    syncAll();

    window.__viewModePolicy = {
      sync: syncAll,
      preferredBusMode: function() { return roofBtn.getAttribute("aria-pressed")==="true" ? "cutaway" : "roof"; }
    };
  }
})();
