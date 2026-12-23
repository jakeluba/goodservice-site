// The passengers: who they are (figure-rig.js draws them, figure-poses.js moves them).
//
// A person is a set of independent traits: age, build, hair or headwear, a
// top, a bottom, shoes, something carried, a mobility aid, a way of standing,
// something to do with the arms, a way of walking. Each is drawn on its own
// from the passenger's seed, so any combination can occur and nothing is tied
// to anything else (no trait implies a gender). The few exceptions are things
// that do not go together: shorts under a winter coat, a hand in a pocket
// that is holding a bag.
//
// A figure is one flat fill in the destination colour, so it has no skin
// tone. Only what changes the outline can show.
(function (root) {
  'use strict';
  const R = root.FigureRig, P = root.FigurePoses, hash = P.hash;
  const box = (x0, x1, y0, y1, z0, z1, r, f) => [[x0, y0, z0, r, f], [x1, y0, z0, r, f], [x0, y1, z0, r, f], [x1, y1, z0, r, f], [x0, y0, z1, r, f], [x1, y0, z1, r, f], [x0, y1, z1, r, f], [x1, y1, z1, r, f]];
  const stick = (a, b, r, f) => [[a[0], a[1], a[2], r, f], [b[0], b[1], b[2], r, f]];
  const wheel = (x, y, z, rad, r) => { const a = []; for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6; a.push([x, y + rad * Math.cos(t), z + rad * Math.sin(t), r]); } return a; };
  // A dog at the person's side, on a lead from hand `h`: a round body, a round head with a snout, a stub of a tail.
  // m (optional) moves it: dogFwd and dogSide in metres, wag -1..1.
  const dog = (x0, h, m) => { const x = x0 + ((m && m.dogSide) || 0), f = (m && m.dogFwd) || 0, w = 0.07 * ((m && m.wag) || 0);
    return [[[x, f - 0.13, 0.30, 0.13], [x, f + 0.03, 0.30, 0.13]], [[x, f + 0.27, 0.40, 0.10], [x, f + 0.37, 0.37, 0.06]],
      stick([x, f - 0.22, 0.34], [x + w, f - 0.33, 0.40], 0.045), stick(h, [x, f + 0.14, 0.40], 0.02)]; };

  // ---- Traits ---------------------------------------------------------
  // [name, weight, value]. The weights are shares, in percent, of the passengers of a big European city's
  // buses: estimates, not survey figures, and meant to be tuned.
  // Sizes are kept close together on purpose: every passenger counts the same in the game, so none should
  // look much bigger than another. A child is told by the bigger head on a slightly smaller figure.
  const AGES = [
    ['child', 7, { size: 0.82, build: { headR: 0.255, headZ: 1.43, shHalf: 0.10 } }],
    ['teen', 9, { size: 0.93, width: 0.92 }],
    ['adult', 64, { size: 1 }],
    ['senior', 20, { size: 0.97, stoop: 1 }],
  ];
  const BUILDS = [
    ['slim', 22, { width: 0.9, girth: 0.9 }],
    ['average', 44, { width: 1, girth: 1 }],
    ['broad', 18, { width: 1.1, girth: 1.07 }],
    ['heavy', 16, { width: 1.1, girth: 1.27, belly: [0.10, 0.86, 0.17] }],
  ];
  const HEADS = [
    ['short hair', 34, {}], ['long hair', 16, { long: 1 }], ['ponytail', 9, { ponytail: 1 }], ['bob', 8, { bob: 1 }], ['bun', 5, { bun: 1 }], ['bald', 5, {}],
    ['cap', 5, { cap: 1 }], ['hood up', 4, { hood: 1 }], ['headscarf', 4, { scarf: 1 }], ['headphones', 3, { phones: 1 }], ['locs or braids', 2, { locs: 1 }],
    ['afro', 1.5, { afro: 0.185 }], ['brimmed hat', 1.5, { brim: 0.19 }], ['cycle helmet', 1, { helmet: 1 }], ['puffs', 0.5, { puffs: 1 }], ['turban', 0.5, { turban: 1 }],
  ];
  // Clothes, in three parts. Only the outline shows, so each changes a thickness, a hem or a girth: a short
  // sleeve ends at the elbow with a thinner bare forearm below it, shorts end at the knee, wide trousers
  // hide the ankle, a puffer jacket has fat arms. `arms` and `legs` are limb radii (figure-rig.js).
  const TOPS = [
    ['long sleeves', 43, {}],
    ['short sleeves', 17, { arms: [0.085, 0.08, 0.052, 0.046], hand: 0.056, cool: 1 }],
    ['loose jumper', 14.5, { girth: 1.1, arms: [0.094, 0.084, 0.072] }],
    ['puffer jacket', 12, { girth: 1.2, arms: [0.10, 0.09, 0.075], warm: 1, jacket: 1 }],
    ['long coat', 10, { hem: { z: 0.42, r: 0.18 }, girth: 1.08, arms: [0.088, 0.074, 0.06], warm: 1, jacket: 1 }],
    ['sleeveless', 3, { arms: [0.064, 0.054, 0.046], hand: 0.056, cool: 1 }],
    ['poncho', 0.5, { cape: { z: 0.74, r: 0.33 } }],
  ];
  const BOTTOMS = [
    ['trousers', 45, { pockets: 1 }],
    ['slim trousers', 22, { legs: [0.085, 0.066, 0.052], pockets: 1 }],
    ['skirt or dress', 13, { hem: { z: 0.50, r: 0.22 }, legs: [0.085, 0.06, 0.05] }],
    ['shorts', 9, { legs: [0.10, 0.094, 0.058, 0.05], pockets: 1, cool: 1 }],
    ['wide trousers', 7, { legs: [0.10, 0.10, 0.108], pockets: 1 }],
    ['long dress or robe', 4, { hem: { z: 0.16, r: 0.21 } }],
  ];
  const SHOES = [
    ['trainers', 50, {}],
    ['slim shoes', 28, { footR: 0.058, foot: 0.165 }],
    ['boots', 17, { footR: 0.08, foot: 0.15, ankle: 0.078 }],
    ['sandals', 5, { footR: 0.056, foot: 0.135, heel: 0.03, cool: 1 }],
  ];
  // Things carried. `hands` says which hands are taken, so the manner of waiting can avoid them.
  const ITEMS = [
    ['nothing', 30, { hands: '' }],
    ['shoulder bag', 22, { hands: 'R', set: p => { p.handR = [0.17, 0.10, 1.02]; p.elbowR = [1, -0.3, -1]; return [[[0.31, -0.06, 0.74, 0.09, 1], [0.31, 0.10, 0.74, 0.09, 1]]]; } }],
    ['backpack', 22, { hands: '', set: () => [[[-0.10, -0.20, 1.06, 0.105, 1], [0.10, -0.20, 1.06, 0.105, 1], [-0.095, -0.20, 0.84, 0.10, 1], [0.095, -0.20, 0.84, 0.10, 1]]] }],
    ['shopping bags', 9, { hands: 'LR', set: () => [box(-0.31, -0.25, -0.07, 0.09, 0.26, 0.46, 0.07), box(0.25, 0.31, -0.07, 0.09, 0.26, 0.46, 0.07)] }],
    ['suitcase', 3, { hands: 'R', set: (p, walking) => {
      if (walking) { p.handR = [0.27, -0.16, 0.66]; p.elbowR = [1, -0.5, 0]; return [[[0.31, -0.48, 0.10, 0.09], [0.31, -0.30, 0.10, 0.09], [0.31, -0.38, 0.46, 0.09], [0.31, -0.20, 0.46, 0.09]]]; }
      p.handR = [0.34, 0.03, 0.70]; p.elbowR = [1, -0.6, 0]; return [box(0.385, 0.385, -0.06, 0.12, 0.10, 0.46, 0.09)]; } }],
    ['coffee', 3, { hands: 'R', set: p => { p.handR = [0.13, 0.21, 1.02]; p.elbowR = [0.6, -0.3, -1]; return [[[0.13, 0.26, 1.06, 0.05, 1]]]; } }],
    ['briefcase', 2.5, { hands: 'R', set: () => [box(0.235, 0.265, -0.13, 0.15, 0.36, 0.56, 0.05)] }],
    // A pushchair, seen from above: a handle and a rounded body a little wider than the person. No wheels: they are under it.
    ['pushchair', 2.5, { hands: 'LR', set: (p, walking, m) => { const r = (m && m.rock) || 0;          // rock: pushed out and back, metres
      p.handL = [-0.15, 0.30 + r, 0.96]; p.handR = [0.15, 0.30 + r, 0.96]; p.elbowL = [-0.6, -0.3, -1]; p.elbowR = [0.6, -0.3, -1];
      return [[[-0.11, 0.12, 0.96, 0.05], [0.11, 0.12, 0.96, 0.05], [-0.11, 0.44 + r, 0.90, 0.05], [0.11, 0.44 + r, 0.90, 0.05]],
        [[-0.11, 0.52 + r, 0.64, 0.14], [0.11, 0.52 + r, 0.64, 0.14], [-0.09, 0.76 + r, 0.66, 0.16], [0.09, 0.76 + r, 0.66, 0.16]]]; } }],
    ['dog', 1.5, { hands: 'L', set: (p, walking, m) => { p.handL = [-0.31, 0.05, 0.68]; return dog(-0.46, p.handL, m); } }],
    ['parcel', 1, { hands: 'LR', set: p => { p.handL = [-0.15, 0.24, 0.94]; p.handR = [0.15, 0.24, 0.94]; p.elbowL = [-0.5, -0.3, -1]; p.elbowR = [0.5, -0.3, -1]; return [box(-0.12, 0.12, 0.24, 0.40, 0.86, 1.08, 0.08, 1)]; } }],
    ['baby in a sling', 0.5, { hands: '', set: () => [[[0, 0.20, 1.0, 0.12, 1], [0, 0.22, 1.16, 0.075, 1]]] }],
    ['skateboard', 0.4, { hands: 'L', set: p => { p.handL = [-0.27, 0.10, 0.90]; p.elbowL = [-1, -0.6, 0]; return [stick([-0.29, -0.26, 0.90], [-0.29, 0.34, 0.90], 0.06, 1)]; } }],
    ['guitar', 0.3, { hands: '', set: () => [[[-0.12, -0.21, 0.72, 0.14, 1], [0.0, -0.21, 1.0, 0.11, 1]], [[0.0, -0.21, 1.0, 0.05, 1], [0.17, -0.21, 1.62, 0.05, 1]]] }],
    ['umbrella', 0.3, { hands: 'R', set: p => { p.handR = [0.16, 0.16, 1.15]; p.elbowR = [0.6, -0.3, -1];
      const c = [[0.08, 0.08, 2.02, 0.04]]; for (let i = 0; i < 14; i++) { const t = i * Math.PI / 7; c.push([0.08 + 0.36 * Math.cos(t), 0.08 + 0.36 * Math.sin(t), 1.9, 0.03]); } return [c]; } }],
    ['balloon', 0.2, { hands: 'R', set: (p, walking, m) => { const w = 0.05 * ((m && m.wag) || 0); p.handR = [0.31, 0.05, 0.80]; p.elbowR = [1, -0.4, 0];          // it bobs as they walk
      return [stick([0.31, 0.05, 0.80], [0.42 + w, -0.04, 1.80], 0.02), [[0.42 + w, -0.04, 1.95, 0.16]]]; } }],
  ];
  // Mobility aids. Most people have none. `senior` is the share among seniors, where it differs: sticks and
  // rollators are theirs alone here. Overall about 2.4% walk with a stick, 0.7% use a wheelchair, 0.6% a rollator.
  const AIDS = [
    ['none', 99.3, { hands: '', senior: 83.15 }],
    ['walking stick', 0, { hands: 'R', stoop: 1, senior: 12, set: p => { p.handR = [0.27, 0.14, 0.80]; p.elbowR = [1, -0.5, 0]; return [stick([0.27, 0.16, 0.82], [0.30, 0.40, 0.04], 0.04)]; } }],
    ['rollator', 0, { hands: 'LR', stoop: 1, senior: 3, set: p => { p.handL = [-0.19, 0.32, 0.86]; p.handR = [0.19, 0.32, 0.86]; p.elbowL = [-0.6, -0.4, -1]; p.elbowR = [0.6, -0.4, -1];
      return [[[-0.17, 0.12, 0.86, 0.05], [0.17, 0.12, 0.86, 0.05], [-0.14, 0.46, 0.50, 0.10], [0.14, 0.46, 0.50, 0.10], [-0.14, 0.58, 0.50, 0.10], [0.14, 0.58, 0.50, 0.10]]]; } }],   // a frame with a seat: one rounded box
    ['wheelchair', 0.5, { hands: 'LR', chair: 1, senior: 1.5 }],
    ['white cane', 0.15, { hands: 'R', senior: 0.3, set: p => { p.handR = [0.20, 0.20, 0.85]; p.elbowR = [1, -0.4, -0.6]; return [stick([0.20, 0.22, 0.86], [0.08, 0.72, 0.03], 0.028)]; } }],
    ['guide dog', 0.05, { hands: 'L', set: (p, walking, m) => { p.handL = [-0.33, 0.12, 0.74]; return dog(-0.46, p.handL, m && { wag: m.wag }).concat([stick(p.handL, [-0.46, 0.02, 0.44], 0.035)]); } }],
  ];
  // How a passenger stands between the idle clips below: a stance for the legs, and something for the arms.
  // `child` and `senior` are the weights for those ages, where they differ. The poses are in figure-poses.js.
  const STANCES = [['feet apart', 30], ['weight on one leg', 26], ['feet together', 13], ['one foot forward', 12], ['toes out', 8], ['ankles crossed', 5, { senior: 0 }],
    ['feet wide', 4], ['toes in', 2, { child: 12 }]];
  const STEADY = ['feet apart', 'feet together', 'one foot forward'];             // with a stick, a frame, a pushchair or a long hem
  // Both arms together. 'each' gives each arm its own manner from ARM below.
  const ARMS = [['each', 34], ['hands in pockets', 16], ['reading a phone', 14, { child: 3, senior: 7 }], ['arms crossed', 12], ['hands clasped in front', 8],
    ['hands behind the back', 7, { child: 0, senior: 18 }], ['hands on hips', 5], ['thumbs in the straps', 0]];
  const ARM = [['hanging', 48], ['in a pocket', 28], ['holding a phone', 14, { child: 3, senior: 7 }], ['on the hip', 10]];
  // How they walk. The arms of 'arms swinging' swing more or less from person to person.
  const GAITS = [['arms swinging', 52], ['brisk', 15, { senior: 4 }], ['hands in pockets', 14], ['on the phone', 11, { child: 2, senior: 5 }], ['one hand in a pocket', 8]];
  const aged = (list, age) => list.map(e => [e[0], e[2] && e[2][age] != null ? e[2][age] : e[1]]);

  const byName = (list, name) => list.find(e => e[0] === name);
  function pick(list, u, allow) {
    const l = allow ? list.filter(e => allow(e[0])) : list, total = l.reduce((s, e) => s + e[1], 0);
    let x = u * total; for (const e of l) { x -= e[1]; if (x < 0) return e; } return l[l.length - 1];
  }
  // What an age does not sensibly have. Everything else is free.
  const CHILD_ITEMS = ['nothing', 'backpack', 'skateboard', 'dog', 'umbrella', 'balloon'], CHILD_AIDS = ['none', 'wheelchair'], NOT_TEEN = ['pushchair', 'briefcase', 'baby in a sling'];

  // A person from a seed. `fix` overrides any trait by name: { age: 'senior', head: 'turban', ... }.
  function person(seed, fix) {
    const f = fix || {}, u = i => hash(seed * 61 + i);
    const age = f.age ? byName(AGES, f.age) : pick(AGES, u(1)), kid = age[0] === 'child';
    const build = f.build ? byName(BUILDS, f.build) : pick(BUILDS, u(2), n => !(kid && n === 'heavy'));
    const head = f.head ? byName(HEADS, f.head) : pick(HEADS, u(3), n => !(kid && n === 'bald'));
    const top = f.top ? byName(TOPS, f.top) : pick(TOPS, u(4));
    // Nobody wears shorts or sandals under a winter coat.
    const season = e => !(top[2].warm && e[2].cool);
    const bottom = f.bottom ? byName(BOTTOMS, f.bottom) : pick(BOTTOMS, u(10), n => season(byName(BOTTOMS, n)));
    const shoes = f.shoes ? byName(SHOES, f.shoes) : pick(SHOES, u(11), n => season(byName(SHOES, n)));
    // Seniors more often use an aid, so they draw from their own shares.
    const aids = age[0] === 'senior' ? AIDS.map(a => [a[0], a[2].senior == null ? a[1] : a[2].senior, a[2]]) : AIDS;
    const aid = f.aid ? byName(AIDS, f.aid) : pick(aids, u(5), n => !kid || CHILD_AIDS.includes(n));
    const item = f.item ? byName(ITEMS, f.item) : pick(ITEMS, u(6), n => !(kid && !CHILD_ITEMS.includes(n)) && !(age[0] === 'teen' && NOT_TEEN.includes(n)) && ![...byName(ITEMS, n)[2].hands].some(h => aid[2].hands.includes(h)));
    const taken = item[2].hands + aid[2].hands, free = k => !taken.includes(k);
    // Legs. A stick, a frame, a pushchair or a hem to the ankles keeps the feet plain.
    const steady = aid[0] !== 'none' || item[0] === 'pushchair' || bottom[0] === 'long dress or robe';
    const stance = f.stance || pick(aged(STANCES, age[0]), u(12), n => !steady || STEADY.includes(n))[0];
    // Arms. A pocket needs trousers or a jacket; a hand that holds something keeps holding it.
    const pockets = !!(bottom[2].pockets || top[2].jacket), back = ['backpack', 'guitar'].includes(item[0]);
    let arms = 'each';
    if (free('L') && free('R')) arms = f.arms || pick(aged(ARMS, age[0]).map(e => e[0] === 'thumbs in the straps' && item[0] === 'backpack' ? [e[0], 14] : e), u(7),
      n => !(n === 'hands in pockets' && !pockets) && !(n === 'hands behind the back' && back))[0];
    if (arms === 'hands in pockets' && top[2].jacket) arms = 'hands in jacket pockets';
    const one = (k, i, no) => !free(k) ? 'holding' : f['arm' + k] || pick(aged(ARM, age[0]), u(i), n => !(n === 'in a pocket' && !pockets) && n !== no)[0];
    const armL = arms === 'each' ? one('L', 14) : arms, armR = arms === 'each' ? one('R', 15, armL === 'holding a phone' ? 'holding a phone' : '') : arms;
    const held = taken + (arms === 'reading a phone' ? 'LR' : '') + (armL === 'holding a phone' ? 'L' : '') + (armR === 'holding a phone' ? 'R' : '');
    const gait = f.gait || pick(aged(GAITS, age[0]), u(17), n => n === 'arms swinging' || n === 'brisk' ? true : n === 'hands in pockets' ? pockets && free('L') && free('R') :
      n === 'on the phone' ? free('R') : pockets && free('L'))[0];
    // The limbs' own measures: the clothes, and how far this person's arms hang from the body.
    const four = r => r.length === 4 ? r.slice() : [r[0], r[1], r[1], r[2]];
    const limbs = { handOut: 0.08 + 0.09 * u(18), handFwd: 0.05 + 0.05 * u(19) };
    if (top[2].arms) limbs.armR = top[2].arms; if (top[2].hand) limbs.hand = top[2].hand;
    limbs.legR = four(bottom[2].legs || R.BUILD.legR); if (shoes[2].ankle) limbs.legR[3] = Math.max(limbs.legR[3], shoes[2].ankle);
    ['footR', 'foot', 'heel'].forEach(k => { if (shoes[2][k]) limbs[k] = shoes[2][k]; });
    return { seed, age: age[0], build: build[0], head: head[0], top: top[0], bottom: bottom[0], shoes: shoes[0], item: item[0], aid: aid[0],
      stance, side: u(13) < 0.5 ? -1 : 1, arms, armL, armR, rideArm: f.rideArm || pick(aged(ARM, age[0]), u(16), n => !(n === 'in a pocket' && !pockets))[0], gait,
      taken, held, expecting: !!f.expecting,
      size: age[2].size * (f.size || 0.97 + 0.06 * u(8)), v: u(9), swing: (gait === 'brisk' ? 1.35 : 0.7 + 0.45 * u(21)) * (age[0] === 'senior' ? 0.75 : 1), toe: 2 + 12 * u(20), track: 0.085 + 0.03 * u(22),
      _: { age: age[2], build: build[2], head: head[2], top: top[2], bottom: bottom[2], item: item[2], aid: aid[2], limbs } };
  }
  // What the person is, in words: who, what they wear, what they have with them.
  const label = c => [c.age, c.build, c.head, c.top, c.bottom, c.shoes].concat(c.item === 'nothing' ? [] : [c.item], c.aid === 'none' ? [] : [c.aid], c.expecting ? ['expecting'] : []);
  // How they stand, in words.
  const side = k => k === 'L' ? 'left' : 'right';
  function manner(c) {
    if (c.aid === 'wheelchair') return 'seated';
    const own = k => { const a = c['arm' + k]; return a === 'holding' || a === 'hanging' ? '' : a === 'holding a phone' ? 'a phone in the ' + side(k) + ' hand' : side(k) + ' hand ' + a; };
    const a = c.arms !== 'each' ? c.arms : [own('L'), own('R')].filter(Boolean).join(', ') || (c.taken.length < 2 ? 'arms hanging' : '');
    return [c.stance].concat(a ? [a] : []).join(', ');
  }

  // Put the person's traits on a pose.
  function dress(c, pose, mode, m) {
    const t = c._, p = Object.assign({}, pose), props = (pose.props || []).slice();
    p.head = Object.assign({}, t.head, pose.head || {});
    p.width = (t.age.width || 1) * t.build.width;
    p.girth = t.build.girth * (t.top.girth || 1);
    if (c.expecting) p.belly = [0.13, 0.90, 0.17]; else if (t.build.belly) p.belly = t.build.belly;
    if (mode !== 'seat') { const hems = [t.top.hem, t.bottom.hem].filter(Boolean); if (hems.length) p.hem = hems; if (t.top.cape) p.cape = t.top.cape; }
    if ((t.age.stoop || t.aid.stoop) && mode !== 'seat') {
      p.lean = [(p.lean || [0, 0])[0], (p.lean || [0, 0])[1] + 0.07]; p.slouch = (p.slouch || 0) + 0.04; p.head.fwd = (p.head.fwd || 0) + 0.05;
    }
    if (mode !== 'seat') { [t.item, t.aid].forEach(x => { if (x.set) props.push(...x.set(p, mode === 'walk', m)); }); }
    else if (['shoulder bag', 'backpack', 'shopping bags', 'parcel', 'briefcase'].includes(c.item)) {        // on the bus: on the lap
      p.lap = 0.24; p.handL = [-0.10, 0.30, 0.72 + P.SEAT_DROP]; p.handR = [0.10, 0.30, 0.72 + P.SEAT_DROP];
      props.push([[-0.07, 0.20, 0.64 + P.SEAT_DROP, 0.11], [0.07, 0.20, 0.64 + P.SEAT_DROP, 0.11]]);
    } else if (c.item === 'baby in a sling') props.push(...t.item.set(p).map(h => h.map(q => [q[0], q[1], q[2] - P.SEAT_DROP, q[3], q[4]])));
    p.props = props;
    return p;
  }
  // In a wheelchair: seated, hands on the rims. `roll` (0..1) is the push stroke.
  function chair(c, t, roll) {
    const a = (roll == null ? 0.25 : roll) * Math.PI * 2, hy = -0.02 + 0.13 * Math.sin(a), hz = 0.60 + 0.03 * Math.cos(a) + P.SEAT_DROP;
    return { drop: P.SEAT_DROP, lean: [0, -0.02], footL: [-0.10, 0.34, 0.10, 0], footR: [0.10, 0.34, 0.10, 0], kneeL: [-0.05, 0.4, 1], kneeR: [0.05, 0.4, 1],
      handL: [-0.27, hy, hz], handR: [0.27, hy, hz], elbowL: [-1, -0.6, 0], elbowR: [1, -0.6, 0], head: { yaw: Math.sin(t * 0.4 + c.v * 6) * 22 },
      props: [wheel(-0.28, -0.04, 0.27, 0.25, 0.05), wheel(0.28, -0.04, 0.27, 0.25, 0.05),                       // the figure between two wheels, on a round seat
        [[-0.11, -0.12, 0.44, 0.15], [0.11, -0.12, 0.44, 0.15], [-0.10, 0.14, 0.44, 0.14], [0.10, 0.14, 0.44, 0.14]]] };
  }

  // ---- Idle clips ---------------------------------------------------------
  // A waiting passenger holds a still pose (their manner) and now and then
  // plays one short clip. From nearly overhead only some movements show:
  // turning, stepping, an arm or an elbow reaching out of the shape, and the
  // thing they have with them moving. So the clips are those.
  // [name, weight in the draw, seconds, hands it needs, play(pose, u, dir, m)]
  // u runs 0..1 through the clip, dir is -1 or 1, m carries movement for the item.
  const env = (u, a) => P.ease(Math.max(0, Math.min(1, u / a, (1 - u) / a)));          // in, hold, out
  const reach = (p, key, to, e, elbow) => { p['hand' + key] = P.mix3(p['hand' + key] || P.HANG(key === 'L' ? -1 : 1), to, e); if (e > 0.05) p['elbow' + key] = elbow; };
  const widen = (p, w) => { const l = (p.footL || [-0.1, 0, 0, -8]).slice(), r = (p.footR || [0.1, 0, 0, 8]).slice(); l[0] -= w; r[0] += w; p.footL = l; p.footR = r; };
  function pace(p, u) {                    // two steps away, turn round, two steps back, turn round
    const D = 0.38, leg = u < 0.3 ? u / 0.3 : u >= 0.5 && u < 0.8 ? (u - 0.5) / 0.3 : -1;
    p.shift = [0, u < 0.3 ? D * leg : u < 0.5 ? D : u < 0.8 ? D * (1 - leg) : 0];
    p.turn = u < 0.3 ? 0 : u < 0.5 ? 180 * P.ease((u - 0.3) / 0.2) : u < 0.8 ? 180 : 180 + 180 * P.ease((u - 0.8) / 0.2);
    if (leg >= 0) { const k = P.walk(D * leg / (4 * P.STRIDE)); ['footL', 'footR', 'kneeL', 'kneeR', 'pelvisYaw', 'twist'].forEach(f => { p[f] = k[f]; }); }
  }
  const CLIPS = [
    ['look down the road', 16, 2.6, '', (p, u, d, m) => { const e = env(u, 0.3); p.turn = d * (m.small ? 20 : 45) * e; p.head = Object.assign({}, p.head, { yaw: d * 25 * e }); }],
    ['glance about', 16, 2.4, '', (p, u, d) => { p.head = Object.assign({}, p.head, { yaw: d * 60 * Math.sin(Math.PI * 2 * u) * env(u, 0.12) }); }],            // only the head turns
    ['tap the foot', 8, 2.4, '', (p, u, d) => { const k = d < 0 ? 'footL' : 'footR', f = (p[k] || [d * 0.115, 0, 0, d * 12]).slice(), b = Math.max(0, Math.sin(u * Math.PI * 12)) * env(u, 0.12);
      f[1] += 0.03 * b; f[3] = (f[3] || 0) + d * 28 * b; p[k] = f; }],
    ['sneeze', 3, 1.5, '', (p, u) => { const a = u < 0.45 ? -0.4 * P.ease(u / 0.45) : u < 0.6 ? 1 : 1 - P.ease((u - 0.6) / 0.4), f = Math.max(0, a);
      p.head = Object.assign({}, p.head, { fwd: 0.10 * a }); p.lean = [0, 0.08 * a]; p.shift = [0, -0.04 * f]; widen(p, 0.03 * f); }],
    ['lean out to look', 8, 3.0, 'L', (p, u) => { const e = env(u, 0.25); p.turn = -35 * e; reach(p, 'L', [-0.04, 0.19, 1.42], e, [-1, 0.3, -0.2]); p.lean = [0, 0.07 * e]; }],
    ['step aside', 10, 3.2, '', (p, u, d) => { const e = env(u, 0.22); p.shift = [d * 0.26 * e, 0]; widen(p, Math.sin(Math.PI * e) * 0.09); }],
    ['pace', 9, 4.6, '', pace],
    ['check the watch', 8, 2.2, 'L', (p, u) => reach(p, 'L', [0.02, 0.25, 1.02], env(u, 0.25), [-1, 0.2, -0.6])],
    ['check the phone', 8, 3.0, 'R', (p, u) => { const e = env(u, 0.2); reach(p, 'R', [0.07, 0.29, 1.0], e, [1, 0, -0.8]); p.head = Object.assign({}, p.head, { fwd: 0.06 * e }); }],
    ['stretch and yawn', 5, 2.8, 'LR', (p, u) => { const e = env(u, 0.3); reach(p, 'L', [-0.44, -0.04, 1.36], e, [-1, -0.3, 0.6]); reach(p, 'R', [0.44, -0.04, 1.36], e, [1, -0.3, 0.6]); }],
    ['scratch the head', 7, 1.8, 'R', (p, u) => reach(p, 'R', [0.10, -0.03, 1.5], env(u, 0.3), [1, -0.4, 0.3])],
    // Played on a cue or for some people only, never drawn from the general list (weight 0):
    ['hail the bus', 0, 2.4, 'R', (p, u) => { const e = env(u, 0.2); reach(p, 'R', [0.32 + 0.07 * Math.sin(u * 30), 0.38, 1.20], e, [1, 0.2, -0.6]); p.twist = 8 * e; }],
    // Key poses for the mood moves (figure-moods.js), held at u = 1:
    ['foot out', 0, 1, '', (p, u, d) => { const k = d < 0 ? 'footL' : 'footR', f = (p[k] || [d * 0.115, 0, 0, d * 12]).slice(); f[1] += 0.24 * u; f[2] = (f[2] || 0) + 0.05 * u; f[3] = (f[3] || 0) + d * 20 * u; p[k] = f; }],
    ['arms up', 0, 1, 'LR', (p, u) => { reach(p, 'L', [-0.46, 0.10, 1.50], u, [-1, -0.2, 0.4]); reach(p, 'R', [0.46, 0.10, 1.50], u, [1, -0.2, 0.4]); }],
    ['hands on hips', 0, 1, 'LR', (p, u) => { reach(p, 'L', [-0.17, 0, 0.76], u, [-1, -0.6, 0]); reach(p, 'R', [0.17, 0, 0.76], u, [1, -0.6, 0]); }],
    ['hand out', 0, 1, '', (p, u, d) => reach(p, d < 0 ? 'L' : 'R', [d * 0.52, 0.20, 1.02], u, [d, -0.4, 0.1])],
    ['twirl', 0, 1.8, 'LR', (p, u) => { const e = env(u, 0.2); p.turn = 360 * P.ease(u); reach(p, 'L', [-0.42, 0.02, 1.05], e, [-1, 0, 0.2]); reach(p, 'R', [0.42, 0.02, 1.05], e, [1, 0, 0.2]); }],
    ['roll a little', 0, 3.0, '', (p, u, d) => { p.shift = [0, 0.16 * Math.sin(Math.PI * 2 * u)]; p.turn = d * 22 * env(u, 0.3); }],
    ['rock the pushchair', 0, 3.0, '', (p, u, d, m) => { m.rock = 0.08 * Math.sin(u * Math.PI * 6) * env(u, 0.15); }],
    ['bop to the music', 0, 3.2, '', (p, u) => { const b = Math.sin(u * Math.PI * 10) * env(u, 0.15);                 // headphones
      p.head = Object.assign({}, p.head, { side: 0.035 * b, yaw: 10 * b }); p.twist = (p.twist || 0) + 8 * b; p.pelvis = [-0.02 * b, 0]; }],
    ['dog sniffs about', 0, 3.4, '', (p, u, d, m) => { const e = env(u, 0.25); m.dogFwd = 0.26 * e; m.dogSide = -0.10 * Math.sin(u * Math.PI * 2); m.wag = Math.sin(u * 44) * e; }],
  ];
  // The clips this person can play, with their weights. 'still' is no clip.
  function clipsFor(c) {
    if (c.aid === 'wheelchair') return [['still', 35], ['roll a little', 25], ['look down the road', 20], ['glance about', 20]];
    const onTheSpot = c.aid !== 'none' || ['pushchair', 'suitcase', 'umbrella'].includes(c.item);
    const l = CLIPS.filter(k => k[1] > 0 && ![...k[3]].some(h => c.held.includes(h)) && !(onTheSpot && ['pace', 'step aside', 'tap the foot'].includes(k[0]))).map(k => [k[0], k[1]]);
    if (c.head === 'headphones') l.push(['bop to the music', 45]);
    l.push(['still', 30]);
    if (c.age === 'child' && !onTheSpot && !c.held) l.push(['twirl', 25]);
    if (c.item === 'pushchair') l.push(['rock the pushchair', 40]);
    if (c.item === 'dog') l.push(['dog sniffs about', 40]);
    return l;
  }
  // The clip a person is in at time t (seconds), or null while they stand still. Time is cut into
  // slots of 5 to 9 s, each passenger's own length and offset; a slot holds at most one clip.
  function clipAt(c, t) {
    const L = 5 + 4 * hash(c.seed + 31), tl = t + hash(c.seed + 17) * 50, n = Math.floor(tl / L);
    const name = pick(clipsFor(c), hash(c.seed * 13 + n * 7 + 3))[0]; if (name === 'still') return null;
    const dur = Math.min(byName(CLIPS, name)[2], L - 0.3), u = (tl - n * L - hash(c.seed + n * 11 + 5) * (L - dur)) / dur;
    return u < 0 || u > 1 ? null : { name, u, dir: hash(c.seed + n * 3 + 1) < 0.5 ? -1 : 1 };
  }
  // The still pose a passenger holds: their stance and what their arms do.
  function still(c) {
    const p = P.stance(c.stance, c.v, c.side);
    p.twist = (c.v - 0.5) * 8;
    if (P.ARMS[c.arms]) P.put(p, P.ARMS[c.arms](c.v)); else { P.arm(p, c.armL, -1); P.arm(p, c.armR, 1); }
    return p;
  }
  // Waiting at time t. `play` ({ name, u, dir }) shows a given clip instead of the person's own schedule; false shows none.
  function stand(c, t, play) {
    const k = play === false ? null : play || clipAt(c, t), m = { small: c.aid !== 'none' || c.item === 'pushchair' };
    const p = c.aid === 'wheelchair' ? chair(c, 0, k && k.name === 'roll a little' ? (k.u * 2) % 1 : null) : still(c);
    if (k) byName(CLIPS, k.name)[4](p, k.u, k.dir || 1, m);
    return dress(c, p, 'stand', m);
  }
  // Walking: everyone's own gait. Hands that carry something are placed by the thing (dress).
  function walk(c, phase) {
    if (c.aid === 'wheelchair') return dress(c, chair(c, phase * 6, phase), 'walk', {});
    const p = P.walk(phase, { swing: c.swing, toe: c.toe, width: c.track });
    if (c.gait === 'hands in pockets') P.put(p, P.ARMS[c._.top.jacket ? 'hands in jacket pockets' : 'hands in pockets'](c.v));
    else if (c.gait === 'one hand in a pocket') P.arm(p, 'in a pocket', -1);
    else if (c.gait === 'on the phone') P.arm(p, 'holding a phone', 1);
    return dress(c, p, 'walk', { wag: Math.sin(phase * Math.PI * 4) });
  }
  const SEATS = ['sit', 'phone', 'window', 'doze', 'sit', 'window', 'crossed', 'chat', 'sit'];
  const sit = (c, t, side) => dress(c, c.aid === 'wheelchair' ? chair(c, t) : P.SEAT[SEATS[Math.floor(hash(c.seed + 21) * SEATS.length)]](t + c.seed, c.v, side), 'seat');
  // Standing on the bus: one hand on the rail, the other doing what this person does with a free hand.
  function ride(c, t, hand, sway) {
    if (c.aid === 'wheelchair') return dress(c, chair(c, t), 'ride');
    const p = P.rideStand(t + c.seed, c.v, hand, sway), o = hand < 0 ? 1 : -1;
    if (!c.taken.includes(o < 0 ? 'L' : 'R')) P.arm(p, c.rideArm, o);
    return dress(c, p, 'ride');
  }
  // Big things that need the standing space on a bus, not a seat.
  const needsSpace = c => c.aid === 'wheelchair' || c.aid === 'rollator' || ['pushchair', 'suitcase', 'dog', 'guitar'].includes(c.item) || c.aid === 'guide dog';
  // The outline path. opts as FigureRig.path; scale is map units per metre before the person's own size.
  // A clip can turn the person (pose.turn, degrees) and move them off their spot (pose.shift, metres right and forward).
  const rigOpts = (c, pose, opts) => { const h = opts.heading || 0, r = h * Math.PI / 180, s = pose.shift || [0, 0];
    return Object.assign({}, opts, { heading: h + (pose.turn || 0), offset: [s[0] * Math.cos(r) + s[1] * Math.sin(r), s[0] * Math.sin(r) - s[1] * Math.cos(r)], scale: opts.scale * c.size,
      build: Object.assign({}, c._.age.build || {}, c._.limbs) }); };
  const path = (c, pose, opts) => R.path(pose, rigOpts(c, pose, opts));
  // { fill, line }: the figure and, grown by the keyline (opts.line, output units), the dark shape drawn under it.
  const outline = (c, pose, opts) => R.outline(pose, rigOpts(c, pose, opts));

  root.FigurePeople = { AGES, BUILDS, HEADS, TOPS, BOTTOMS, SHOES, ITEMS, AIDS, STANCES, ARMS, ARM, GAITS, CLIPS, person, label, manner, stand, walk, sit, ride, clipAt, clipsFor, needsSpace, path, outline };
})(typeof window !== 'undefined' ? window : globalThis);
