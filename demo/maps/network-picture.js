/* The network picture (owner, 2026-12-23; DECISIONS.md): the player's network
 * as a picture without the interface, to look at and to save.
 *
 * A rail button opens a full-window dialog. The picture is the schematic
 * view's own drawing (maps/schematic-mode.js: the route lines, arrows and
 * stops, with the place names) over the map's baked overview under the same
 * dark veil the zoom blend uses, and a caption: the game's name, the level
 * and the score. It is drawn on a canvas of its own, never from the screen,
 * so the panels, the camera and the window's size do not matter.
 *
 * The schematic drawing exists only while that view is shown, so the view is
 * switched to it behind the dialog for the moment the picture is taken, and
 * back. Display only: nothing here touches routes, scoring or the simulation.
 *
 * Opened from a file (file://), the browser lets a page show a canvas that
 * holds a picture read from disk, here the map's overview, but not turn it
 * into an image file. The canvas itself is then shown, and Save image stays
 * off with the reason beside it (owner, 2026-12-23: "It shows 'The picture
 * could not be drawn.'").
 */
(function() {
  "use strict";
  if (typeof document === "undefined") return;
  const BG = "#111310", VEIL = 0.72;        // the zoom blend's veil (BASE_VEIL_OPACITY)
  const LONG_SIDE = 1800;                   // the map's longer side in the picture, px
  const MAX_SCALE = 2;                      // px per map unit at most (a small map stays crisp, not huge)
  const SVG_NS = "http://www.w3.org/2000/svg";
  let dialog = null, blobUrl = null, blob = null, taking = false;
  // Each showing of the dialog has a number; closing it moves the number on,
  // so a picture still being drawn for a dialog since closed is thrown away
  // (review of #496: it filled the closed dialog and enabled Save).
  let showing = 0, again = false;

  function css() {
    if (document.getElementById("networkPictureCss")) return;
    const style = document.createElement("style");
    style.id = "networkPictureCss";
    style.textContent = [
      "#networkPicture{box-sizing:border-box;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;",
      "background:var(--bg,#111310);color:var(--text,#f2efe7);font-family:var(--sans)}",
      "#networkPicture[open]{display:flex;flex-direction:column}",
      "#networkPicture .np-head{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;flex:none}",
      "#networkPicture h2{font:620 18px var(--display,var(--sans));margin:0}",
      "#networkPicture .np-body{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;padding:0 18px}",
      "#networkPicture img,#networkPicture canvas{max-width:100%;max-height:100%;display:block;border:1px solid var(--border-soft,#2c312a)}",
      "#networkPicture .np-note{font:14px var(--sans);color:var(--muted,#a1a69c)}",
      "#networkPicture .np-foot{display:flex;gap:12px;justify-content:flex-end;align-items:center;padding:14px 18px;flex:none}",
      "#networkPicture .np-why{margin-right:auto}",
      "#networkPicture button{font:600 14px var(--sans);min-height:40px;padding:0 16px;color:var(--text,#f2efe7);background:var(--surface,#191c18);",
      "border:1px solid var(--border,#3a4037);border-radius:0;cursor:pointer;white-space:nowrap;flex:none}",
      "#networkPicture button.primary{background:var(--accent,#ddb44f);border-color:var(--accent,#ddb44f);color:#1a1a1a}",
      "#networkPicture button:disabled{opacity:.5;cursor:default}",
      "#networkPictureBtn svg{width:16px;height:16px;display:block;margin:auto}",
    ].join("");
    document.head.appendChild(style);
  }

  function ensure() {
    if (dialog) return dialog;
    css();
    dialog = document.createElement("dialog");
    dialog.id = "networkPicture";
    dialog.setAttribute("aria-label", "Network picture");
    dialog.innerHTML = '<div class="np-head"><h2>Network picture</h2><button type="button" id="networkPictureClose" aria-label="Close" title="Close">\u00d7</button></div>' +
      '<div class="np-body"><span class="np-note" role="status"></span></div>' +
      '<div class="np-foot"><span class="np-note np-why" role="status"></span><button type="button" class="primary" id="networkPictureSave" disabled>Save image</button></div>';
    dialog.querySelector("#networkPictureClose").onclick = close;
    dialog.querySelector("#networkPictureSave").onclick = save;
    dialog.addEventListener("close", release);
    document.body.appendChild(dialog);
    return dialog;
  }
  // A closed dialog holds no picture and offers none to save, whether it
  // was closed before the picture came or after. (The close event comes a
  // moment after the closing: the dialog may be open again by then.)
  function release() {
    showing++;
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
    blob = null;
    if (!dialog || dialog.open) return;
    dialog.querySelector(".np-body").innerHTML = "";
    dialog.querySelector(".np-why").textContent = "";
    dialog.querySelector("#networkPictureSave").disabled = true;
  }
  function close() {
    if (!dialog || !dialog.open) return;
    if (typeof dialog.close === "function") dialog.close(); else { dialog.removeAttribute("open"); release(); }
  }
  function note(text) {
    const body = dialog.querySelector(".np-body");
    body.innerHTML = '<span class="np-note" role="status"></span>';
    body.firstChild.textContent = text;
  }

  const frames = function(n) {
    return new Promise(function(done) {
      const step = function() { if (n-- <= 0) done(); else requestAnimationFrame(step); };
      step();
    });
  };
  const shown = function() { return typeof window.schematicViewShown === "function" && window.schematicViewShown(); };
  async function until(test, ms) {
    const end = performance.now() + ms;
    while (!test()) { if (performance.now() > end) return false; await frames(1); }
    return true;
  }

  // The map's extent in map units: the bake's tiles, or else what the map draws.
  function mapBox() {
    const under = document.getElementById("mapUnderlay");
    if (under && under.isConnected && under.__tiles && typeof TILE === "number")
      return { x: 0, y: 0, w: under.__tiles[0] * TILE, h: under.__tiles[1] * TILE, under: under };
    const b = document.getElementById("map").getBBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height, under: null };
  }

  // The schematic drawing as a picture of its own: a copy whose every shape
  // carries its computed paint, with the widths the screen gives in pixels
  // (non-scaling strokes) turned into map units.
  const PAINT = ["fill", "stroke", "opacity", "fill-opacity", "stroke-opacity", "stroke-linejoin", "stroke-linecap", "stroke-miterlimit"];
  function overlayPicture(box, k) {
    const overlay = document.getElementById("mapSchematicTransit");
    if (!overlay) return Promise.resolve(null);
    const ctm = overlay.getScreenCTM(), s = ctm ? ctm.a : 1;
    const copy = document.createElementNS(SVG_NS, "svg");
    copy.setAttribute("xmlns", SVG_NS);
    copy.setAttribute("viewBox", [box.x, box.y, box.w, box.h].join(" "));
    copy.setAttribute("width", Math.round(box.w * k)); copy.setAttribute("height", Math.round(box.h * k));
    const walk = function(from, to) {
      Array.from(from.children).forEach(function(el) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") return;
        const c = document.createElementNS(SVG_NS, el.tagName);
        Array.from(el.attributes).forEach(function(a) { if (a.name !== "class" && a.name !== "style" && a.name !== "id") c.setAttribute(a.name, a.value); });
        if (el.tagName !== "g") {
          PAINT.forEach(function(p) { c.setAttribute(p, cs.getPropertyValue(p)); });
          const fixed = cs.getPropertyValue("vector-effect") === "non-scaling-stroke", unit = fixed ? 1 / s : 1;
          c.setAttribute("stroke-width", (parseFloat(cs.strokeWidth) || 0) * unit);
          const dash = cs.strokeDasharray;
          if (dash && dash !== "none") c.setAttribute("stroke-dasharray", dash.split(/[\s,]+/).map(function(v) { return parseFloat(v) * unit; }).join(" "));
          c.removeAttribute("vector-effect");
        } else if (cs.opacity !== "1") c.setAttribute("opacity", cs.opacity);
        to.appendChild(c);
        walk(el, c);
      });
    };
    walk(overlay, copy);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
    return new Promise(function(done) {
      const img = new Image();
      img.onload = function() { URL.revokeObjectURL(url); done(img); };
      img.onerror = function() { URL.revokeObjectURL(url); done(null); };
      img.src = url;
    });
  }

  // The place names and stop codes, where the schematic view has laid them
  // out and at the size it shows them, as the lines are: the picture is the
  // player's own schematic view, heavier on a phone than on a desk (sizing a
  // phone's for a desk left its names far from their stops and its arrows huge).
  function labels(box, k) {
    const map = document.getElementById("map"), m = map.getScreenCTM(), out = [];
    const wrap = document.getElementById("mapWrap");
    if (!m || (wrap && wrap.classList.contains("map-labels-off"))) return out;
    document.querySelectorAll("#mapLabels text").forEach(function(t) {
      const cs = getComputedStyle(t), text = t.textContent;
      if (!text || cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return;
      const r = t.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const own = t.getScreenCTM(), px = (own ? own.a : m.a) / m.a * k, sw = parseFloat(cs.strokeWidth);
      out.push({
        text: text,
        // The rectangle on screen, back to map units, into the picture.
        x: ((r.left + r.width / 2 - m.e) / m.a - box.x) * k, y: ((r.top + r.height / 2 - m.f) / m.d - box.y) * k,
        w: r.width / m.a * k, h: r.height / m.d * k,
        font: cs.fontWeight + " " + (parseFloat(cs.fontSize) * px).toFixed(2) + "px " + cs.fontFamily,
        fill: cs.fill, stroke: cs.stroke && cs.stroke !== "none" && sw > 0 ? cs.stroke : null, line: sw * px,
      });
    });
    return out;
  }
  function drawLabels(ctx, list) {
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "miter";
    list.forEach(function(l) {
      ctx.font = l.font;
      if (l.stroke) { ctx.lineWidth = l.line; ctx.strokeStyle = l.stroke; ctx.strokeText(l.text, l.x, l.y); }
      ctx.fillStyle = l.fill; ctx.fillText(l.text, l.x, l.y);
    });
  }

  function captionParts() {
    let level = "", score = "";
    try { level = levelLabelText(); } catch (_) {}
    const el = document.getElementById("scorePercent");
    if (el && el.style.display !== "none") score = ((el.innerText || "").replace(/\s+/g, "").match(/^\d+(\.\d)?%/) || [""])[0];
    return { level: level, score: score };
  }
  function fileName() {
    const level = captionParts().level.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return "good-service" + (level ? "-" + level : "") + ".png";
  }

  async function compose() {
    const box = mapBox();
    if (!(box.w > 0 && box.h > 0)) return null;
    const k = Math.min(MAX_SCALE, LONG_SIDE / Math.max(box.w, box.h));
    const mw = Math.round(box.w * k), mh = Math.round(box.h * k);
    // The margin holds a name that runs past the map's edge (one beside an outer stop), up to a limit.
    const names = labels(box, k);
    const over = names.reduce(function(o, l) { return Math.max(o, l.w / 2 - l.x, l.x + l.w / 2 - mw, l.h / 2 - l.y, l.y + l.h / 2 - mh); }, 0);
    const pad = Math.round(Math.min(mw * 0.12, Math.max(mw * 0.035, over + mw * 0.01))), foot = Math.round(Math.max(44, mw * 0.05));
    const canvas = document.createElement("canvas");
    canvas.width = mw + 2 * pad; canvas.height = mh + pad + foot;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = BG; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save(); ctx.translate(pad, pad);
    ctx.beginPath(); ctx.rect(0, 0, mw, mh); ctx.clip();
    if (box.under && box.under.complete && box.under.naturalWidth) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(box.under, 0, 0, mw, mh);
      ctx.globalAlpha = VEIL; ctx.fillStyle = BG; ctx.fillRect(0, 0, mw, mh); ctx.globalAlpha = 1;
    }
    const lines = await overlayPicture(box, k);
    if (lines) ctx.drawImage(lines, 0, 0, mw, mh);
    ctx.restore();
    ctx.save(); ctx.translate(pad, pad); drawLabels(ctx, names); ctx.restore();
    // The caption: the name left, the level and score right.
    const parts = captionParts(), size = Math.round(foot * 0.34), y = pad + mh + foot / 2;
    const family = getComputedStyle(document.body).getPropertyValue("--display") || "sans-serif";
    ctx.textBaseline = "middle";
    ctx.font = "620 " + size + "px " + family; ctx.fillStyle = "#f2efe7"; ctx.textAlign = "left";
    ctx.fillText("Good Service", pad, y);
    ctx.font = "500 " + size + "px " + family; ctx.fillStyle = "#a1a69c"; ctx.textAlign = "right";
    ctx.fillText([parts.level, parts.score].filter(Boolean).join("  \u00b7  "), pad + mw, y);
    return canvas;
  }

  async function open() {
    const d = ensure();
    release();
    d.querySelector("#networkPictureSave").disabled = true;
    d.querySelector(".np-why").textContent = "";
    note("Drawing the picture\u2026");
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
    // Opened again while the last picture's view is still being put back:
    // the dialog shows at once and the picture is drawn when that is done.
    if (taking) { again = true; return; }
    again = false;
    taking = true;
    const mine = showing, live = function() { return mine === showing; };
    const button = document.getElementById("schematicModeBtn");
    const switched = !shown() && !!button;
    const centre = switched && typeof window.mapViewCentre === "function" ? window.mapViewCentre() : null;
    try {
      await frames(1);                       // the dialog is on screen before the view changes behind it
      if (switched) button.click();
      const ok = await until(function() { return shown() || !live(); }, 3000);
      if (!live()) return;
      await frames(2);
      const canvas = ok && live() ? await compose() : null;
      if (!live()) return;
      // A canvas that holds a picture read from disk may be shown, not exported.
      let made = null, shownOnly = false;
      if (canvas) try { made = await new Promise(function(done) { canvas.toBlob(done, "image/png"); }); }
      catch (err) { if (err && err.name === "SecurityError") shownOnly = true; else throw err; }
      if (!live()) return;                   // closed meanwhile: nothing is kept, nothing shown
      if (shownOnly) {
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Your network: " + [captionParts().level, captionParts().score].filter(Boolean).join(", "));
        const body = d.querySelector(".np-body");
        body.innerHTML = ""; body.appendChild(canvas);
        d.querySelector(".np-why").textContent = "The game is open from a file, so the picture cannot be saved here.";
        return;
      }
      if (!made) { note("The picture could not be drawn."); return; }
      blob = made;
      blobUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.alt = "Your network: " + [captionParts().level, captionParts().score].filter(Boolean).join(", ");
      img.src = blobUrl;
      const body = d.querySelector(".np-body");
      body.innerHTML = ""; body.appendChild(img);
      d.querySelector("#networkPictureSave").disabled = false;
    } catch (err) {
      console.error("network picture", err);
      if (live()) note("The picture could not be drawn.");
    } finally {
      // Back to the view the player was in.
      if (switched && shown()) {
        button.click();
        // Zooming back in is about the window's middle: on a phone that is
        // not where the player had panned to.
        if (centre) { await frames(2); if (!shown()) window.mapViewCentre(centre); }
      }
      taking = false;
      if (again) { again = false; if (d.open) open(); }
    }
  }

  function save() {
    if (!blobUrl) return;
    const a = document.createElement("a");
    a.href = blobUrl; a.download = fileName();
    document.body.appendChild(a); a.click(); a.remove();
  }

  // At once, not on load: maps/layout-shell.js mounts the tool buttons then.
  (function() {
    const after = document.getElementById("timetableBtn") || document.getElementById("odBtn");
    if (!after || document.getElementById("networkPictureBtn")) return;
    css();
    const b = document.createElement("button");
    b.type = "button"; b.className = "icon-btn"; b.id = "networkPictureBtn";
    b.setAttribute("aria-label", "Network picture"); b.title = "Network picture";
    // A frame with a line across it.
    b.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11"/><path d="M4 10.5h3.5v-5h4.5"/></svg>';
    b.onclick = open;
    after.insertAdjacentElement("afterend", b);
  })();

  window.GoodServiceNetworkPicture = { open: open, close: close, taking: function() { return taking; }, blob: function() { return blob; } };
})();
