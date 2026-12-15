/* Budget devices: <= 4 GB reported memory, or <= 4 cores when memory is not
   reported. They simulate and draw at a fixed 20 Hz step (FIXED_STEP_MS).
   (Until 2026-12-11 they also got the lite car sheets; now every device
   gets the full ones.)

   There used to be a "Lite graphics" switch here (a flat map without
   textures or trees). The baked map scenery made it unnecessary and it was
   removed (DECISIONS.md, 2026-11-30); its stored choice is cleared. */
(function() {
  "use strict";
  try { localStorage.removeItem("lineDispatchGraphics"); } catch (err) {}
  const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
  window.lineDispatchGraphics = { budgetDevice: mem ? mem <= 4 : !!cores && cores <= 4 };
})();
