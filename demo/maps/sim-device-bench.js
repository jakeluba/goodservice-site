/* A device's speed for the simulation, in milliseconds of a small fixed
   piece of work like the step's own (objects, property reads, square roots,
   short arrays): the fastest of four runs after three to warm up, so
   compiling or a pause does not count. A run is a few milliseconds long, as
   a browser rounds its clock to about 0.1 ms (runs of 0.34 ms read in steps
   of a third of themselves). On the machine that measured the free maps a run
   takes about 2.8 ms and all of them about 37 ms; a slow phone about ten
   times that, once at load. maps/sim-worker-page.js multiplies a free map's cost
   (maps/free-sim-cost.js, in these units) by it to predict the page's step
   with a full fleet; tools/sim-cost.cjs measures both on one machine. */
(function (root) {
  "use strict";
  function once() {
    const now = root.performance && root.performance.now ? function () { return root.performance.now(); } : Date.now;
    const t0 = now(), pts = [];
    for (let i = 0; i < 1500; i++) pts.push({ x: i % 37, y: i % 53, v: (i % 11) * 0.01, near: [] });
    let acc = 0;
    for (let r = 0; r < 96; r++) {
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i * 7 + r * 13) % pts.length];
        const d = Math.sqrt((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y));
        if (d < 8) { p.near.push(q); if (p.near.length > 4) p.near.shift(); }
        acc += d > 10 ? d * p.v : d + p.near.length;
        p.v = (p.v + acc * 1e-9) % 1;
      }
    }
    root.__simBenchSink = acc;
    return now() - t0;
  }
  root.simDeviceBench = function () {
    let best = Infinity;
    for (let k = 0; k < 3; k++) once();   // compiled and warm first
    for (let k = 0; k < 4; k++) best = Math.min(best, once());
    return best;
  };
})(typeof window !== "undefined" ? window : globalThis);
