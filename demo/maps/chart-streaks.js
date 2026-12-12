/* Uncertain solution-space dots drawn as streaks (owner idea, 2026-12-12;
   DECISIONS.md "Uncertain chart dots as streaks").

   A tiered chart scores a network more than exactWithin above PAR with the
   stage-1 search alone. Stage 1 is one of the route orders search G runs, so
   the exact score is never worse: such a dot can only belong further left.
   Instead of a sharp dot it is drawn as a streak that ends at its plotted
   score and fades leftwards, shaped by the error measured on that map
   (maps/chart-dot-error.js, diagnostics/chart_stage1_error.py): a head for
   the share of networks whose stage-1 score was already exact, a tail for the
   rest. No network of the pool scores below PAR, so a streak stops there.

   Brightness: the streak gives off as much light as the dot it replaces,
   counted in linear light, not in sRGB alpha (owner, 2026-12-12: "match the
   old brightness"). Spreading equal sRGB alpha thinly reads darker, because
   sRGB blending is not linear in light. */
(function(root) {
  "use strict";

  const EXACT = 1e-9;

  function srgbToLinear(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linearToSrgb(v) {
    v = Math.max(0, Math.min(1, v));
    return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  }
  function luminance(rgb) {
    return 0.2126 * srgbToLinear(rgb[0]) + 0.7152 * srgbToLinear(rgb[1]) + 0.0722 * srgbToLinear(rgb[2]);
  }
  // Light (linear luminance above the background) of one pixel of fg at
  // alpha a over bg, blended in sRGB as the browser does.
  function pixelLight(fg, bg, a) {
    const mix = fg.map(function(c, i) { return bg[i] + a * (c - bg[i]); });
    return luminance(mix) - luminance(bg);
  }
  // The alpha whose pixel gives off `light`: pixelLight rises with alpha, so
  // invert it through a table (built once per colour pair) and interpolate.
  const tables = {};
  function alphaForLight(fg, bg, light) {
    if (light <= 0) return 0;
    const key = fg.join(",") + "/" + bg.join(",");
    let t = tables[key];
    if (!t) {
      t = [];
      for (let i = 0; i <= 1024; i++) t.push(pixelLight(fg, bg, i / 1024));
      tables[key] = t;
    }
    if (light >= t[1024]) return 1;
    let lo = 0, hi = 1024;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] < light) lo = mid; else hi = mid; }
    return (lo + (light - t[lo]) / (t[hi] - t[lo])) / 1024;
  }

  // The measured error of a map's stage-1 dots: {n, exact, offsets} where
  // offsets are ln(stage1 / exact) of the networks that were not already
  // exact. Maps without a measurement use every measured map pooled.
  function errorFor(data, mapKey, scoringVersion) {
    if (!data || data.scoringVersion !== scoringVersion || !data.maps) return null;
    const own = data.maps[mapKey];
    if (own && own.n > 0) return own;
    let n = 0, exact = 0, offsets = [];
    Object.keys(data.maps).forEach(function(key) {
      const m = data.maps[key];
      n += m.n; exact += m.exact; offsets = offsets.concat(m.offsets);
    });
    return n > 0 ? { n: n, exact: exact, offsets: offsets } : null;
  }

  // One streak: the head dot's alpha and the tail's alpha per pixel column
  // leftwards from the plotted point (column 0 = the point).
  //   err        errorFor(...)
  //   pxPerLog   pixels per unit of ln(travel time) on the axis
  //   maxPx      columns available before PAR (the streak stops there)
  //   dotPx      the dot's diameter; dotAlpha its opacity
  //   fg, bg     the dot and background colours, [r, g, b]
  let memo = null;
  function profile(err, pxPerLog, maxPx, dotPx, dotAlpha, fg, bg) {
    if (!err || !(pxPerLog > 0) || !(dotPx > 0)) return null;
    // The unclipped column weights depend only on the error and the scale.
    if (!memo || memo.err !== err || memo.pxPerLog !== pxPerLog) {
      const sigma = Math.max(2, 0.02 * pxPerLog), weights = [];
      err.offsets.forEach(function(offset) {
        const at = offset * pxPerLog;
        for (let k = Math.max(0, Math.floor(at - 3 * sigma)); k <= Math.ceil(at + 3 * sigma); k++)
          weights[k] = (weights[k] || 0) + Math.exp(-0.5 * Math.pow((k - at) / sigma, 2));
      });
      for (let k = 0; k < weights.length; k++) weights[k] = weights[k] || 0;
      memo = { err: err, pxPerLog: pxPerLog, weights: weights, byLimit: {} };
    }
    const weights = memo.weights;
    // Column k covers [k, k+1) px from the point, so only columns that end by
    // maxPx fit before PAR (review of #420). A dot under a pixel from PAR
    // keeps all its light in the head.
    const limit = Math.min(weights.length - 1, Math.floor(maxPx) - 1);
    const key = [limit, dotPx, dotAlpha, fg.join(","), bg.join(",")].join("|");
    if (memo.byLimit[key]) return memo.byLimit[key];
    const pExact = err.exact / err.n;
    const dotLight = pixelLight(fg, bg, dotAlpha);
    const light = Math.PI * dotPx * dotPx / 4 * dotLight;
    let total = 0;
    for (let k = 0; k <= limit; k++) total += weights[k];
    const tail = [];
    if (total > 0) {
      // Light beyond PAR is impossible, so the rest of the tail carries it.
      const tailLight = light * (1 - pExact);
      for (let k = 0; k <= limit; k++) tail.push(alphaForLight(fg, bg, tailLight * weights[k] / total / dotPx));
      while (tail.length && tail[tail.length - 1] < 0.002) tail.pop();
    }
    const result = { headAlpha: tail.length ? alphaForLight(fg, bg, dotLight * pExact) : dotAlpha, tail: tail };
    memo.byLimit[key] = result;
    return result;
  }

  // A CSS gradient for the tail, drawn right to left from the point; one stop
  // per `step` columns keeps the string short.
  function gradient(tail, fg, step) {
    step = step || 2;
    const stops = [];
    for (let k = 0; k < tail.length; k += step)
      stops.push("rgba(" + fg.join(",") + "," + tail[k].toFixed(3) + ") " + k + "px");
    stops.push("rgba(" + fg.join(",") + ",0) " + tail.length + "px");
    return "linear-gradient(to left," + stops.join(",") + ")";
  }

  function parseColour(text, fallback) {
    const s = String(text || "").trim();
    let m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) return [0, 2, 4].map(function(i) { return parseInt(m[1].slice(i, i + 2), 16); });
    m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(s);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    return fallback;
  }

  root.ChartStreaks = { EXACT: EXACT, errorFor: errorFor, profile: profile, gradient: gradient,
                        pixelLight: pixelLight, alphaForLight: alphaForLight, parseColour: parseColour };
})(typeof window !== "undefined" ? window : this);
