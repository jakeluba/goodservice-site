/* Where a callout card goes beside the thing it points at (DECISIONS.md,
   "A tip sits beside its marker", 2026-11-23). Shared by the tips
   (maps/tutorial.js) and the refusal callout beside a refused tile
   (game_with_real_city-8.html, showRefusalAt; DECISIONS.md 2026-11-30).
   Pure geometry on client rectangles: it reads and writes nothing else.

   calloutPlace({ w, h, rect, outer, gap, sides, wrapRect, blockers, covers })
   - w, h: the card's size; rect: the target; outer: what the card keeps
     clear of (the target, or the bar holding it); gap: the space between.
   - The first of `sides` ("above", "below", "left", "right") where the card
     fits inside wrapRect with 16 px margins, clear of every blocker rect
     and of covers(box), and its pointer can reach the target. A bar in the
     way moves the card on past it, on the same side.
   Returns { side, left, top, at } (at: the pointer's offset along the
   card's edge), or null. */
(function() {
  "use strict";
  const SIDES = ["above", "below", "left", "right"];
  function overlaps(a, b, pad) {
    return a.right > b.left - pad && a.left < b.right + pad && a.bottom > b.top - pad && a.top < b.bottom + pad;
  }
  function calloutPlace(o) {
    const w = o.w, h = o.h, r = o.rect, out = o.outer || o.rect, gap = o.gap, wrapRect = o.wrapRect, G = 16;
    const blockers = o.blockers || [], covers = o.covers || function() { return false; };
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const clamp = function(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    const sides = o.sides || SIDES;
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i];
      let left, top;
      if (side === "above" || side === "below") {
        left = clamp(cx - w / 2, wrapRect.left + G, wrapRect.right - G - w);
        top = side === "above" ? out.top - gap - h : out.bottom + gap;
      } else {
        top = clamp(cy - h / 2, wrapRect.top + G, wrapRect.bottom - G - h);
        left = side === "left" ? out.left - gap - w : out.right + gap;
      }
      // A bar in the way (the phone's clock bar above its route dock): the
      // card moves on past it, on the same side.
      for (let k = 0; k < blockers.length; k++) {
        const b = blockers.find(function(b) { return overlaps({ left: left, top: top, right: left + w, bottom: top + h }, b, 6); });
        if (!b) break;
        if (side === "above") top = Math.min(top, b.top - 8 - h);
        else if (side === "below") top = Math.max(top, b.bottom + 8);
        else if (side === "left") left = Math.min(left, b.left - 8 - w);
        else left = Math.max(left, b.right + 8);
      }
      const box = { left: left, top: top, right: left + w, bottom: top + h };
      if (box.left < wrapRect.left + G - 0.5 || box.right > wrapRect.right - G + 0.5 ||
          box.top < wrapRect.top + G - 0.5 || box.bottom > wrapRect.bottom - G + 0.5) continue;
      if (blockers.some(function(b) { return overlaps(box, b, 6); })) continue;
      if (covers(box)) continue;
      // The pointer at the target, off the card's corners; a side where it
      // cannot reach the target (a stop at the screen's edge) is no good.
      const raw = side === "above" || side === "below" ? cx - left : cy - top, span = side === "above" || side === "below" ? w : h;
      if (raw < 12 || raw > span - 12) continue;
      return { side: side, left: left, top: top, at: clamp(raw, 14, span - 14) };
    }
    return null;
  }
  calloutPlace.SIDES = SIDES;
  calloutPlace.overlaps = overlaps;
  window.calloutPlace = calloutPlace;
})();
