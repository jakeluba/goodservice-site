// The passengers as little upright people, in the manner of a farm-and-village game's sprites: a big round
// head on a small body, short legs, stubby arms held a little away from the sides. They stand up on the map
// and are seen from the front, the back or the side, whatever the camera does to the ground under them.
//
// Still one flat fill and one outline: who somebody is shows in the outline alone (hair, hat, clothes,
// what they carry), and in how they move. A figure is drawn flat, in two dimensions: every part is a
// rounded shape given as circles [x, y, r] in the figure's own units, x to the right and y up from the
// ground, with an adult about ten units tall. figure-rig.js merges the parts into the outline.
//
// The people are those of figure-people.js (same traits, same shares); only the drawing is different.
(function (root) {
  'use strict';
  const R = root.FigureRig, P = root.FigurePoses, F = root.FigurePeople, hash = P.hash;
  const sin = Math.sin, cos = Math.cos, PI = Math.PI, abs = Math.abs, max = Math.max, min = Math.min;
  const cap = (ax, ay, bx, by, ra, rb) => [[ax, ay, ra], [bx, by, rb == null ? ra : rb]];
  const dot = (x, y, r) => [[x, y, r]];
  const box = (x0, x1, y0, y1, r) => [[x0 + r, y0 + r, r], [x1 - r, y0 + r, r], [x0 + r, y1 - r, r], [x1 - r, y1 - r, r]];
  const env = (u, a) => u < a ? P.ease(u / a) : u > 1 - a ? P.ease((1 - u) / a) : 1;         // in, hold, out
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  // ---- Measures ---------------------------------------------------------
  const HEAD_W = 2.5, HEAD_UP = 2.28, HEAD_DOWN = 2.22;           // the head, from its centre
  function look(c) {
    const kid = c.age === 'child', u = i => hash(c.seed * 7 + i);
    const w = { slim: 0.88, average: 1, broad: 1.1, heavy: 1.14 }[c.build], g = { slim: 0.9, average: 1, broad: 1.05, heavy: 1.32 }[c.build];
    const puff = { 'loose jumper': 0.12, 'puffer jacket': 0.3, 'long coat': 0.1 }[c.top] || 0;
    const L = {
      kid, senior: c.age === 'senior', size: { child: 0.9, teen: 0.96, adult: 1, senior: 0.97 }[c.age] * (0.98 + 0.04 * u(1)),
      headK: kid ? 1.05 : 1.0, shY: kid ? 4.4 : 5.3, hipY: kid ? 2.25 : 2.7,
      tr: 0.72 + puff, sw: (kid ? 0.78 : 0.86) * w, hw: (kid ? 0.85 : 0.95) * g + puff * 0.5, belly: c.build === 'heavy' ? 0.5 : c.expecting ? 0.7 : 0,
      arm: { 'long sleeves': [0.56, 0.52], 'short sleeves': [0.6, 0.42], 'loose jumper': [0.68, 0.62], 'puffer jacket': [0.8, 0.72], 'long coat': [0.64, 0.58], sleeveless: [0.44, 0.4], poncho: [0.5, 0.46] }[c.top],
      leg: { trousers: [0.7, 0.64], 'slim trousers': [0.56, 0.48], 'skirt or dress': [0.5, 0.44], shorts: [0.72, 0.44], 'wide trousers': [0.76, 0.94], 'long dress or robe': [0.5, 0.45] }[c.bottom],
      shoe: { trainers: 0.72, 'slim shoes': 0.58, boots: 0.78, sandals: 0.55 }[c.shoes],
      out: 0.25 * u(2), v: c.v, side: c.side,
    };
    L.headY = L.shY + HEAD_DOWN * L.headK - 0.12;                  // no neck: the head sits on the shoulders
    L.top = L.headY + HEAD_UP * L.headK;
    return L;
  }

  // ---- Arms -------------------------------------------------------------
  // Seen from the front: [out, y], `out` from the body's centre line towards the arm's own side.
  const pocketF = L => ({ elbow: [L.sw + L.tr + 0.55, L.hipY + 1.5], hand: [L.hw + 0.25, L.hipY + 0.6] });
  const hipF = L => ({ elbow: [L.sw + L.tr + 1.35, L.hipY + 1.45], hand: [L.hw + 0.5, L.hipY + 0.8] });
  const ARM_F = {
    hanging: L => ({ hand: [L.sw + L.tr + 0.1 + L.out, L.hipY + 0.55] }),
    'in a pocket': pocketF, 'hands in pockets': pocketF, 'on the hip': hipF, 'hands on hips': hipF,
    'holding a phone': L => ({ elbow: [L.sw + L.tr + 0.35, L.hipY + 1.1], hand: [L.sw + 0.55, L.shY - 0.5], phone: 1 }),
    'reading a phone': L => ({ elbow: [L.sw + L.tr + 0.3, L.hipY + 1.2], hand: [0.4, L.shY - 1.3] }),
    'arms crossed': L => ({ elbow: [L.sw + L.tr + 0.3, L.shY - 2.0], hand: [-0.7, L.shY - 1.55] }),
    'hands in jacket pockets': L => ({ elbow: [L.sw + L.tr + 0.5, L.hipY + 1.75], hand: [L.hw + 0.1, L.hipY + 1.1] }),
    'hands behind the back': L => ({ elbow: [L.sw + L.tr + 0.4, L.hipY + 1.5], hand: [L.hw - 0.4, L.hipY + 0.5] }),
    'hands clasped in front': L => ({ elbow: [L.sw + L.tr + 0.4, L.hipY + 1.5], hand: [0.3, L.hipY + 0.5] }),
    'thumbs in the straps': L => ({ elbow: [L.sw + L.tr + 0.45, L.shY - 2.1], hand: [L.sw - 0.1, L.shY - 0.95] }),
  };
  // Seen from the side: [forward, y].
  const pocketS = L => ({ elbow: [-0.75, L.hipY + 1.6], hand: [0.25, L.hipY + 0.65] });
  const hipS = L => ({ elbow: [-1.3, L.hipY + 1.5], hand: [-0.1, L.hipY + 0.9] });
  const ARM_S = {
    hanging: L => ({ hand: [0.1, L.hipY + 0.5] }),
    'in a pocket': pocketS, 'hands in pockets': pocketS, 'on the hip': hipS, 'hands on hips': hipS,
    'holding a phone': L => ({ elbow: [0.5, L.hipY + 1.0], hand: [1.65, L.shY - 0.6], phone: 1 }),
    'reading a phone': L => ({ elbow: [0.4, L.hipY + 1.1], hand: [1.6, L.shY - 1.2] }),
    'arms crossed': L => ({ elbow: [0.3, L.shY - 2.0], hand: [1.35, L.shY - 1.6] }),
    'hands in jacket pockets': L => ({ elbow: [-0.5, L.hipY + 1.7], hand: [0.7, L.hipY + 1.1] }),
    'hands behind the back': L => ({ elbow: [-0.6, L.hipY + 1.5], hand: [-1.1, L.hipY + 0.6] }),
    'hands clasped in front': L => ({ elbow: [0.1, L.hipY + 1.5], hand: [1.1, L.hipY + 0.6] }),
    'thumbs in the straps': L => ({ elbow: [0.2, L.shY - 2.1], hand: [0.95, L.shY - 1.0] }),
  };
  const armOf = (name, L, side) => ((side ? ARM_S : ARM_F)[name] || (side ? ARM_S : ARM_F).hanging)(L);

  // ---- Hair and headwear --------------------------------------------------
  // Parts about the head's centre. f: 'F' front, 'B' back, 'S' side (facing +x). v: the person's own
  // number, 0..1. s: their own side, -1 or 1. sw: how far loose hair has swung, -1..1.
  const HAIR = {
    'short hair': (f, v, s) => f === 'S'
      ? (v < 0.4 ? [cap(-0.9, 1.9, -1.75, 2.6, 0.5, 0.22)] : v < 0.7 ? [cap(-1.2, 1.7, -1.9, 2.15, 0.5, 0.2), cap(-0.2, 2.05, -0.6, 2.85, 0.5, 0.2), cap(0.9, 1.9, 1.3, 2.55, 0.45, 0.2)] : [cap(0.9, 1.7, 1.9, 2.3, 0.6, 0.3)])
      : (v < 0.4 ? [cap(-0.3 * s, 2.0, 0.55 * s, 2.9, 0.5, 0.22)] : v < 0.7 ? [cap(-1.0, 1.85, -1.4, 2.6, 0.5, 0.2), cap(0, 2.05, 0.12 * s, 2.95, 0.5, 0.2), cap(1.0, 1.85, 1.4, 2.6, 0.5, 0.2)] : [cap(0.9 * s, 1.75, 1.95 * s, 2.3, 0.62, 0.3)]),
    'long hair': (f, v, s, sw) => f === 'S' ? [[[-0.8, 0.9, 1.6], [-2.45 - 0.25 * sw, -2.2, 0.55]]]
      : f === 'B' ? [[[-1.2, 0.9, 1.3], [1.2, 0.9, 1.3], [-2.35 + 0.15 * sw, -2.2, 0.52], [2.35 + 0.15 * sw, -2.2, 0.52]]]
      : [[[-1.3, 1.0, 1.15], [-2.4 + 0.1 * sw, -2.15, 0.5]], [[1.3, 1.0, 1.15], [2.4 + 0.1 * sw, -2.15, 0.5]]],
    ponytail: (f, v, s, sw) => f === 'S' ? [cap(-1.9, 1.3, -3.0, 1.2, 0.55, 0.5), cap(-3.0, 1.2, -3.45 - 0.35 * sw, -0.5, 0.5, 0.34)]
      : f === 'B' ? [cap(0, 1.0, 0.5 * sw, -2.9, 0.62, 0.4)]
      : [cap(1.5 * s, 1.75, 2.65 * s, 1.6, 0.52, 0.48), cap(2.65 * s, 1.6, (3.05 + 0.25 * sw) * s, 0.1, 0.48, 0.33)],
    bob: f => f === 'S' ? [[[-0.6, 0.6, 1.9], [-1.25, -1.65, 1.0]]] : [[[-1.2, 0.6, 1.5], [1.2, 0.6, 1.5], [-1.95, -1.55, 0.8], [1.95, -1.55, 0.8]]],
    bun: f => f === 'S' ? [dot(-1.5, 2.25, 0.88)] : [dot(0, 2.8, 0.88)],
    bald: f => f === 'S' ? [] : [dot(-2.5, -0.25, 0.42), dot(2.5, -0.25, 0.42)],
    cap: (f, v, s) => f === 'S' ? [cap(1.5, 0.95, 3.35, 0.72, 0.42, 0.3), dot(0, 2.3, 0.32)] : f === 'B' ? [dot(0, 2.3, 0.32)] : [cap(1.3 * s, 1.15, 3.15 * s, 0.85, 0.42, 0.3), dot(0, 2.3, 0.32)],
    'hood up': f => f === 'S' ? [[[-0.2, 0.3, 2.6], [-1.5, 2.2, 0.62], [-0.9, -1.9, 0.8]]] : [[[0, 1.75, 1.45], [-1.35, 0.8, 1.4], [1.35, 0.8, 1.4], [-1.75, -1.75, 0.8], [1.75, -1.75, 0.8]], dot(0, 2.9, 0.42)],
    headscarf: f => f === 'S' ? [[[-0.3, 0.35, 2.6], [-1.3, -2.1, 0.8]]] : [[[0, 0.45, 2.62], [-2.0, -2.0, 0.75], [2.0, -2.0, 0.75]]],
    headphones: f => f === 'S' ? [dot(0.1, 2.3, 0.36)] : [cap(-2.55, 0.4, -2.55, -0.7, 0.52), cap(2.55, 0.4, 2.55, -0.7, 0.52), cap(-1.2, 2.3, 1.2, 2.3, 0.3)],
    'locs or braids': (f, v, s, sw) => (f === 'S' ? [-0.6, -1.4, -2.1] : f === 'B' ? [-2.0, -1.0, 0, 1.0, 2.0] : [-2.05, -1.35, 1.35, 2.05])
      .map((x, i) => cap(x * 0.85, 0.6, x * 1.2 + 0.15 * sw, -2.1 - 0.4 * (i % 2), 0.46, 0.36)),
    afro: f => [dot(f === 'S' ? -0.3 : 0, 0.75, 3.05)],
    'brimmed hat': f => [cap(-3.25, 1.0, 3.25, 1.0, 0.3), cap(-1.15, 1.95, 1.15, 1.95, 0.9)],
    'cycle helmet': f => f === 'S' ? [[[0.7, 1.3, 1.7], [-1.3, 1.4, 1.35], [-2.5, 0.9, 0.35]]] : [[[-1.0, 1.25, 1.75], [1.0, 1.25, 1.75]], dot(0, 3.0, 0.28), dot(-1.2, 2.75, 0.28), dot(1.2, 2.75, 0.28)],
    puffs: f => f === 'S' ? [dot(-1.3, 2.1, 1.05)] : [dot(-1.95, 2.0, 1.05), dot(1.95, 2.0, 1.05)],
    turban: (f, v, s) => [[[0, 1.5, 2.25], [0, 2.3, 1.6]], dot((f === 'S' ? 0.3 : 0.5 * s), 3.15, 0.6)],
  };

  // ---- Carried things and aids ----------------------------------------------
  // Each returns parts, and may set the hands. Front coordinates are the screen's; `h` is the screen side of the
  // right hand (-1 from the front, 1 from the back). Side coordinates have +x forward.
  // q: where the hands are afterwards, { L: [x, y], R: [x, y] } (side: one x for both).
  const dogParts = (x, side, m) => { const w = (m.wag || 0) * 0.35, f = m.dogFwd || 0;
    return side ? [[[x - 0.8 + f, 1.1, 0.72], [x + 0.6 + f, 1.15, 0.7]], dot(x + 1.45 + f, 2.0 - (m.sniff || 0), 0.72), cap(x + 1.8 + f, 1.85 - (m.sniff || 0), x + 2.4 + f, 1.72 - (m.sniff || 0), 0.4, 0.3),
        cap(x + 1.1 + f, 2.5 - (m.sniff || 0), x + 0.8 + f, 3.0 - (m.sniff || 0), 0.3, 0.2), cap(x - 1.3 + f, 1.5, x - 1.75 + f, 2.3 + w, 0.26, 0.18),
        cap(x - 0.9 + f, 0.8, x - 0.9 + f, 0.28, 0.28), cap(x + 0.7 + f, 0.8, x + 0.7 + f, 0.28, 0.28)]
      : [[[x - 0.45, 0.95, 0.75], [x + 0.45, 0.95, 0.75]], dot(x, 2.05 - (m.sniff || 0), 0.82), cap(x - 0.55, 2.55 - (m.sniff || 0), x - 0.9, 3.05 - (m.sniff || 0), 0.3, 0.2), cap(x + 0.55, 2.55 - (m.sniff || 0), x + 0.9, 3.05 - (m.sniff || 0), 0.3, 0.2),
        cap(x + 0.9, 1.2, x + 1.5 + w, 1.95, 0.26, 0.18), cap(x - 0.5, 0.6, x - 0.5, 0.28, 0.3), cap(x + 0.5, 0.6, x + 0.5, 0.28, 0.3)]; };
  const THINGS = {
    'shoulder bag': (L, f, h) => f === 'S' ? { parts: [box(-2.1, -0.4, L.hipY - 0.5, L.hipY + 1.0, 0.36)] } : { parts: [box(h * (L.hw + 0.95) - 0.85, h * (L.hw + 0.95) + 0.85, L.hipY - 0.6, L.hipY + 0.9, 0.36)], hands: { R: [h * (L.hw + 1.0), L.hipY + 1.2] }, elbow: { R: [h * (L.sw + L.tr + 0.75), L.hipY + 1.7] } },
    backpack: (L, f) => f === 'S' ? { parts: [[[-1.6, L.shY - 0.95, 0.85], [-1.75, L.hipY + 0.95, 0.9]]] }
      : { parts: [[[-(L.sw + 0.4), L.shY - 0.75, 0.62], [L.sw + 0.4, L.shY - 0.75, 0.62], [-(L.sw + 0.35), L.hipY + 1.0, 0.6], [L.sw + 0.35, L.hipY + 1.0, 0.6]]] },
    'shopping bags': (L, f, h, st, m) => { const sw = (m.swing || 0) * 0.3, bag = (x, y) => [[x - 0.25, y - 0.5, 0.28], [x + 0.25, y - 0.5, 0.28], [x - 0.6 + sw, y - 1.8, 0.32], [x + 0.6 + sw, y - 1.8, 0.32]];
      if (f === 'S') { const y = L.hipY + 0.7; return { parts: [bag(0.2, y)], hands: { L: [0.2, y], R: [0.2, y] } }; }
      const x = L.sw + L.tr + 0.7, y = L.hipY + 0.6; return { parts: [bag(-x, y), bag(x, y)], hands: { L: [-h * x, y], R: [h * x, y] } }; },
    suitcase: (L, f, h, st) => { if (f === 'S') { const x = st.walk ? -1.9 : 1.5; return { parts: [box(x - 0.75, x + 0.75, 0.2, 2.5, 0.4), cap(x, 2.4, x + (st.walk ? 0.9 : 0), 3.4, 0.16), dot(x - 0.4, 0.3, 0.3), dot(x + 0.4, 0.3, 0.3)], hands: { R: [x + (st.walk ? 0.9 : 0), 3.4] } }; }
      const x = h * (L.hw + 1.75); return { parts: [box(x - 0.85, x + 0.85, 0.2, 2.5, 0.4), cap(x, 2.4, x, 3.35, 0.16), dot(x - 0.5, 0.3, 0.3), dot(x + 0.5, 0.3, 0.3)], hands: { R: [x - h * 0.1, 3.4] } }; },
    coffee: (L, f, h) => { const p = f === 'S' ? [1.5, L.shY - 1.3] : [h * (L.sw + 0.75), L.shY - 1.35];
      return { parts: [cap(p[0], p[1] + 0.35, p[0], p[1] + 1.0, 0.36, 0.44)], hands: { R: p }, elbow: { R: f === 'S' ? [0.3, L.hipY + 1.2] : [h * (L.sw + L.tr + 0.4), L.hipY + 1.2] } }; },
    briefcase: (L, f, h) => { const y = L.hipY + 0.55, x = f === 'S' ? 0.15 : h * (L.sw + L.tr + 0.55), wd = f === 'S' ? 1.05 : 0.5;
      return { parts: [box(x - wd, x + wd, y - 1.75, y - 0.35, 0.28)], hands: { R: [x, y] } }; },
    pushchair: (L, f, h, st, m) => { const r = (m.rock || 0) * 6;
      if (f === 'S') return { ground: [[[2.3 + r, 2.9, 0.75], [4.2 + r, 2.75, 0.75], [2.6 + r, 1.75, 0.7], [4.1 + r, 1.7, 0.7]], cap(3.9 + r, 3.3, 4.7 + r, 2.5, 0.75, 0.5), dot(2.45 + r, 0.5, 0.5), dot(4.25 + r, 0.5, 0.5), cap(2.5 + r, 0.9, 3.0 + r, 1.5, 0.2), cap(4.2 + r, 0.9, 3.8 + r, 1.5, 0.2), cap(1.25 + r * 0.6, 3.75, 2.2 + r, 3.0, 0.2)],
        hands: { L: [1.25 + r * 0.6, 3.75], R: [1.25 + r * 0.6, 3.75] } };
      if (f === 'B') return { ground: [[[-1.5, 3.5, 0.8], [1.5, 3.5, 0.8], [-1.45, 2.2, 0.75], [1.45, 2.2, 0.75]], cap(-1.75, 0.55, -1.75, 0.5, 0.5), cap(1.75, 0.55, 1.75, 0.5, 0.5)], hands: { L: [-1.0, 3.4], R: [1.0, 3.4] } };
      return { ground: [[[-1.35, 2.5, 0.95], [1.35, 2.5, 0.95], [-1.25, 1.45, 0.85], [1.25, 1.45, 0.85]], [[-1.0, 3.0, 0.95], [1.0, 3.0, 0.95]], cap(-1.7, 0.5, -1.7, 0.45, 0.5), cap(1.7, 0.5, 1.7, 0.45, 0.5)], hands: { L: [1.05, 3.5], R: [-1.05, 3.5] } }; },
    dog: (L, f, h, st, m) => { if (f === 'S') { const hand = [0.9, L.hipY + 0.7]; return { ground: dogParts(2.6, 1, m).concat([cap(hand[0], hand[1] + st.rise, 3.6 + (m.dogFwd || 0), 2.0, 0.13)]), hands: { L: hand } }; }
      const x = -h * (L.hw + 2.5), hand = [-h * (L.sw + L.tr + 0.6), L.hipY + 0.6]; return { ground: dogParts(x, 0, m).concat([cap(hand[0], hand[1] + st.rise, x, 2.3, 0.13)]), hands: { L: hand } }; },
    parcel: (L, f, h) => f === 'S' ? { parts: [box(0.9, 2.9, L.hipY - 0.1, L.hipY + 1.7, 0.3)], hands: { L: [1.5, L.hipY + 0.5], R: [1.5, L.hipY + 0.5] } }
      : { parts: [box(-2.2, 2.2, L.hipY - 0.1, L.hipY + 1.7, 0.3)], hands: { L: [-h * 2.2, L.hipY + 0.7], R: [h * 2.2, L.hipY + 0.7] } },
    'baby in a sling': (L, f, h) => f === 'S' ? { parts: [dot(1.25, L.shY - 0.9, 0.82), cap(1.0, L.shY - 1.6, 0.9, L.hipY + 0.9, 0.8)] } : f === 'B' ? { parts: [] } : { parts: [dot(h * -1.35, L.shY - 0.45, 0.85)] },
    skateboard: (L, f, h) => { const x = f === 'S' ? 0.3 : -h * (L.sw + L.tr + 0.7); return { parts: [cap(x, L.hipY - 1.0, x, L.shY + 0.2, 0.36), dot(x + 0.45, L.hipY - 0.4, 0.26), dot(x + 0.45, L.shY - 0.5, 0.26)], hands: { L: [x, L.hipY + 1.0] } }; },
    guitar: (L, f, h) => f === 'S' ? { parts: [[[-1.5, L.hipY + 0.6, 1.05], [-1.45, L.shY - 1.0, 0.8]], cap(-1.4, L.shY - 0.6, -2.2, L.top + 0.6, 0.3)] }
      : { parts: [dot(-1.5 * L.side, L.hipY + 0.5, 1.15), cap(0.9 * L.side, L.shY - 0.3, 3.0 * L.side, L.top + 0.4, 0.3)] },
    umbrella: (L, f, h) => { const x = f === 'S' ? 0.9 : h * (L.sw + 0.6), y = L.shY - 1.0, t = L.top + 0.7; const dome = []; for (let i = 0; i <= 8; i++) { const a = PI * i / 8; dome.push([x + 3.5 * cos(a), t + 1.5 * sin(a), 0.3]); }
      return { parts: [dome, cap(x, y, x, t + 1.5, 0.14), dot(x, t + 2.0, 0.22)], hands: { R: [x, y] }, elbow: { R: f === 'S' ? [0.2, L.hipY + 1.3] : [h * (L.sw + L.tr + 0.45), L.hipY + 1.3] } }; },
    balloon: (L, f, h, st, m) => { const w = (m.swing || 0) * 0.35, hand = f === 'S' ? [0.4, L.hipY + 0.9] : [h * (L.sw + L.tr + 0.7), L.hipY + 0.9], bx = hand[0] + (f === 'S' ? -0.9 : h * 0.8) + w, by = L.top + 2.3;
      return { parts: [cap(hand[0], hand[1], bx, by - 1.3, 0.11), [[bx, by, 1.3], [bx, by - 0.75, 0.9]], dot(bx, by - 1.55, 0.26)], hands: { R: hand } }; },
  };
  const AIDS = {
    'walking stick': (L, f, h) => { const p = f === 'S' ? [1.3, L.hipY + 0.9] : [h * (L.sw + L.tr + 0.85), L.hipY + 0.95], d = f === 'S' ? 1 : h;
      return { stick: [[p, [p[0] + d * 0.3, 0.2], 0.2]], parts: [cap(p[0], p[1], p[0] - d * 0.55, p[1] + 0.12, 0.22)], hands: { R: p } }; },
    rollator: (L, f, h) => f === 'S' ? { ground: [cap(1.45, 3.6, 1.5, 0.45, 0.2), cap(1.5, 2.4, 2.9, 2.4, 0.32), cap(2.9, 2.4, 3.0, 0.45, 0.2), dot(1.5, 0.45, 0.45), dot(3.0, 0.45, 0.45)], hands: { L: [1.45, 3.6], R: [1.45, 3.6] } }
      : { ground: [cap(-1.5, 3.5, -1.75, 0.45, 0.22), cap(1.5, 3.5, 1.75, 0.45, 0.22), cap(-1.5, 2.3, 1.5, 2.3, 0.34), dot(-1.75, 0.45, 0.45), dot(1.75, 0.45, 0.45)], hands: { L: [-h * 1.5, 3.5], R: [h * 1.5, 3.5] } },
    'white cane': (L, f, h) => { const p = f === 'S' ? [0.9, L.hipY + 0.9] : [h * (L.sw + L.tr + 0.5), L.hipY + 0.9], d = f === 'S' ? 1 : h * 0.6; return { stick: [[p, [p[0] + d * 3.0, 0.15], 0.13]], hands: { R: p } }; },
    'guide dog': (L, f, h, st, m) => { if (f === 'S') { const hand = [1.2, L.hipY + 1.1]; return { ground: dogParts(2.5, 1, m).concat([cap(hand[0], hand[1] + st.rise, 2.3, 2.0, 0.17)]), hands: { L: hand } }; }
      const x = -h * (L.hw + 2.3), hand = [-h * (L.sw + L.tr + 0.7), L.hipY + 1.0]; return { ground: dogParts(x, 0, m).concat([cap(hand[0], hand[1] + st.rise, x, 2.2, 0.17)]), hands: { L: hand } }; },
  };

  // ---- The figure ---------------------------------------------------------
  // st: the pose. face 'S' (towards the camera), 'N', 'E', 'W'; bob (up, units); sq (squash, 1 = none);
  // lean (sideways slope); hx, hy, tilt (the head: sideways, up, degrees); x (a step to the side);
  // feet { L, R: { x, y, toe } }; arms { L, R: name or { hand, elbow } }; sit 0..1; walk; m (wag, rock, swing...).
  function parts(c, st0) {
    const st = st0 || {}, L = look(c), m = st.m || {}, face = st.face || 'S', side = face === 'E' || face === 'W', f = side ? 'S' : face === 'N' ? 'B' : 'F';
    const chair = c.aid === 'wheelchair', sit = chair ? 1 : st.sit || 0, drop = sit * (chair ? 0.5 : 1.15), sq = st.sq || 1, bob = (st.bob || 0) - drop, lean = st.lean || 0;
    const stoop = L.senior && c.aid !== 'none' ? 1 : L.senior ? 0.5 : 0;
    const T = p => [p[0] + lean * p[1], p[1] * sq + bob];                         // the body's sway, squash and bob
    const Tc = part => part.map(q => { const p = T(q); return [p[0], p[1], q[2]]; });
    const h = f === 'B' ? 1 : -1, sgn = k => (k === 'R' ? h : -h);                 // the screen side of each hand, from the front or the back
    const out = [], hem = c._.bottom.hem, coat = c._.top.hem, wide = L.hw + (c.bottom === 'skirt or dress' ? 0.75 : c.bottom === 'long dress or robe' ? 0.6 : 0);
    st.rise = bob;

    // Legs, hip to foot, and shoes. The feet stay on the ground whatever the body does.
    const feet = st.feet || {}, hipT = k => T(side ? [0, L.hipY] : [sgn(k) * 0.66 * L.hw, L.hipY]);
    ['L', 'R'].forEach(k => { const ft = feet[k] || {}, s = side ? 1 : sgn(k), hp = hipT(k), ly = max(0, ft.y || 0);
      let ax = side ? (ft.x || 0) + (k === 'L' ? -0.03 : 0.03) : s * (0.82 + (st.spread || 0)) + (ft.x || 0), ay = ly + 0.72;       // never exactly one behind the other
      if (sit && side) { const knee = [hp[0] + 1.35, hp[1] + 0.1]; ax = knee[0] + 0.15; ay = 0.72; out.push(cap(hp[0], hp[1], knee[0], knee[1], L.leg[0])); out.push(cap(knee[0], knee[1], ax, ay, L.leg[0] * 0.95, L.leg[1])); }
      else out.push(cap(hp[0], hp[1], ax, ay, L.leg[0], L.leg[1]));
      const r = L.shoe, toe = ft.toe == null ? 0.5 : ft.toe, up = ft.up || 0;
      out.push(side ? [[ax - 0.3, ly + r * 0.95, r * 0.92], [ax + 0.95, ly + r * 0.85 + up, r * 0.84]] : [[ax, ly + r, r], [ax + s * toe, ly + r * 0.92 + up, r * 0.9]]); });

    // The trunk, and whatever hangs from it: a skirt, a long coat, a poncho.
    const tr = L.tr, sy = L.shY - tr, hy = L.hipY + 0.25;
    const sd = (tr + 0.33) * (0.75 + 0.25 * L.hw / 0.95), trunk = side ? [[-0.25 - stoop * 0.15, L.shY - sd, sd], [0.2 + stoop * 0.25, L.shY - sd - 0.1, sd * 0.96], [0, hy + 0.1, sd * 1.06]] : [[-L.sw, sy, tr], [L.sw, sy, tr], [-L.hw, hy, tr * 1.04], [L.hw, hy, tr * 1.04]];
    if (L.belly) trunk.push(side ? [0.45 + L.belly * 0.6, L.hipY + 1.0, tr * 1.05] : [0, L.hipY + 0.6, tr + L.hw * 0.65]);
    out.push(Tc(trunk));
    const skirt = (z, r, flare) => { const top = L.hipY + 0.9;         // a hem at height z (metres on the other rig) as a height here
      const yy = max(0.75, L.hipY * (z / 0.7)); return Tc(side ? [[-0.2, top, tr], [0.2, top, tr], [-flare * 0.72, yy + 0.4, 0.42], [flare * 0.72, yy + 0.4, 0.42]] : [[-L.hw, top, tr], [L.hw, top, tr], [-flare, yy + 0.4, 0.42], [flare, yy + 0.4, 0.42]]); };
    if (hem && !sit) out.push(skirt(hem.z, hem.r, L.hw + (c.bottom === 'skirt or dress' ? 1.05 : 0.85)));
    if (hem && sit) out.push(Tc(side ? [[0, L.hipY + 0.6, tr], [1.5, L.hipY + 0.15, 0.75], [1.6, L.hipY - 0.9, 0.45]] : [[-L.hw - 0.5, L.hipY + 0.2, 0.8], [L.hw + 0.5, L.hipY + 0.2, 0.8], [-L.hw - 0.6, L.hipY - 0.9, 0.45], [L.hw + 0.6, L.hipY - 0.9, 0.45]]));
    if (coat && !sit) out.push(skirt(coat.z, coat.r, L.hw + 0.7));
    if (c._.top.cape) out.push(Tc(side ? [[0, L.shY - 0.5, 0.6], [-1.7, L.hipY + 0.5, 0.42], [1.7, L.hipY + 0.5, 0.42]] : [[0, L.shY - 0.4, 0.7], [-(L.sw + tr + 1.1), L.hipY + 0.6, 0.42], [L.sw + tr + 1.1, L.hipY + 0.6, 0.42]]));

    // What is carried, and the aid: they may put the hands somewhere.
    const hands = {}, elbows = {}, ground = [], sticks = [];
    [c.item !== 'nothing' && !(sit && !chair && ['pushchair', 'dog', 'suitcase', 'umbrella', 'balloon'].includes(c.item)) && !(st.bus && c.item === 'umbrella') && THINGS[c.item], c.aid !== 'none' && !(sit && !chair) && AIDS[c.aid]].forEach(fn => { if (!fn) return;
      const t = fn(L, f, h, st, m); (t.parts || []).forEach(p => out.push(Tc(p))); (t.ground || []).forEach(p => ground.push(p)); (t.stick || []).forEach(s => sticks.push(s));
      Object.assign(hands, t.hands); Object.assign(elbows, t.elbow); });

    // Arms: shoulder, perhaps an elbow, hand.
    const arms = st.arms || {};
    ['L', 'R'].forEach(k => { const s = side ? 1 : sgn(k), a = arms[k], pose = a && typeof a === 'object' ? a : armOf(a || 'hanging', L, side);
      const sh = side ? [-0.05 + stoop * 0.1, L.shY - 0.85] : [s * (L.sw + tr * 0.45), L.shY - 0.8], fix = p => side || (a && typeof a === 'object' && a.screen) ? p : [s * p[0], p[1]];
      const hand = hands[k] ? hands[k] : fix(pose.hand), elbow = hands[k] ? elbows[k] : pose.elbow && fix(pose.elbow), r0 = L.arm[0], r1 = L.arm[1], hr = max(0.56, r1 + 0.08);
      const ps = [sh].concat(elbow ? [elbow] : [], [hand]).map(T);
      if (elbow) { out.push(cap(ps[0][0], ps[0][1], ps[1][0], ps[1][1], r0, (r0 + r1) / 2)); out.push(cap(ps[1][0], ps[1][1], ps[2][0], ps[2][1], (r0 + r1) / 2, r1)); }
      else out.push(cap(ps[0][0], ps[0][1], ps[1][0], ps[1][1], r0, r1));
      const hp = ps[ps.length - 1]; out.push(dot(hp[0], hp[1], hr));
      if (pose.phone && !hands[k]) out.push(box(hp[0] - 0.42, hp[0] + 0.42, hp[1] + 0.1, hp[1] + 1.25, 0.2)); });
    sticks.forEach(s => { const a = T(s[0]); out.push(cap(a[0], a[1], s[1][0], s[1][1], s[2])); });
    ground.forEach(p => out.push(p));

    // The wheelchair under a seated figure.
    if (chair) {
      if (side) out.push(dot(-0.55, 1.75, 1.75), dot(1.95, 0.45, 0.45), cap(-1.35, 2.0, -1.5, L.shY - 0.5 - drop, 0.24), cap(-1.5, L.shY - 0.5 - drop, -2.15, L.shY - 0.4 - drop, 0.22), cap(1.0, 1.5, 1.95, 0.95, 0.2));
      else { const x = L.hw + tr + 0.85; out.push(cap(-x, 3.1, -x, 0.6, 0.45), cap(x, 3.1, x, 0.6, 0.45), cap(-x, 1.3, x, 1.3, 0.3)); } }

    // The head, and the hair on it. It turns a little on the neck.
    const k = L.headK, hc = T([side ? 0.3 + stoop * 0.35 : 0, L.headY - stoop * 0.12]), cx = hc[0] + (st.hx || 0), cy = hc[1] + (st.hy || 0), a = (st.tilt || 0) * PI / 180, ca = cos(a), sa = sin(a);
    const place = part => part.map(q => { const x = q[0] * k, y = q[1] * k + HEAD_DOWN * k; return [cx + x * ca + y * sa, cy - HEAD_DOWN * k - x * sa + y * ca, q[2] * k]; });   // about the neck
    const hx = side ? 0.94 : 1;
    out.push(place([[-0.74 * hx, 0.52, 1.76 * hx], [0.74 * hx, 0.52, 1.76 * hx], [-0.8 * hx, -0.5, 1.72 * hx], [0.8 * hx, -0.5, 1.72 * hx]]));
    (HAIR[c.head] || HAIR['short hair'])(f, L.v, L.side, m.sway || 0).forEach(p => out.push(place(p)));

    // To the screen: y down, mirrored when facing west, stepped aside.
    const mir = face === 'W' ? -1 : 1, dx = st.x || 0;
    return out.map(part => part.map(q => [(q[0] * mir + dx) * L.size, -q[1] * L.size, q[2] * L.size]));
  }

  // The two paths. opts: scale (map units per figure unit; 0.93 makes an adult about 9 map units tall), rise (the
  // height, in figure units, drawn at the anchor), line, offset, and the rest as FigureRig.trace.
  function outline(c, st, opts) { const o = opts || {}, rise = o.rise == null ? 4 : o.rise;
    return R.trace(parts(c, st).map(part => part.map(q => [q[0], q[1] + rise, q[2]])), Object.assign({ speck: 1.2 }, o)); }

  // ---- Standing, walking, sitting -------------------------------------------
  const STANCE = {
    'feet apart': () => ({}), 'feet together': () => ({ spread: -0.3 }), 'feet wide': () => ({ spread: 0.45 }),
    'weight on one leg': (v, d) => ({ lean: d * 0.035, feet: { [d > 0 ? 'L' : 'R']: { x: -d * 0.55, toe: 0.7 } } }),
    'one foot forward': (v, d) => ({ feet: { [d > 0 ? 'L' : 'R']: { x: -d * 0.2, toe: 0.55, up: -0.12 } } }),
    'toes out': () => ({ feet: { L: { toe: 0.85 }, R: { toe: 0.85 } } }), 'toes in': () => ({ spread: 0.15, feet: { L: { toe: -0.5 }, R: { toe: -0.5 } } }),
    'ankles crossed': (v, d) => ({ spread: -0.25, feet: { [d > 0 ? 'L' : 'R']: { x: d * 1.5, toe: 0.6 } } }),
  };
  // The still pose: the stance, the arms, which way they face. Most wait facing the camera, some sideways.
  function still(c) {
    const st = Object.assign({ face: 'S' }, (STANCE[c.stance] || STANCE['feet apart'])(c.v, c.side));
    const u = hash(c.seed + 41); st.face = u < 0.62 ? 'S' : u < 0.78 ? 'E' : u < 0.94 ? 'W' : 'N'; st.tilt = (hash(c.seed + 43) - 0.5) * 9;
    if (st.face !== 'S' && st.face !== 'N') { st.spread = 0; st.lean = 0; const d = c.side; st.feet = c.stance === 'feet together' ? {} : { L: { x: -0.35 }, R: { x: 0.35 } }; }
    st.arms = c.arms !== 'each' ? { L: c.arms, R: c.arms } : { L: c.armL === 'holding' ? 'hanging' : c.armL, R: c.armR === 'holding' ? 'hanging' : c.armR };
    if (c.arms === 'reading a phone') st.hy = -0.22;
    st.m = {};
    return st;
  }
  const reach = (st, k, to, e, screen) => { st.arms = Object.assign({}, st.arms, { [k]: { hand: to, elbow: null, screen: !!screen, e } }); };
  // The idle clips, by the names figure-people.js schedules. (st, u 0..1, dir, the person, their measures)
  const side = st => st.face === 'E' || st.face === 'W';
  const CLIP = {
    'look down the road': (st, u, d) => { if (u > 0.14 && u < 0.86) { st.face = d > 0 ? 'E' : 'W'; st.spread = 0; st.lean = 0; st.feet = { L: { x: -0.3 }, R: { x: 0.3 } }; st.hx = 0.25 * d * env((u - 0.14) / 0.72, 0.3); } else st.hx = 0.3 * d * (u < 0.5 ? u / 0.14 : (1 - u) / 0.14); },
    'glance about': (st, u, d) => { const a = sin(2 * PI * u) * env(u, 0.12); st.hx = (st.hx || 0) + d * 0.5 * a; st.tilt = d * 5 * a; },
    'tap the foot': (st, u, d) => { const k = d < 0 ? 'L' : 'R', b = max(0, sin(u * PI * 12)) * env(u, 0.12); st.feet = Object.assign({}, st.feet, { [k]: Object.assign({}, (st.feet || {})[k], { up: 0.45 * b }) }); },
    sneeze: (st, u) => { const a = u < 0.45 ? -0.5 * P.ease(u / 0.45) : u < 0.6 ? 1 : 1 - P.ease((u - 0.6) / 0.4); st.hy = (st.hy || 0) - 0.45 * a; st.sq = 1 - 0.06 * max(0, a) + 0.03 * max(0, -a); },
    'lean out to look': (st, u, d) => { const e = env(u, 0.25); st.lean = (st.lean || 0) + d * 0.13 * e; st.hx = d * 0.35 * e; st.tilt = d * 8 * e; },
    'step aside': (st, u, d) => { const e = env(u, 0.22), hop = abs(sin(PI * e)); st.x = d * 1.7 * e; st.bob = 0.3 * hop; },
    pace: (st, u, d, c) => { const leg = u < 0.5 ? u * 2 : (1 - u) * 2, dir = u < 0.5 ? d : -d, w = walkPose(c, (u * 6) % 1, dir > 0 ? 'E' : 'W'); Object.assign(st, w); st.x = d * 3.2 * P.ease(leg); },
    'check the watch': (st, u, d, c, L) => { const e = env(u, 0.25); st.arms = Object.assign({}, st.arms, { L: { elbow: side(st) ? [0.5, L.hipY + 1.3] : [L.sw + L.tr + 0.5, L.hipY + 1.4], hand: side(st) ? [1.4, L.shY - 1.1] : [0.5, L.shY - 1.2] } }); st.hy = -0.2 * e; st.tilt = (side(st) ? 1 : -1) * 6 * e; },
    'check the phone': (st, u, d, c, L) => { const e = env(u, 0.2); st.arms = Object.assign({}, st.arms, { R: 'holding a phone' }); st.hy = -0.2 * e; },
    'stretch and yawn': (st, u, d, c, L) => { const e = env(u, 0.3), a = { hand: side(st) ? [-0.6, L.shY + 2.2 + 1.5 * e] : [L.sw + L.tr + 0.4 + 1.0 * e, L.hipY + 0.5 + (L.top - L.hipY) * e], elbow: null };
      st.arms = { L: a, R: side(st) ? { hand: [0.6, a.hand[1]] } : a }; st.sq = 1 + 0.05 * e; st.hy = 0.15 * e; },
    'scratch the head': (st, u, d, c, L) => { const w = 0.2 * sin(u * 40); st.arms = Object.assign({}, st.arms, { R: { elbow: side(st) ? [-0.9, L.shY + 0.6] : [L.sw + L.tr + 1.0, L.shY + 0.4], hand: side(st) ? [-0.6 + w, L.headY + 1.5] : [1.7 + w, L.headY + 1.6] } }); st.tilt = -5; },
    'hail the bus': (st, u, d, c, L) => { const w = 0.45 * sin(u * 30); st.arms = Object.assign({}, st.arms, { R: { hand: side(st) ? [1.2 + w, L.top + 0.6] : [L.sw + L.tr + 1.0 + w, L.top + 0.4], elbow: null } }); st.bob = 0.12 * abs(sin(u * 15)); },
    twirl: (st, u, d, c, L) => { st.face = 'SENW'[Math.floor(u * 8) % 4]; st.spread = 0; st.feet = {}; st.arms = { L: { hand: side(st) ? [0.2, L.hipY + 0.8] : [L.sw + L.tr + 1.5, L.shY - 0.9] }, R: { hand: side(st) ? [0.2, L.hipY + 0.8] : [L.sw + L.tr + 1.5, L.shY - 0.9] } }; st.bob = 0.25 * abs(sin(u * PI * 4)); },
    'roll a little': (st, u, d) => { st.x = 1.0 * sin(PI * 2 * u) * d; },
    'rock the pushchair': (st, u) => { st.m.rock = 0.08 * sin(u * PI * 6) * env(u, 0.15); },
    'bop to the music': (st, u) => { const b = sin(u * PI * 10) * env(u, 0.15); st.tilt = 9 * b; st.bob = 0.14 * abs(b); st.sq = 1 - 0.03 * abs(b); st.lean = (st.lean || 0) + 0.03 * b; },
    'dog sniffs about': (st, u) => { const e = env(u, 0.25); st.m.dogFwd = 0.9 * e; st.m.sniff = 0.5 * e; st.m.wag = sin(u * 44) * e; },
  };
  // Waiting at time t. `play` ({ name, u, dir }) shows a given clip; false shows none.
  function stand(c, t, play) {
    const st = still(c), k = play === false ? null : play || F.clipAt(c, t);
    if (k && CLIP[k.name]) CLIP[k.name](st, k.u, k.dir || 1, c, look(c));
    return st;
  }
  // Walking, phase 0..1, towards `face`. A little bounce, feet that lift, arms that swing against the legs.
  function walkPose(c, phase, face) {
    const a = phase * 2 * PI, sw = c.swing, L = look(c), st = { face: face || 'S', walk: 1, m: { sway: sin(a - 0.9), swing: sin(a), wag: sin(a * 2) } };
    const pocket = c.gait === 'hands in pockets', lift = 0.62;
    if (c.aid === 'wheelchair') { st.m.roll = phase; st.arms = { L: { hand: st.face === 'E' || st.face === 'W' ? [-0.2 + 0.5 * sin(a), 2.6] : [L.hw + 1.1, 2.6] }, R: { hand: st.face === 'E' || st.face === 'W' ? [-0.2 + 0.5 * sin(a), 2.6] : [L.hw + 1.1, 2.6] } }; return st; }
    st.bob = 0.3 * abs(sin(a)); st.sq = 1 - 0.025 * abs(cos(a)); st.hy = -0.1 * abs(sin(a - 0.6));
    if (side(st)) { const reach = 1.5 * min(1.15, 0.6 + 0.4 * sw);
      st.feet = { L: { x: reach * cos(a), y: lift * max(0, sin(a)), up: 0.2 * max(0, cos(a)) }, R: { x: -reach * cos(a), y: lift * max(0, -sin(a)), up: 0.2 * max(0, -cos(a)) } };
      st.lean = c.gait === 'brisk' ? 0.07 : 0.035;
      const hang = k => ({ hand: [(k === 'L' ? -1 : 1) * 1.9 * min(1.2, sw) * cos(a), L.hipY + 0.75 + 0.45 * abs(cos(a))] });
      st.arms = pocket ? { L: 'hands in pockets', R: 'hands in pockets' } : { L: c.gait === 'one hand in a pocket' ? 'in a pocket' : hang('L'), R: c.gait === 'on the phone' ? 'holding a phone' : hang('R') };
    } else {
      st.feet = { L: { y: lift * max(0, sin(a)), x: 0.12 * sin(a) }, R: { y: lift * max(0, -sin(a)), x: 0.12 * sin(a) } }; st.spread = -0.08; st.lean = 0.03 * sin(a);
      const hang = k => { const s = (k === 'L' ? 1 : -1) * sin(a) * sw; return { hand: [L.sw + L.tr + 0.4 + L.out - 0.15 * abs(s), L.hipY + 0.55 + 0.42 * s] }; };
      st.arms = pocket ? { L: 'hands in pockets', R: 'hands in pockets' } : { L: c.gait === 'one hand in a pocket' ? 'in a pocket' : hang('L'), R: c.gait === 'on the phone' ? 'holding a phone' : hang('R') };
    }
    return st;
  }
  // Which way a walker faces for a step (dx, dy) on the screen.
  const facing = (dx, dy) => abs(dx) >= abs(dy) * 0.8 ? (dx >= 0 ? 'E' : 'W') : dy >= 0 ? 'S' : 'N';
  // On the bus. Seated: lower, legs tucked. Standing: one hand up on the rail, swaying with the bus.
  const SEATED = ['hanging', 'reading a phone', 'hands clasped in front', 'hanging', 'arms crossed', 'hanging'];
  function sit(c, t, face) { const st = { face: face || 'S', sit: 1, bus: 1, m: {}, spread: -0.1 }, a = SEATED[Math.floor(hash(c.seed + 21) * SEATED.length)];
    st.arms = c.taken ? {} : { L: a, R: a }; if (a === 'reading a phone') st.hy = -0.22; const k = hash(c.seed + 23);
    if (k < 0.25) { st.tilt = 6 * sin(t * 0.7 + c.seed); } else if (k < 0.4) { st.hy = -0.3 + 0.1 * sin(t * 0.9 + c.seed); st.tilt = 7; }               // looking about; dozing
    return st; }
  function ride(c, t, hand, sway, face) { if (c.aid === 'wheelchair') return { face: face || 'S', bus: 1, m: {} };
    const L = look(c), st = still(c), k = hand < 0 ? 'L' : 'R'; st.face = face || st.face; st.bus = 1; st.lean = (st.lean || 0) + 0.025 * (sway || 0); st.m = {};
    if (!c.taken.includes(k)) st.arms = Object.assign({}, st.arms, { [k]: { hand: side(st) ? [0.5, L.top + 0.5] : [L.sw + L.tr + 0.5, L.top + 0.3], elbow: null } });
    return st; }

  // ---- The same little person as a solid figure, for any camera ---------------------------------
  // The toy rig (figure-rig.js) given this style's proportions: the head nearly half the height, a wider
  // body, legs half as long, bigger hands and shoes. It takes the toy rig's poses (figure-people.js: stand,
  // walk, sit, ride). opts: heading (degrees clockwise from north), scale (output units per map unit), line
  // (the keyline, output units), elev (the camera's height in degrees; left out, the game's 78), z0.
  const SOLID = { unit: 6.3, build: { headR: 0.36, shHalf: 0.15, shR: 0.15, hipHalf: 0.11, hipR: 0.17, hand: 0.085, footR: 0.1, foot: 0.17, armR: [0.09, 0.08, 0.07], legR: [0.11, 0.10, 0.085] } };
  const squat = z => z < 0.70 ? z * 0.5 : 0.35 + (z - 0.70) * 0.85;
  function solid(c, pose, opts) {
    const o = opts || {}, h = o.heading || 0, r = h * Math.PI / 180, sh = pose.shift || [0, 0], b0 = c._.age.build || {};
    const build = Object.assign({}, b0, c._.limbs, SOLID.build, { headR: SOLID.build.headR * (b0.headR ? b0.headR / R.BUILD.headR : 1) });
    const ps = R.parts(pose, build); for (const part of ps) for (const q of part) q[2] = squat(q[2]);
    const e = (o.elev == null ? 78 : o.elev) * Math.PI / 180, s78 = Math.sin(78 * Math.PI / 180);
    return R.trace(R.project(ps, h + (pose.turn || 0), Math.cos(e) / s78, o.z0 || 0, Math.sin(e) / s78),
      { scale: SOLID.unit * (o.scale || 1) * (1 - (1 - c.size) * 0.6), line: o.line == null ? 0.9 * (o.scale || 1) : o.line, offset: [sh[0] * Math.cos(r) + sh[1] * Math.sin(r), sh[0] * Math.sin(r) - sh[1] * Math.cos(r)] });
  }

  root.FigureSprites = { look, parts, outline, solid, still, stand, walk: walkPose, facing, sit, ride, CLIP, HAIR, THINGS, AIDS, STANCE, person: F.person, label: F.label, manner: F.manner, clipAt: F.clipAt };
})(typeof window !== 'undefined' ? window : globalThis);
