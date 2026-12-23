// Passenger figure rig (prototype for docs/REALISTIC_PASSENGERS_PROPOSAL.md).
//
// A small 3D toy figure made of sphere-swept parts: a big round head (the old
// passenger dot), a small body, tapered arms ending in mitten hands, tapered
// legs ending in shoes, and whatever is worn or carried. A pose places
// its joints; the rig projects them through the realistic view's camera and
// returns the outline of the whole figure, and the same outline swollen by
// the keyline. The second filled dark under the first gives one flat fill and
// one keyline round the whole silhouette.
//
// Body frame, metres: x = to the figure's right, y = forward, z = up.
// Camera (docs/prop-perspective.md): plan-oblique, looking north from the
// south at 78 degrees. Ground distances are unscaled; a height h shows as
// h * K straight up the screen, K = cos 78 / sin 78 = 0.2126.
(function (root) {
  'use strict';
  const K_TRUE = Math.cos(78 * Math.PI / 180) / Math.sin(78 * Math.PI / 180);
  const rad = d => d * Math.PI / 180;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const yaw = (p, deg, about) => {           // turn p about a vertical axis through `about`
    const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)), o = about || [0, 0, 0];
    const x = p[0] - o[0], y = p[1] - o[1];
    return [o[0] + x * c + y * s, o[1] - x * s + y * c, p[2]];
  };
  // Two-bone IK: the middle joint between a and target c, bent towards `pole`.
  function ik(a, c, l1, l2, pole) {
    let d = sub(c, a), dist = len(d);
    const reach = l1 + l2 - 1e-3;
    if (dist > reach) { d = mul(d, reach / dist); c = add(a, d); dist = reach; }
    if (dist < 1e-4) return { mid: add(a, [0, 0, -l1]), end: c };
    const dir = mul(d, 1 / dist);
    const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    let p = sub(pole, mul(dir, dot(pole, dir)));
    const pl = len(p); p = pl > 1e-6 ? mul(p, 1 / pl) : [0, 0, 0];
    return { mid: add(add(a, mul(dir, x)), mul(p, h)), end: c };
  }

  // Proportions: a toy, not a person. Seen from nearly overhead a real head
  // hides inside the shoulders, so the head is the biggest shape. The arms
  // and legs are real limbs in small: they taper from shoulder to wrist and
  // from hip to ankle, a hand is a mitten that carries on from the forearm,
  // and a foot is a shoe with a heel and a longer toe. The arms hang a little
  // out and forward, so they show past the head from above.
  const BUILD = {
    headR: 0.23, headZ: 1.41, headFwd: 0.03,
    shHalf: 0.11, shZ: 1.10, shR: 0.125,           // body: shoulders
    hipHalf: 0.08, hipZ: 0.70, hipR: 0.15,         // body: hips
    shJoint: 0.22, armU: 0.235, armL: 0.215, armR: [0.08, 0.066, 0.054],       // radius at shoulder, elbow, wrist
    hand: 0.064, handLen: 0.08, handOut: 0.125, handFwd: 0.075,                // where a free hand hangs: out and forward of the shoulder
    hipJoint: 0.10, legU: 0.33, legL: 0.31, legR: [0.095, 0.08, 0.06],         // radius at hip, knee, ankle
    ankleZ: 0.08, foot: 0.155, heel: 0.04, footR: 0.07, footFwd: 0.03,
  };
  // A limb's radii: [root, joint, end], or [root, above the joint, below it, end] where a short sleeve or
  // a pair of shorts ends at the joint and the bare limb below is thinner.
  const four = r => r.length === 4 ? r : [r[0], r[1], r[1], r[2]];
  const HEAD0 = 0.16;                              // hair and headwear below are sized for a head this big, then scaled

  // Build the figure's parts for a pose. Each part is a list of spheres
  // [x, y, z, r] whose swept hull is the part.
  function parts(pose, build) {
    const B = Object.assign({}, BUILD, build || {}), P = pose || {};
    const W = P.width || 1;                         // build variation: broader or slimmer
    const out = [];
    const pel = [(P.pelvis && P.pelvis[0]) || 0, (P.pelvis && P.pelvis[1]) || 0, 0];
    const drop = P.drop || 0;                       // whole upper body lower (walk bob, slouch, sitting)
    const pelYaw = P.pelvisYaw || 0, twist = P.twist || 0;
    const lean = P.lean || [0, 0];                  // shoulders ahead of / beside the hips
    const hipC = [pel[0], pel[1], B.hipZ - drop];
    const shC = [pel[0] + lean[0], pel[1] + lean[1], B.shZ - drop - (P.slouch || 0)];
    const hipPt = s => yaw([hipC[0] + s * B.hipHalf * W, hipC[1], hipC[2]], pelYaw, hipC);
    const shPt = s => yaw([shC[0] + s * B.shHalf * W, shC[1], shC[2]], pelYaw + twist, shC);
    const G = P.girth || 1, torso = [[...shPt(-1), B.shR * G], [...shPt(1), B.shR * G], [...hipPt(-1), B.hipR * G], [...hipPt(1), B.hipR * G]];
    // A belly (a paunch, or expecting): [forward, height, radius].
    if (P.belly) torso.push([...yaw([hipC[0], hipC[1] + P.belly[0], P.belly[1] - drop], pelYaw, hipC), P.belly[2]]);
    out.push(torso);
    // Clothes that change the outline. A hem is a skirt, dress, robe or long
    // coat: a cone from the hips down to a ring {z, r} (a list for a coat over a skirt). A cape hangs from the
    // shoulders the same way (poncho, rain cape).
    const ring = (c, z, rad, turn) => { const a = []; for (let i = 0; i < 14; i++) { const t = i * Math.PI / 7; a.push([...yaw([c[0] + rad * Math.cos(t), c[1] + rad * Math.sin(t), z], turn, c), 0.045]); } return a; };
    (P.hem ? [].concat(P.hem) : []).forEach(h => out.push([[...hipPt(-1), B.hipR * G], [...hipPt(1), B.hipR * G]].concat(ring(hipC, Math.max(0.1, h.z - drop), h.r, pelYaw))));
    if (P.cape) out.push([[shC[0], shC[1], shC[2] + 0.05, 0.12]].concat(ring(shC, P.cape.z - drop, P.cape.r, pelYaw + twist)));

    // Head: rides on the shoulders, a little forward; yaw turns its features.
    const H = P.head || {};
    const headYaw = pelYaw + twist + (H.yaw || 0);
    let hc = [shC[0] + (H.side || 0), shC[1] + B.headFwd + (H.fwd || 0), B.headZ - drop - (P.slouch || 0) - (H.drop || 0)];
    hc = yaw(hc, pelYaw + twist, shC);
    out.push([[...hc, B.headR]]);
    const hs = B.headR / HEAD0, hp = (x, y, z) => yaw([hc[0] + x * hs, hc[1] + y * hs, hc[2] + z * hs], headYaw, hc);
    const hf = list => out.push(list.map(q => [...hp(q[0], q[1], q[2]), q[3] * hs]));
    if (H.cap) hf([[-0.05, 0.13, 0.03, 0.065], [0.05, 0.13, 0.03, 0.065], [0, 0.21, 0.02, 0.06]]);
    if (H.ponytail) hf([[0, -0.11, -0.04, 0.07], [0, -0.23, -0.10, 0.055]]);
    if (H.bun) hf([[0, -0.15, 0.07, 0.075]]);
    if (H.brim) hf([[0, -0.03, 0.08, H.brim]]);                                                         // worn a little back
    if (H.bob) hf([[-0.07, -0.03, -0.06, 0.125], [0.07, -0.03, -0.06, 0.125]]);
    if (H.afro) hf([[0, -0.02, 0.05, H.afro]]);                                                      // a round, full head of hair
    if (H.puffs) { hf([[-0.15, -0.04, 0.08, 0.085]]); hf([[0.15, -0.04, 0.08, 0.085]]); }            // two puffs or bunches
    if (H.locs) hf([[-0.10, -0.06, 0, 0.10], [0.10, -0.06, 0, 0.10], [-0.11, -0.13, -0.20, 0.065], [0.11, -0.13, -0.20, 0.065]]);   // locs or braids to the shoulders
    if (H.long) hf([[0, -0.07, 0, 0.13], [-0.06, -0.14, -0.26, 0.07], [0.06, -0.14, -0.26, 0.07]]);  // long hair down the back
    if (H.scarf) hf([[0, -0.01, 0.01, 0.172], [-0.10, -0.05, -0.20, 0.085], [0.10, -0.05, -0.20, 0.085]]);   // headscarf draped to the shoulders
    if (H.turban) hf([[0, -0.02, 0.06, 0.18], [0, 0.09, 0.10, 0.10]]);                               // wrapped, fuller at the front
    if (H.hood) hf([[0, -0.03, 0.01, 0.175], [0, -0.17, 0.02, 0.06]]);                               // hood up, peaked at the back
    if (H.helmet) hf([[0, 0.07, 0.05, 0.13], [0, -0.11, 0.05, 0.115]]);                              // cycle helmet, long front to back
    if (H.phones) { hf([[-0.165, 0, 0, 0.05]]); hf([[0.165, 0, 0, 0.05]]); }                         // headphones

    // Arms. A hand target (body frame) or the default hang, slightly out.
    [-1, 1].forEach(s => {
      const key = s < 0 ? 'L' : 'R', sh = yaw([shC[0] + s * B.shJoint * W, shC[1], shC[2]], pelYaw + twist, shC);
      let hand = P['hand' + key];
      if (!hand) hand = yaw([shC[0] + s * (B.shJoint * W + B.handOut), shC[1] + B.handFwd, shC[2] - 0.42], pelYaw + twist, shC);
      else hand = yaw([pel[0] + hand[0], pel[1] + hand[1], hand[2] - drop], pelYaw + twist, shC);
      let pole = P['elbow' + key] || [s * 0.25, -1, 0];
      pole = yaw(pole, pelYaw + twist);
      const a = ik(sh, hand, B.armU, B.armL, pole);
      const ar = four(B.armR);
      out.push([[...sh, ar[0]], [...a.mid, ar[1]]]);
      out.push([[...a.mid, ar[2]], [...a.end, ar[3]]]);
      // The hand carries on from the forearm: a mitten a little wider than the wrist.
      const fd = sub(a.end, a.mid), fl = len(fd) || 1;
      out.push([[...a.end, B.hand * 0.9], [...add(a.end, mul(fd, B.handLen / fl)), B.hand]]);
    });

    // Legs. A foot target [x, y, z, yaw] or the default stance. A seated
    // rider (pose.lap) shows only the thighs: the seat in front hides the rest.
    [-1, 1].forEach(s => {
      const key = s < 0 ? 'L' : 'R', hip = yaw([hipC[0] + s * B.hipJoint * W, hipC[1], hipC[2] - 0.02], pelYaw, hipC), lr = four(B.legR);
      if (P.lap != null) {
        if (P.lap > 0) out.push([[...hip, lr[0]], [...yaw([hip[0] + s * 0.015, hip[1] + P.lap, hip[2] + 0.02], pelYaw, hip), lr[0] * 0.95]]);
        return;
      }
      const f = P['foot' + key] || [s * 0.115, 0, 0, s * 12];
      const ankle = [f[0], f[1] + B.footFwd, (f[2] || 0) + B.ankleZ];
      const pole = P['knee' + key] || [s * 0.15, 1, 0.1];
      const l = ik(hip, ankle, B.legU, B.legL, pole);
      out.push([[...hip, lr[0]], [...l.mid, lr[1]]]);
      out.push([[...l.mid, lr[2]], [...l.end, lr[3]]]);
      const fy = pelYaw + (f[3] || 0), toe = yaw([l.end[0], l.end[1] + B.foot, l.end[2] - 0.015 + (f[4] || 0)], fy, l.end);
      const heel = yaw([l.end[0], l.end[1] - B.heel, l.end[2] - 0.015], fy, l.end);
      out.push([[...heel, B.footR * 0.88], [...toe, B.footR]]);                                 // shoe: heel to toe
    });

    // Carried things: hulls given in the body frame.
    (P.props || []).forEach(pr => out.push(pr.map(q => [...yaw([pel[0] + q[0], pel[1] + q[1], q[2]], pelYaw + (q[4] ? twist : 0), [pel[0], pel[1], 0]), q[3]])));
    return out;
  }

  // Project parts to the screen. heading: degrees clockwise from north (up).
  // k: screen rise per metre of height. z0: the height drawn at the anchor.
  // depth: how much of the figure's own north-south extent shows (1 = as the ground).
  function project(ps, heading, k, z0, depth) {
    const c = Math.cos(rad(heading)), s = Math.sin(rad(heading));
    k = k == null ? K_TRUE : k; z0 = z0 || 0; depth = depth == null ? 1 : depth;
    return ps.map(part => part.map(q => [q[0] * c + q[1] * s, (q[0] * s - q[1] * c) * depth - (q[2] - z0) * k, q[3]]));
  }

  // Convex hull of circles, as a polygon. A point is [x, y, dx, dy]: where it is, and the direction out of
  // its circle. n: points per circle; left out, each circle gets as few as keep its polygon within `tol` of
  // the true curve (in the circles' units; by default a twentieth of a map unit at the game's size, a sixth
  // of a screen pixel at full zoom).
  const TOL = 0.05 / 8.5;
  function hull(circles, n, tol) {
    const fine = Math.PI / Math.sqrt(2 * (tol || TOL)), samples = r => n || Math.max(6, Math.min(48, Math.ceil(fine * Math.sqrt(r))));
    if (circles.length <= 2 && !(n < 3)) {
      // One circle, or two (a limb): in each direction, the point of whichever circle reaches further that way.
      const a = circles[0], b = circles[1] || a, m = samples(Math.max(a[2], b[2])), out = [], ex = b[0] - a[0], ey = b[1] - a[1], er = b[2] - a[2];
      for (let i = 0; i < m; i++) { const t = 2 * Math.PI * i / m, c = Math.cos(t), s = Math.sin(t), q = ex * c + ey * s + er > 0 ? b : a; out.push([q[0] + q[2] * c, q[1] + q[2] * s, c, s]); }
      return out;
    }
    const pts = [];
    circles.forEach(q => { const m = samples(q[2]); for (let i = 0; i < m; i++) { const a = 2 * Math.PI * i / m, c = Math.cos(a), s = Math.sin(a); pts.push([q[0] + q[2] * c, q[1] + q[2] * s, c, s]); } });
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    lo.pop(); up.pop();
    return lo.concat(up);
  }

  // The outline of several convex polygons taken together (all wound the same way, as hull() winds them):
  // the loop round the whole shape, and one round each hole in it. Every edge is cut where it enters another
  // polygon and the part inside is thrown away; what is left is the boundary of the whole, and its pieces are
  // joined end to end into loops. Where two polygons share an edge, the later one keeps it. Returns null if
  // the pieces do not join up; the caller then draws the polygons as they are, which fills the same shape.
  const EPS = 1e-7, JOIN2 = 1e-3 * 1e-3, SPECK = 1e-4;       // metres: the tie-break, how near two ends must be to join, and the area of a loop too small to keep
  function union(polys0, speck) {
    // Two parts in the same place (a walker's legs as they pass each other, seen from the side) count once.
    const same = (a, b) => { if (a.length !== b.length) return false; for (let k = 0; k < a.length; k++) if (Math.abs(a[k][0] - b[k][0]) > 1e-6 || Math.abs(a[k][1] - b[k][1]) > 1e-6) return false; return true; };
    const polys = polys0.filter((p, i) => { for (let j = 0; j < i; j++) if (same(polys0[j], p)) return false; return true; });
    // Everything in flat arrays: polygon i's corners are X, Y[at[i] .. at[i + 1]), each with the inward normal of the edge that leaves it.
    const n = polys.length, at = new Int32Array(n + 1); for (let i = 0; i < n; i++) at[i + 1] = at[i] + polys[i].length;
    const T = at[n], X = new Float64Array(T), Y = new Float64Array(T), NX = new Float64Array(T), NY = new Float64Array(T), box = new Float64Array(4 * n);
    for (let i = 0; i < n; i++) { const p = polys[i], a0 = at[i], len = p.length; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = 0; k < len; k++) { const x = p[k][0], y = p[k][1]; X[a0 + k] = x; Y[a0 + k] = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      for (let k = 0; k < len; k++) { const b = k + 1 < len ? k + 1 : 0, dx = X[a0 + b] - X[a0 + k], dy = Y[a0 + b] - Y[a0 + k], l = Math.sqrt(dx * dx + dy * dy);
        if (l > 1e-12) { NX[a0 + k] = -dy / l; NY[a0 + k] = dx / l; } }                   // a zero normal marks an edge with no length
      box[4 * i] = x0; box[4 * i + 1] = y0; box[4 * i + 2] = x1; box[4 * i + 3] = y1; }
    // The pieces left, four numbers each (ax, ay, bx, by), a polygon's pieces together and in order.
    const fr = [], cut = [], from = [], out = new Int32Array(n), near = new Int32Array(n);
    for (let i = 0; i < n; i++) { const a0 = at[i], a1 = at[i + 1], bx0 = box[4 * i], by0 = box[4 * i + 1], bx1 = box[4 * i + 2], by1 = box[4 * i + 3]; from.push(fr.length >> 2);
      let nn = 0; for (let j = 0; j < n; j++) if (j !== i && bx1 >= box[4 * j] && bx0 <= box[4 * j + 2] && by1 >= box[4 * j + 1] && by0 <= box[4 * j + 3]) { near[nn++] = j; out[j] = at[j]; }
      for (let k = a0; k < a1; k++) { if (!NX[k] && !NY[k]) continue;
        const kb = k + 1 < a1 ? k + 1 : a0, ax = X[k], ay = Y[k], bx = X[kb], by = Y[kb], dx = bx - ax, dy = by - ay;
        const ex0 = dx < 0 ? bx : ax, ex1 = dx < 0 ? ax : bx, ey0 = dy < 0 ? by : ay, ey1 = dy < 0 ? ay : by;
        let nc = 0;
        for (let u = 0; u < nn; u++) { const j = near[u]; if (ex1 < box[4 * j] || ex0 > box[4 * j + 2] || ey1 < box[4 * j + 1] || ey0 > box[4 * j + 3]) continue;
          // The stretch of A-B inside polygon j: j a hair bigger if it comes first, a hair smaller if later.
          // Start with the side of j that the edge before this one was wholly outside: it mostly rules this one out too.
          const j0 = at[j], j1 = at[j + 1], s = j < i ? -EPS : EPS; let t0 = 0, t1 = 1;
          for (let c = j1 - j0, e = out[j]; c > 0; c--, e = e + 1 < j1 ? e + 1 : j0) { const nx = NX[e], ny = NY[e]; if (!nx && !ny) continue;
            const sa = nx * (ax - X[e]) + ny * (ay - Y[e]) - s, sb = sa + nx * dx + ny * dy;         // how far inside this side of j the two ends are
            if (sa < 0) { if (sb < 0) { t1 = -1; out[j] = e; break; } const t = sa / (sa - sb); if (t > t0) t0 = t; }
            else if (sb < 0) { const t = sa / (sa - sb); if (t < t1) t1 = t; } else continue;
            if (t0 >= t1) { out[j] = e; break; } }
          if (t0 < t1) { if (t0 <= 0 && t1 >= 1) { nc = -1; if (u) { near[u] = near[0]; near[0] = j; } break; }                 // wholly inside j, as the next edge probably is: try j first
            cut[2 * nc] = t0; cut[2 * nc + 1] = t1; nc++; } }
        if (nc < 0) continue;
        if (!nc) { fr.push(ax, ay, bx, by); continue; }
        // What is left of A-B outside every stretch.
        for (let t = 0; t < 1;) { let lo = 1, w = -1; for (let c = 0; c < nc; c++) if (cut[2 * c + 1] > t && cut[2 * c] < lo) { lo = cut[2 * c]; w = c; }       // the next stretch that ends past t
          if (lo - t > 1e-9) fr.push(t ? ax + dx * t : ax, t ? ay + dy * t : ay, lo < 1 ? ax + dx * lo : bx, lo < 1 ? ay + dy * lo : by);
          if (w < 0) break;
          t = cut[2 * w + 1]; } } }
    // Join the pieces end to start. Along a polygon a piece mostly carries on into the next one, at a corner
    // they share exactly; a run of those ends where the polygon goes under another, and carries on with the
    // run that starts nearest there.
    const m = fr.length >> 2, next = new Int32Array(m).fill(-1), led = new Uint8Array(m); from.push(m);
    for (let i = 0; i < n; i++) for (let a = from[i], b = from[i + 1], c = a; c < b; c++) { const d = c + 1 < b ? c + 1 : a;
      if (d !== c && fr[4 * c + 2] === fr[4 * d] && fr[4 * c + 3] === fr[4 * d + 1]) { next[c] = d; led[d] = 1; } }
    const starts = []; for (let c = 0; c < m; c++) if (!led[c]) starts.push(c);
    for (let c = 0; c < m; c++) { if (next[c] >= 0) continue;
      const x = fr[4 * c + 2], y = fr[4 * c + 3]; let best = JOIN2, at = -1;
      for (let u = 0; u < starts.length; u++) { const d = starts[u]; if (d < 0) continue; const ux = fr[4 * d] - x, uy = fr[4 * d + 1] - y, d2 = ux * ux + uy * uy; if (d2 < best) { best = d2; at = u; } }
      if (at < 0) return null;
      next[c] = starts[at]; starts[at] = -1; }
    const loops = [];
    for (let c0 = 0; c0 < m; c0++) { if (led[c0] === 2) continue;
      const loop = []; let area = 0;
      for (let c = c0; led[c] !== 2; c = next[c]) { led[c] = 2; const d = next[c]; area += fr[4 * c] * fr[4 * d + 1] - fr[4 * d] * fr[4 * c + 1]; loop.push([fr[4 * c], fr[4 * c + 1]]); }
      if (Math.abs(area) / 2 > (speck || SPECK)) loops.push(loop); }
    return loops;
  }
  // Drop the corners of a polygon that point inwards, in place. A swollen hull has one wherever two of its
  // circles met the hull at the same spot: their points move apart in different directions.
  function convex(p) {
    for (let again = true; again && p.length > 3;) { again = false;
      for (let i = 0; i < p.length && p.length > 3; i++) { const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
        if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) { p.splice(i, 1); i--; again = true; } } }
    return p;
  }

  // The figure as two paths, { fill, line }. `fill` is the outline of all the parts taken together: one loop
  // round the figure (and one round any hole, such as inside an arm held on the hip). `line` is the same shape
  // swollen by the keyline's width (o.line, output units): filled dark and drawn under `fill`, it is the
  // figure's keyline. That is the same picture as a round-joined stroke, because a part is a hull of circles
  // and its stroke is the hull of bigger circles. One plain outline costs far less to draw than the parts laid
  // over each other, and those less than a stroke (measure-cost.cjs). scale: output units per metre.
  // o.merge === false leaves the parts as they are, one loop each (the same picture, dearer to draw).
  function outline(pose, opts) { const o = opts || {}; return trace(project(parts(pose, o.build), o.heading || 0, o.k, o.z0, o.depth), o); }
  // The same two paths for any parts given as circles on the screen, [x, y, r] in metres (y down).
  // o.speck: loops smaller than this area are left out (a sliver of a hole between two parts would show as a dark mark).
  function trace(circleParts, opts) {
    const o = opts || {}, sc = o.scale || 1, off = o.offset || [0, 0], dg = o.digits == null ? 2 : o.digits, g = (o.line == null ? 0.9 : o.line) / sc;     // offset: metres on screen
    const hulls = circleParts.map(part => hull(part, o.detail, (o.tol || 0.05) / sc));
    const grown = g ? hulls.map(h => convex(h.map(p => [p[0] + g * p[2], p[1] + g * p[3]]))) : null;
    let pts = 0;
    const str = (polys, at) => { let d = ''; for (const h of polys) { pts += h.length; d += 'M' + h.map(p => ((p[at] + off[0]) * sc).toFixed(dg) + ' ' + ((p[at + 1] + off[1]) * sc).toFixed(dg)).join('L') + 'Z'; } return d; };
    const whole = o.merge === false ? [null, null] : [union(hulls, o.speck), grown && union(grown, o.speck)];
    return { fill: str(whole[0] || hulls, 0), line: g ? str(whole[1] || grown, 0) : '', merged: !!(whole[0] && (!g || whole[1])), points: pts };
  }
  // The figure's own shape alone.
  const path = (pose, opts) => outline(pose, Object.assign({}, opts, { line: 0 })).fill;

  root.FigureRig = { K_TRUE, BUILD, parts, project, hull, union, path, outline, trace, ik, yaw, lerp, lerp3 };
})(typeof window !== 'undefined' ? window : globalThis);
