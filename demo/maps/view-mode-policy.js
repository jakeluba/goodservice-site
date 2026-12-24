/* The map is always on the detail camera: zooming out reaches the schematic
   view (maps/map-view-controls.js), so the whole-map fit camera has no
   control of its own. */
(function() {
  "use strict";

  window.addEventListener("load", function() {
    // Wait for the camera controls created by other load handlers.
    setTimeout(function() { setTimeout(initViewModePolicy, 0); }, 0);
  });

  function initViewModePolicy() {
    const zoomBtn = document.getElementById("mapViewBtn");
    const roofBtn = document.getElementById("perf-openBusRoof");
    const zoomStepsBtn = document.getElementById("realisticZoomBtn");
    if (!zoomBtn || !roofBtn || !zoomStepsBtn) return;

    zoomBtn.style.display = "none";
    zoomBtn.setAttribute("aria-hidden", "true");
    zoomBtn.tabIndex = -1;
    zoomStepsBtn.hidden = false;

    // A level load or a reset puts the camera back to the fit.
    function syncCamera() {
      if (zoomBtn.getAttribute("aria-pressed") !== "true") zoomBtn.click();
    }
    new MutationObserver(syncCamera).observe(zoomBtn, {attributes:true,attributeFilter:["aria-pressed"]});
    syncCamera();

    window.__viewModePolicy = {
      sync: syncCamera,
      preferredBusMode: function() { return roofBtn.getAttribute("aria-pressed")==="true" ? "cutaway" : "roof"; }
    };
  }
})();
