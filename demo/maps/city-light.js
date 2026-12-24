// One sun for the static scenery (owner, 2026-12-08; DECISIONS.md).
//
// Every building is painted lit from the top and a little left, with the wall
// we see along the bottom in shade. So everything that stands on the ground
// throws a shadow down and a little right, as long as the thing is tall, cut
// from its own outline. Shadows lie on the road too (owner, 2026-12-09):
// the road is in the picture, and what drives on it is drawn over the
// picture, unshaded. They never lie on water (the pictures are clear over
// water and anything translucent there is applied twice). The wall's own
// shade is painted into the runtime copies of the building pictures
// (tools/runtime-textures.cjs); a region may also tint its scenery.
//
// The shadows are part of the map's static layers, so they are baked with the
// rest. In drawing order: `ground` and `faint` under the vegetation (what
// trees, bushes, fences, props and parked cars throw: a tree's shadow never
// darkens a crown), and `buildings` over the vegetation and under the
// buildings. What stands in a lot is drawn after the shadows that fall on
// it, so they are drawn once more on it alone: `objects`, the trees' and the
// buildings' shadows (a parked car in a building's shade is dark). The road
// markings are drawn after the ground shadows too, and are left alone: on
// the 19 maps those shadows reach one pixel of a marking
// (tools/check-light.cjs watches it). A traffic light stands at the stop
// line, so its shadow is drawn with the buildings', after the markings.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  // dir: where a shadow falls on the map. len: its length per unit of height.
  // op: its strength. rgb: its colour (0..1). grade: a tint multiplied over
  // the scenery, and how strongly.
  const LIGHT = {
    temperate: { dir: [.45, .89], len: .50, op: .40, rgb: [.03, .05, .12], grade: null },
    mediterranean: { dir: [.50, .87], len: .60, op: .44, rgb: [.07, .05, .12], grade: ['#ffdcae', .20] },
    boreal: { dir: [.42, .91], len: .66, op: .33, rgb: [.02, .05, .13], grade: ['#c9d8f2', .22] }
  };
  // The camera stands about 30 degrees off the vertical: this share of a
  // wall's height shows as the facade along the bottom of a building.
  const WALL_SHOWN = .55;
  // Copies of an outline are laid this far apart (map units) to sweep a shadow.
  const STEP = 2.2, BLUR = .8;
  // Heights in metres. A crown's shadow is as long as the crown is wide times
  // CROWN (a 5.7 m crown is about 7 m up); a bush's times BUSH.
  const CROWN = .8, BUSH = .54;
  const OBJECT = [
    [/^lot-parked-car/, 1.4], [/^lot-service-van/, 2.2], [/^lot-garden-shed|^lot-greenhouse/, 2.4], [/^lot-dumpster/, 1.4],
    [/^lot-crates|^hvac|^trash-bin/, 1.0], [/^utility-box/, 1.3], [/^lot-picnic-table|^bench/, .8], [/^lot-pallets/, .5]
  ];
  const PROP = [[/bus-shelter/, 2.5], [/trash-bin/, 1.0], [/bench/, .8], [/hydrant/, .7], [/mailbox/, 1.2], [/utility-box/, 1.3]];
  const POLE = { 'roadside-lamp': [5.5, .9], 'parking-sign': [2.2, .6] }; // height, shadow width in map units
  // A traffic light's mast: shadow widths in map units, and its case in metres.
  const SIGNAL = { pole: 1.5, arm: 1.0, caseWidth: 2.2, caseHeight: 1.1 };
  const FENCE = { 'lot-fence-wood': 1.8, 'lot-fence-metal': 1.2 };
  // A building with no facade on record: metres by the kind of building.
  const guess = id => /tall/.test(id) ? 18 : /kiosk|garage|shed|greenhouse|pavilion/.test(id) ? 3.5
    : /apartment|office|civic|school|campus|block|court|clinic|mixed/.test(id) ? 11
    : /depot|factory|workshop|industrial|warehouse|hall|market/.test(id) ? 7.5 : 6.5;

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function light() { const c = window.cityClimate ? window.cityClimate() : null; return LIGHT[c && c.id] || LIGHT.temperate; }
  window.cityLight = light;
  // The colour a shadow has in the baked pictures (tools/map-bake.cjs): its
  // own, under the region's tint. What moves throws its shadow in it
  // (maps/vehicle-shadows.js).
  window.cityShadowColour = function () {
    const L = light(), hex = L.grade ? [1, 3, 5].map(i => parseInt(L.grade[0].slice(i, i + 2), 16) / 255) : [1, 1, 1], g = L.grade ? L.grade[1] : 0;
    return 'rgb(' + L.rgb.map((c, i) => Math.round(255 * c * (1 - g + g * hex[i]))).join(',') + ')';
  };
  const num = (n, k) => +n.getAttribute(k);
  const asset = n => (n.getAttribute('href') || '').split('/').pop().split(/[?#]/)[0].replace(/\.[a-z]+$/, '');
  // A copy that throws the shadow: the outline only, none of the marks the
  // scenery checks count.
  const BOUNDS = () => { const b = GRID_BOUNDS; return { maskUnits: 'userSpaceOnUse', x: b.minCol * TILE, y: b.minRow * TILE, width: (b.maxCol - b.minCol + 1) * TILE, height: (b.maxRow - b.minRow + 1) * TILE }; };
  // A group of shadows. `shapes` names some of them, to be drawn once more elsewhere (`again`).
  function group(svg, kind, opacity, mask) {
    return el('g', { 'class': 'city-light', 'data-city-light': kind, 'pointer-events': 'none', filter: 'url(#city-shadow)', mask: 'url(#' + mask + ')', opacity }, svg);
  }
  const shapes = (parent, id) => el('g', { id: 'city-shadow-' + id }, parent);
  const again = (parent, id) => el('use', { href: '#city-shadow-' + id }, parent);
  function bare(node) {
    const c = node.cloneNode(true);
    for (const n of [c, ...c.querySelectorAll('*')])
      for (const a of Array.from(n.attributes)) if (/^data-|^class$|^style$|^filter$|^id$/.test(a.name)) n.removeAttribute(a.name);
    return c;
  }

  // Ground layer, just under the vegetation: the empty groups, and where a
  // shadow may lie.
  window.cityLightGround = function (svg) {
    if (!svg.querySelectorAll || typeof surfaceTypeAt !== 'function') return;
    const L = light(), b = GRID_BOUNDS;
    const ground = group(svg, 'ground', L.op, 'city-shadow-land'), defs = el('defs', {}, ground);
    const f = el('filter', { id: 'city-shadow', x: '-2%', y: '-2%', width: '104%', height: '104%', 'color-interpolation-filters': 'sRGB' }, defs);
    el('feColorMatrix', { type: 'matrix', values: '0 0 0 0 ' + L.rgb[0] + ' 0 0 0 0 ' + L.rgb[1] + ' 0 0 0 0 ' + L.rgb[2] + ' 0 0 0 1 0' }, f);
    el('feGaussianBlur', { stdDeviation: BLUR }, f);
    // A picture's outline in black, and in white: what hides a shadow, and what takes one.
    el('feColorMatrix', { type: 'matrix', values: '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0' }, el('filter', { id: 'city-shadow-none' }, defs));
    el('feColorMatrix', { type: 'matrix', values: '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0' }, el('filter', { id: 'city-shadow-all' }, defs));
    const mask = el('mask', Object.assign({ id: 'city-shadow-land' }, BOUNDS()), defs);
    for (let r = b.minRow; r <= b.maxRow; r++) {
      let from = null;
      for (let c = b.minCol; c <= b.maxCol + 1; c++) {
        const st = c > b.maxCol ? null : surfaceTypeAt(c, r), land = st !== null && st !== undefined && st !== SURFACE_WATER;
        if (land && from === null) from = c;
        if (!land && from !== null) { el('rect', { x: from * TILE, y: r * TILE, width: (c - from) * TILE, height: TILE + .05, fill: '#fff' }, mask); from = null; }
      }
    }
    shapes(ground, 'plants'); shapes(ground, 'things');
    group(svg, 'faint', L.op * .4, 'city-shadow-land');
  };

  // Street layer, just under the buildings.
  window.cityLightBuildings = function (svg) {
    if (!svg.querySelector || !svg.querySelector('g[data-city-light="ground"]')) return;
    shapes(group(svg, 'buildings', light().op, 'city-shadow-land'), 'buildings');
  };

  // After everything static is drawn: the shadows themselves, and the tint.
  window.cityLightFinish = function (svg) {
    const ground = svg.querySelector && svg.querySelector('g[data-city-light="ground"]');
    if (!ground) return;
    const L = light(), k = Math.hypot(L.dir[0], L.dir[1]), dx = L.dir[0] / k, dy = L.dir[1] / k, metre = TILE / 6;
    const faint = svg.querySelector('g[data-city-light="faint"]'), high = svg.querySelector('#city-shadow-buildings');
    const plants = svg.querySelector('#city-shadow-plants'), things = svg.querySelector('#city-shadow-things');
    // Copies of an outline from `from` to `to` along the sun.
    // `ox`, `oy`: where the thing stands, from where its picture is drawn.
    function sweep(group, node, from, to, ox, oy) {
      const n = Math.max(1, Math.ceil((to - from) / STEP));
      for (let i = 1; i <= n; i++) { const t = from + (to - from) * i / n; el('g', { transform: 'translate(' + ((ox || 0) + dx * t).toFixed(2) + ' ' + ((oy || 0) + dy * t).toFixed(2) + ')' }, group).appendChild(bare(node)); }
    }
    // What a line on the ground throws: a fence, a pole (a line of no length).
    function slab(group, x0, y0, x1, y1, reach, width) {
      if (x0 === x1 && y0 === y1) return el('line', { x1: x0, y1: y0, x2: x0 + dx * reach, y2: y0 + dy * reach, stroke: '#000', 'stroke-width': width }, group);
      el('polygon', { points: [[x0, y0], [x1, y1], [x1 + dx * reach, y1 + dy * reach], [x0 + dx * reach, y0 + dy * reach]].map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' '), fill: '#000' }, group);
    }
    const heightOf = (table, id) => { for (const [re, h] of table) if (re.test(id)) return h; return 0; };
    // The ends of a thin picture's long axis, its turn included.
    function axis(n) {
      const x = num(n, 'x'), y = num(n, 'y'), w = num(n, 'width'), h = num(n, 'height'), cx = x + w / 2, cy = y + h / 2;
      const m = /rotate\(\s*(-?[\d.]+)/.exec(n.getAttribute('transform') || ''), a = (m ? +m[1] : 0) * Math.PI / 180;
      const ux = (w >= h ? w / 2 : 0), uy = (w >= h ? 0 : h / 2), c = Math.cos(a), s = Math.sin(a);
      return [cx - ux * c + uy * s, cy - ux * s - uy * c, cx + ux * c - uy * s, cy + ux * s + uy * c];
    }

    // Trees and bushes: the crown is up in the air, so its shadow lies away from it.
    // A bush that stands in a lot is drawn with the lot's things, so its shadow is kept with theirs.
    svg.querySelectorAll('.city-climate-vegetation image, image[data-city-tree], image[data-city-lot-object="bush"]').forEach(n => {
      const tree = /^tree/.test(n.getAttribute('data-city-species') || n.getAttribute('data-city-tree') || ''), w = num(n, 'width');
      // A tree that stands: we see its side, so its picture is its height
      // (WALL_SHOWN of it). Its outline is laid down from its foot along the sun.
      const stands = n.getAttribute('data-city-stands');
      if (stands) {
        const g = stands.split(',').map(Number), c = L.len / WALL_SHOWN;
        return el('g', { transform: 'translate(' + g[0] + ' ' + g[1] + ') matrix(1 0 ' + (-dx * c).toFixed(3) + ' ' + (-dy * c).toFixed(3) + ' 0 0) translate(' + (-g[0]) + ' ' + (-g[1]) + ')' }, plants).appendChild(bare(n));
      }
      // A crown drawn north of its trunk (at the kerb south of a road,
      // maps/city-climate.js) throws its shadow from where the trunk stands.
      const trunk = (n.getAttribute('data-city-trunk') || '').split(',').map(Number);
      const off = trunk.length === 2 ? [trunk[0] - num(n, 'x') - w / 2, trunk[1] - num(n, 'y') - num(n, 'height') / 2] : [0, 0];
      sweep(n.hasAttribute('data-city-lot-object') ? things : plants, n, 0, w * (tree ? CROWN : BUSH) * L.len, off[0], off[1]);
    });
    // Street furniture and what stands in a yard.
    svg.querySelectorAll('.city-street-details image[data-city-prop]').forEach(n => {
      if (POLE[n.getAttribute('data-city-prop')]) return;
      const h = heightOf(PROP, asset(n)); if (h) sweep(things, n, 0, h * metre * L.len);
    });
    if (window.cityStreetArtworkPlan) window.cityStreetArtworkPlan().props.forEach(p => {
      const pole = POLE[p.kind]; if (!pole || (window.cityVegetationVisible && !window.cityVegetationVisible(p.asset))) return;
      const x = (p.col + .5 + p.offset[0]) * TILE, y = (p.row + .5 + p.offset[1]) * TILE;
      slab(things, x, y, x, y, pole[0] * metre * L.len, pole[1]);
    });
    // Traffic lights (drawn live, maps/city-traffic-signals.js): the pole, the
    // arm it holds out over the road, and the case that hangs from the arm.
    // They stand at the stop line, so their shadows go with the buildings',
    // which are drawn after the road markings.
    if (window.cityTrafficSignalApproach && typeof TRAFFIC_LIGHTS !== 'undefined' && TRAFFIC_LIGHTS) Object.values(TRAFFIC_LIGHTS).forEach(rule =>
      rule.phase1.concat(rule.phase2).forEach(appr => {
        // One pole and one arm for an approach, a case for each of its lanes.
        const s = window.cityTrafficSignalApproach(appr), at = (p, h) => [p.x + dx * h * metre * L.len, p.y + dy * h * metre * L.len];
        const line = (a, b, width) => el('line', { x1: a[0].toFixed(2), y1: a[1].toFixed(2), x2: b[0].toFixed(2), y2: b[1].toFixed(2), stroke: '#000', 'stroke-width': width, 'stroke-linecap': 'round' }, high || things);
        line(at(s.pole, 0), at(s.pole, s.poleHeightMetres), SIGNAL.pole);
        line(at(s.pole, s.poleHeightMetres), at(s.tip, s.armHeightMetres), SIGNAL.arm);
        s.heads.forEach(h => line(at(h.mount, h.headHeightMetres - SIGNAL.caseHeight / 2), at(h.mount, h.armHeightMetres), SIGNAL.caseWidth));
      }));
    svg.querySelectorAll('[data-city-lot-object]').forEach(n => {
      const id = n.getAttribute('data-city-lot-object'), role = n.getAttribute('data-city-lot-role');
      if (role === 'annex' || id === 'bush') return;
      if (FENCE[id]) return slab(id === 'lot-fence-metal' ? faint : things, ...axis(n), FENCE[id] * metre * L.len);
      const h = heightOf(OBJECT, id); if (h) sweep(things, n, 0, h * metre * L.len);
    });
    // A yard's boundary (maps/city-lot-fences.js): its line on the ground, in tiles.
    svg.querySelectorAll('g.city-lot-fences [data-city-fence-line]').forEach(n => {
      const h = num(n, 'data-city-height'), p = n.getAttribute('data-city-fence-line').split(',').map(v => v * TILE);
      if (h) slab(n.getAttribute('data-city-fence') === 'chain' ? faint : things, ...p, h * metre * L.len);
    });

    // Buildings: the footprint (the picture without the strip its wall adds
    // at the top) swept as far as the building is tall.
    const facades = window.cityBuildingFacades || {};
    if (high) svg.querySelectorAll('image[data-city-building], image[data-city-lot-role="annex"]').forEach(n => {
      const id = n.getAttribute('data-city-building-texture') || asset(n), x = num(n, 'x'), y = num(n, 'y'), w = num(n, 'width'), h = num(n, 'height'), f = facades[id];
      const wall = f ? (f[1] - f[0]) * h : Math.min(h * .45, guess(id) * metre * WALL_SHOWN), reach = wall / WALL_SHOWN * L.len;
      const crop = el('svg', { x, y: y + wall, width: w, height: h - wall, viewBox: x + ' ' + (y + wall) + ' ' + w + ' ' + (h - wall), preserveAspectRatio: 'none', overflow: 'hidden' });
      const picture = bare(n); picture.removeAttribute('transform'); crop.appendChild(picture);
      sweep(high, crop, 0, reach);
    });

    // What stands in a lot is drawn with its building, after every shadow
    // but its building's picture: the trees' and the buildings' shadows are
    // drawn on it once more. Not its own shadow, and not where a building or
    // a tree drawn later hides it.
    const standing = Array.from(svg.querySelectorAll(':scope > [data-city-lot-object]')).filter(n => n.getAttribute('data-city-lot-role') !== 'annex');
    if (high && standing.length) {
      const objects = group(svg, 'objects', L.op, 'city-shadow-objects'), mask = el('mask', Object.assign({ id: 'city-shadow-objects' }, BOUNDS()), el('defs', {}, objects));
      const outline = (n, paint) => el('g', { filter: 'url(#city-shadow-' + paint + ')' }, mask).appendChild(bare(n));
      standing.forEach(n => outline(n, 'all'));
      svg.querySelectorAll(':scope > image[data-city-building], :scope > image[data-city-lot-role="annex"], :scope > image[data-city-tree]').forEach(n => outline(n, 'none'));
      again(objects, 'plants'); again(objects, 'buildings');
    }

    // The region's tint, over the scenery and under everything live. Not
    // over the water: the pictures are clear there.
    if (L.grade) {
      const b = GRID_BOUNDS, x = b.minCol * TILE, y = b.minRow * TILE, w = (b.maxCol - b.minCol + 1) * TILE, h = (b.maxRow - b.minRow + 1) * TILE;
      const water = svg.querySelector('.city-texture-ground path[fill="url(#city-water-field)"]'), g = el('g', { 'data-city-light': 'grade', 'pointer-events': 'none' }, svg);
      if (water) el('path', { d: 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + (-w) + 'Z ' + water.getAttribute('d'), 'clip-rule': 'evenodd' }, el('clipPath', { id: 'city-grade-land' }, el('defs', {}, g)));
      const r = el('rect', { x, y, width: w, height: h, fill: L.grade[0], opacity: L.grade[1], style: 'mix-blend-mode:multiply' }, g);
      if (water) r.setAttribute('clip-path', 'url(#city-grade-land)');
    }
  };
})();
