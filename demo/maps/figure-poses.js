// Poses and movements for the passenger figure rig (figure-rig.js).
// A pose is a plain object the rig understands; a movement is a function of
// time (seconds) or of walk phase (0..1) that returns a pose.
(function (root) {
  'use strict';
  const R = root.FigureRig, TAU = Math.PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

  // Where hands rest when they simply hang, for blending.
  const HANG = s => [s * 0.345, 0.075, 0.68];

  // ---- Standing -------------------------------------------------------
  // A standing pose has two halves that are chosen separately: how the legs
  // stand (a stance) and what the arms do (each arm on its own, or both
  // together). figure-people.js gives every passenger one of each.

  // Stances: v => { footL, footR, pelvis }. A foot is [x, y, lift, turn-out in degrees].
  // v (0..1) is the passenger's own variation. The lopsided ones are written with the
  // weight on the right leg; mirror() turns them over.
  const STANCES = {
    'feet apart': v => ({ footL: [-0.125, 0, 0, -9 - 8 * v], footR: [0.125, 0, 0, 9 + 8 * v] }),
    'feet together': v => ({ footL: [-0.074, 0, 0, -3 - 4 * v], footR: [0.074, 0, 0, 3 + 4 * v] }),
    'weight on one leg': v => ({ pelvis: [0.035, 0], footR: [0.09, 0, 0, 5], footL: [-0.165, 0.04 + 0.05 * v, 0, -24 - 8 * v] }),   // the free foot out to the side, turned out
    'one foot forward': v => ({ footR: [0.10, -0.05, 0, 12], footL: [-0.09, 0.10 + 0.03 * v, 0, -4] }),
    'toes out': v => ({ footL: [-0.105, 0, 0, -30 - 8 * v], footR: [0.105, 0, 0, 30 + 8 * v] }),
    'toes in': v => ({ footL: [-0.125, 0, 0, 12 + 4 * v], footR: [0.125, 0, 0, -12 - 4 * v] }),
    'ankles crossed': v => ({ pelvis: [0.03, 0], footR: [0.035, 0, 0, 4], footL: [0.12, 0.07, 0, 10] }),                           // the free foot crossed in front, on its toe
    'feet wide': v => ({ footL: [-0.175, 0, 0, -14], footR: [0.175, 0, 0, 14] }),
  };
  const mirror = q => { const f = a => [-a[0], a[1], a[2], -a[3]]; return { footL: f(q.footR), footR: f(q.footL), pelvis: q.pelvis && [-q.pelvis[0], q.pelvis[1]] }; };
  const stance = (name, v, d) => { const q = STANCES[name](v); return d < 0 ? mirror(q) : q; };

  // One arm on its own: (s, v) => { hand, elbow, head, props }. s is the side (-1 left, 1 right). 'hanging' is the rig's default.
  const ARM = {
    'in a pocket': s => ({ hand: [s * 0.15, 0.07, 0.72], elbow: [s, -0.8, 0] }),                // elbow out and back
    'on the hip': s => ({ hand: [s * 0.17, 0, 0.76], elbow: [s, -0.6, 0] }),
    'holding a phone': s => ({ hand: [s * 0.08, 0.28, 0.99], elbow: [s * 0.5, -0.3, -1], head: { fwd: 0.05, drop: 0.02 }, props: [[[s * 0.08, 0.34, 1.03, 0.045, 1]]] }),
  };
  // Both arms together: v => pose fields.
  const two = (h, e) => ({ handL: [-h[0], h[1], h[2]], handR: h, elbowL: [-e[0], e[1], e[2]], elbowR: e });
  const ARMS = {
    'reading a phone': v => ({ handL: [-0.05, 0.30, 0.96], handR: [0.05, 0.30, 0.96], elbowL: [-0.5, -0.3, -1], elbowR: [0.5, -0.3, -1],
      head: { fwd: 0.06, drop: 0.03 }, slouch: 0.02, props: [[[0, 0.37, 1.0, 0.045, 1]]] }),
    'arms crossed': v => ({ handL: [0.13, 0.17, 0.97], handR: [-0.13, 0.19, 1.0], elbowL: [-1, 0.5, -0.6], elbowR: [1, 0.5, -0.6], lean: [0, -0.02] }),
    'hands in pockets': v => Object.assign(two([0.15, 0.07, 0.72], [1, -0.8, 0]), { slouch: 0.01 }),
    'hands in jacket pockets': v => two([0.10, 0.15, 0.84], [1, -0.4, -0.2]),
    'hands on hips': v => two([0.17, 0, 0.76], [1, -0.6, 0]),
    'hands behind the back': v => Object.assign(two([0.04, -0.15, 0.78], [1, -0.3, 0]), { lean: [0, -0.01] }),
    'hands clasped in front': v => two([0.03, 0.17, 0.74], [1, 0, -0.3]),
    'thumbs in the straps': v => two([0.15, 0.14, 1.04], [1, -0.3, -1]),                         // a backpack's
  };
  // Lay pose fields q over pose p: a lean adds up, head and props merge, the rest replaces.
  function put(p, q) {
    for (const k in q) { if (q[k] == null) continue;
      if (k === 'head') p.head = Object.assign({}, p.head, q.head);
      else if (k === 'props') p.props = (p.props || []).concat(q.props);
      else if (k === 'lean') p.lean = [(p.lean ? p.lean[0] : 0) + q.lean[0], (p.lean ? p.lean[1] : 0) + q.lean[1]];
      else if (k === 'slouch') p.slouch = (p.slouch || 0) + q.slouch;
      else p[k] = q[k]; }
    return p;
  }
  // Give arm s (-1 or 1) a manner of its own.
  function arm(p, name, s) {
    if (!ARM[name]) return p;
    const q = ARM[name](s), key = s < 0 ? 'L' : 'R';
    return put(p, { ['hand' + key]: q.hand, ['elbow' + key]: q.elbow, head: q.head, props: q.props });
  }

  // ---- Walking --------------------------------------------------------
  // phase 0..1 is one full stride (two steps). Feet are planted while they
  // move back and lifted while they swing forward, so distance walked per
  // phase is 4 * STRIDE and feet do not slide.
  // o: the walker's own gait. swing: how far the arms swing (1 = usual);
  // toe: how far the feet turn out, degrees; width: half the track width.
  const STRIDE = 0.17;
  function walk(phase, o) {
    o = o || {};
    const a = phase * TAU, s = Math.sin(a), c = Math.cos(a), sw = o.swing == null ? 1 : o.swing, toe = o.toe == null ? 6 : o.toe, wd = o.width || 0.10;
    const foot = (side, sn, cs) => [side * wd, STRIDE * sn, 0.08 * Math.max(0, cs), side * toe, 0];
    return { footL: foot(-1, s, c), footR: foot(1, -s, -c), kneeL: [-0.1, 1, 0.3], kneeR: [0.1, 1, 0.3],
      pelvisYaw: 6 * s, twist: -16 * s * (0.5 + 0.5 * sw), drop: 0.03 * s * s, lean: [0.02 * c, 0.035], pelvis: [0.025 * c, 0],            // a waddle: the body rocks over each foot
      // The arms swing against the legs; the one coming forward bends at the elbow, so its hand rises.
      handL: [-0.31, 0.04 - 0.20 * sw * s, 0.70 + 0.12 * sw * Math.max(0, -s)], handR: [0.31, 0.04 + 0.20 * sw * s, 0.70 + 0.12 * sw * Math.max(0, s)],
      elbowL: [-0.4, -1, -0.2], elbowR: [0.4, -1, -0.2] };
  }

  // ---- On the bus ------------------------------------------------------
  // Seated riders show head, shoulders, arms and a short lap: the seat in
  // front hides the rest. `side` is the window side (-1 left, 1 right).
  const SEAT_DROP = 0.24, SH = 0.60 + SEAT_DROP;       // hands resting on the lap
  function seatBase(extra) {
    return Object.assign({ drop: SEAT_DROP, lap: 0.20, lean: [0, -0.03],
      handL: [-0.13, 0.20, SH], handR: [0.13, 0.20, SH], elbowL: [-1, -0.5, -0.2], elbowR: [1, -0.5, -0.2] }, extra);
  }
  const SEAT = {
    sit: (t, v, side) => seatBase({ head: { yaw: Math.sin(t * 0.4 + v * 6) * 22 } }),
    phone: (t, v, side) => seatBase({ handL: [-0.05, 0.26, 0.86 + SEAT_DROP], handR: [0.05, 0.26, 0.86 + SEAT_DROP], elbowL: [-1, 0, -0.8], elbowR: [1, 0, -0.8],
      head: { fwd: 0.07, drop: 0.03 }, slouch: 0.02 }),
    // Looking out of the window, elbow on the sill.
    window: (t, v, side) => seatBase({ ['hand' + (side < 0 ? 'L' : 'R')]: [side * 0.36, 0.08, 1.0 + SEAT_DROP], ['elbow' + (side < 0 ? 'L' : 'R')]: [side, 0.3, -0.4],
      twist: side * 14, lean: [side * 0.03, -0.03], head: { yaw: side * (38 + Math.sin(t * 0.5 + v * 4) * 12), side: side * 0.03 } }),
    // Dozing: head dropped towards the window.
    doze: (t, v, side) => { const n = 0.5 + 0.5 * Math.sin(t * 0.9 + v * 5);
      return seatBase({ lean: [side * 0.06, -0.05], head: { side: side * (0.09 + 0.02 * n), fwd: 0.02, drop: 0.05 + 0.02 * n }, slouch: 0.03 }); },
    // Turned to the neighbour, talking with one hand.
    chat: (t, v, side) => { const g = Math.sin(t * 3 + v * 7) * 0.05;
      return seatBase({ twist: -side * 24, head: { yaw: -side * 30 }, ['hand' + (side < 0 ? 'R' : 'L')]: [-side * 0.22, 0.26 + g, 0.98 + SEAT_DROP + g],
        ['elbow' + (side < 0 ? 'R' : 'L')]: [-side, 0, -0.8] }); },
    crossed: (t, v, side) => seatBase({ handL: [0.13, 0.17, 0.97], handR: [-0.13, 0.19, 1.0], elbowL: [-1, 0.5, -0.6], elbowR: [1, 0.5, -0.6], head: { yaw: Math.sin(t * 0.4 + v * 6) * 18 } }),
    // Bag on the lap, arms round it.
    bag: (t, v, side) => seatBase({ lap: 0.24, handL: [-0.10, 0.30, 0.72 + SEAT_DROP], handR: [0.10, 0.30, 0.72 + SEAT_DROP],
      props: [[[-0.07, 0.20, 0.52 + SEAT_DROP + 0.12, 0.11], [0.07, 0.20, 0.52 + SEAT_DROP + 0.12, 0.11]]] }),
  };
  // Standing in the aisle, one hand up on the rail. `hand` picks the arm;
  // `sway` (-1..1) leans the body as the bus brakes or pulls away.
  function rideStand(t, v, hand, sway) {
    const s = hand < 0 ? -1 : 1, k = sway || 0, key = s < 0 ? 'L' : 'R';
    return { ['hand' + key]: [s * 0.27, 0.06 - 0.05 * k, 1.66], ['elbow' + key]: [s, -0.3, -0.6], lean: [0, 0.07 * k],
      footL: [-0.13, -0.03 * k, 0, -12], footR: [0.13, 0.03 * k, 0, 12], head: { yaw: Math.sin(t * 0.5 + v * 6) * 25 } };
  }

  function hash(i) { let x = (i + 1) * 2654435761 >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return (x >>> 0) / 4294967296; }

  root.FigurePoses = { STANCES, ARM, ARMS, stance, arm, put, SEAT, rideStand, walk, STRIDE, SEAT_DROP, HANG, hash, ease, mix3 };
})(typeof window !== 'undefined' ? window : globalThis);
