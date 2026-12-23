// The three moods of a waiting crowd, the moves that go with each, and the moves that go with its voice,
// for the little people in the game's camera (docs/REALISTIC_PASSENGERS_PROPOSAL.md, "Moods and their moves").
//
// The moods are the sound's (maps/game-audio.js, "The crowds"): happy, worried, annoyed (the sound's code
// says "irritated"). A stop's crowd has one mood, from the same number the sound uses: restlessness
// r = u^2 / (1 + u^2), u the longest wait at the stop over that passenger's headway. Happy at 0, worried at
// 0.5 (one headway), annoyed towards 1 (0.9 at three). As in the sound, only happy and annoyed crowds talk;
// the worried middle is silence, and the moves change over as smoothly as the talk does.
//
// The voice and the moves are linked: the sound says each phrase it is about to play at a stop, and two of
// the passengers there act it, one speaking and one listening. See "The voice" below.
//
// Made to be cheap. A move never works an outline out while it plays. It is
//   - at most two key poses besides the still one, each an outline built once for the person and kept, and
//   - a track: which key shows at each moment, and how the finished shape is slid, turned, lifted and squashed.
// Seen from nearly overhead, turning a person on the spot is turning their outline, so most of what a
// waiting passenger does (look about, sway, pace, hop, turn to a neighbour, nod) needs no new outline at
// all. A track is meant to be read about 12 times a second, each passenger on their own beat; between moves
// a passenger is still and costs nothing.
// A key pose is kept only where it shows from above: an arm flung out, a foot put forward. A hand brought to
// the face or the chest (a phone, a watch) is hidden under the head, so no move is built on one.
(function (root) {
  'use strict';
  const F = root.FigurePeople, S = root.FigureSprites, P = root.FigurePoses, hash = P.hash, TAU = Math.PI * 2;
  const env = (u, a) => P.ease(Math.max(0, Math.min(1, u / a, (1 - u) / a)));         // in, hold, out
  const beat = (u, n) => Math.sin(u * TAU * n);                                         // n swings
  const hops = (u, n) => Math.abs(Math.sin(u * Math.PI * n));                           // n hops
  const hold = (u, a, b) => u > a && u < b;

  // ---- The sound's own numbers ----------------------------------------------------------------------
  // Copied from maps/game-audio.js; in the game they are read from it, not kept twice.
  const TALK_W = 0.28, PAUSE_S = [[1, 3], [0.4, 1.4]], SILENCE_S = 2, AHEAD_S = 0.3, MIN_TALKERS = 2, UNSERVED_WAIT_MIN = 10;
  const VOICES = ['happy', 'annoyed'];                                                  // the two that talk
  const restless = u => u > 0 ? u * u / (1 + u * u) : 0;
  // The chance that a happy / an annoyed phrase is said: every phrase at the mood's own end, 4% halfway.
  const talkChance = r => [r, 1 - r].map(d => Math.exp(-Math.pow(d / TALK_W, 2)));
  // A stop's restlessness from what the game knows, in minutes (display state only; nothing feeds back).
  //   longest  the longest wait at the stop      headway  of the bus that passenger waits for
  //   served   false if no bus calls at the stop
  const moodOf = s => restless(s.served === false ? s.longest / UNSERVED_WAIT_MIN : s.longest / Math.max(0.5, s.headway || 3));
  // A passenger's own restlessness: from their own wait, but never more than one mood (half the scale) behind
  // their stop's, which is the longest waiter's (owner, 2026-12-20: "allow 1 mood step difference between
  // passengers on a stop"). So nobody is happy at an annoyed stop, and a newcomer at a worried one may be.
  const MOOD_STEP = 0.5;
  const ownMood = (stop, own) => Math.max(Math.min(own, stop), stop - MOOD_STEP);
  const moodName = r => r < 0.25 ? 'happy' : r > 0.75 ? 'annoyed' : 'worried';

  // Key poses: a clip of figure-people.js frozen at one moment. 'still' is the passenger's own standing pose.
  const KEYS = {
    'foot out': ['foot out', 1], 'arms up': ['arms up', 1], hips: ['hands on hips', 1], 'hand out': ['hand out', 1],
    'hail a': ['hail the bus', 0.4712], 'hail b': ['hail the bus', 0.576],
    'pram out': ['rock the pushchair', 0.4167], 'pram in': ['rock the pushchair', 0.25], 'dog out': ['dog sniffs about', 0.3], 'dog back': ['dog sniffs about', 0.7],
  };
  const SIDED = { 'foot out': 1, 'hand out': 1, 'dog out': 1, 'dog back': 1 };          // keys that differ by side

  // A move: [name, weight, seconds, what it needs, track(u, d, secs)]. u runs 0..1, d is -1 or 1 (the side).
  // Needs: L, R = that hand free; h = either hand free; f = feet free to step; t = room to travel.
  // The track returns
  //   k   the key pose to show (left out: still)
  //   x, y  slide to the passenger's right / forwards, map units
  //   up  lift straight up the screen, map units (a hop)
  //   r   turn, degrees clockwise
  //   sx, sy  squash, about the feet
  const M = (name, w, secs, needs, track) => ({ name, w, secs, needs, track });
  const shake = M('shake the head', 18, 1.6, '', (u, d, s) => ({ r: 15 * beat(u, (s || 1.6) * 2.5) * env(u, 0.15) }));
  const hop = M('hop', 0, 1.6, 'f', u => { const h = hops(u, 3) * env(u, 0.08); return { up: 1.1 * h, sx: 1.05 - 0.1 * h, sy: 0.94 + 0.14 * h }; });
  const perk = M('perk up', 0, 1.6, '', u => { const e = env(u, 0.25); return { y: 0.5 * e, sy: 1 + 0.06 * e }; });
  // still: the weight of doing nothing in a slot. split: moves to a slot (annoyed people fidget twice as often).
  // bus: what they do when their bus pulls in, the first that fits the person.
  const MOODS = {
    // Their buses come often enough. Loose and easy; the pair that talks chats and laughs.
    happy: { still: 45, moves: [
      M('look about', 28, 2.8, '', (u, d) => ({ r: 32 * d * beat(u, 1) * env(u, 0.1) })),
      M('shift the weight', 22, 2.2, '', (u, d) => { const e = env(u, 0.3); return { x: 0.6 * d * e, r: 8 * d * e }; }),
      M('rock on the heels', 18, 2.4, '', u => ({ y: 0.45 * beat(u, 2) * env(u, 0.15) })),
      M('sway', 20, 4.0, '', u => { const b = beat(u, 1.5) * env(u, 0.2); return { r: 11 * b, x: 0.5 * b }; }),
      M('little dance', 8, 1.6, 'f', u => { const e = env(u, 0.15); return { r: 12 * beat(u, 5) * e, up: 0.3 * hops(u, 5) * e }; }),
    ], bus: [M('hail the bus', 0, 2.4, 'R', u => ({ k: hold(u, 0.1, 0.9) ? (beat(u, 5) > 0 ? 'hail a' : 'hail b') : null })), hop, perk] },
    // The longest wait is about one headway. Nobody talks. Quiet moves, and the road gets looked at a lot.
    worried: { still: 25, moves: [
      M('look down the road', 28, 2.8, '', (u, d) => { const e = env(u, 0.25); return { r: 50 * d * e, y: 0.8 * e }; }),
      M('crane the neck', 20, 1.8, '', (u, d) => ({ y: 0.9 * Math.max(0, beat(u, 2)) * env(u, 0.1), r: 14 * d * env(u, 0.2) })),
      M('glance behind', 16, 2.0, '', (u, d) => ({ r: 75 * d * env(u, 0.22) })),
      M('step to the kerb and back', 14, 3.4, 'ft', (u, d) => { const e = env(u, 0.28); return { y: 1.5 * e, r: 38 * d * env(u, 0.4), k: e > 0.04 && e < 0.96 ? 'foot out' : null }; }),
      M('sigh', 12, 2.6, '', u => { const e = u < 0.35 ? P.ease(u / 0.35) : 1 - P.ease((u - 0.35) / 0.65), out = u > 0.35 ? env(u, 0.2) : 0; return { sx: 1 + 0.07 * e - 0.03 * (1 - e) * out, sy: 1 + 0.07 * e - 0.05 * out }; }),
    ], bus: [hop, perk] },
    // The longest wait is two to three headways and more. Sharp, heavy moves; the pair that talks grumbles.
    annoyed: { still: 25, split: 2, moves: [
      M('tap the foot', 24, 2.2, 'f', u => ({ k: hold(u, 0.06, 0.94) && beat(u, 7) > 0 ? 'foot out' : null })),
      M('stamp', 20, 1.8, 'f', u => { const v = (u * 2) % 1, down = v > 0.55 ? Math.max(0, 1 - (v - 0.55) / 0.3) : 0; return { k: v < 0.55 ? 'foot out' : null, up: v < 0.55 ? 0.5 * Math.sin(v / 0.55 * Math.PI) : 0, sx: 1 + 0.11 * down, sy: 1 - 0.10 * down }; }),
      M('hands on hips', 20, 3.0, 'LR', (u, d) => ({ k: hold(u, 0.1, 0.9) ? 'hips' : null, r: -55 * d * env(u, 0.25) })),
      M('pace', 18, 3.2, 'ft', (u, d) => ({ x: 3.0 * d * beat(u, 1), r: 30 * d * Math.cos(u * TAU) * env(u, 0.08), k: beat(u, 7) > 0 ? 'foot out' : null })),
      shake,
    ], bus: [M('at last', 0, 2.0, 'LR', u => ({ k: hold(u, 0.15, 0.75) ? 'arms up' : null, up: 0.6 * env(u, 0.25), y: 0.8 * env(u, 0.3) })), perk] },
    // On the bus (not a mood). Rare, and never a new outline.
    riding: { still: 110, moves: [
      M('look out', 40, 3.0, '', (u, d) => ({ r: 28 * d * env(u, 0.25) })),
      M('nod off', 25, 4.0, '', (u, d) => ({ x: 0.22 * d * (u < 0.85 ? P.ease(u / 0.85) : 1 - (u - 0.85) / 0.15) })),
      M('sway', 35, 3.0, '', u => ({ x: 0.2 * beat(u, 1.5) * env(u, 0.2) })),
    ] },
  };
  // What some passengers add to every waiting mood.
  const OWN = [
    [c => c.head === 'headphones', M('bop to the music', 45, 3.2, '', u => { const b = beat(u, 5) * env(u, 0.15); return { r: 7 * b, x: 0.15 * b }; })],
    [c => c.item === 'pushchair', M('rock the pushchair', 40, 3.0, '', u => ({ k: hold(u, 0.05, 0.95) ? (beat(u, 3) > 0 ? 'pram out' : 'pram in') : null }))],
    [c => c.item === 'dog', M('dog sniffs about', 40, 3.4, '', u => ({ k: hold(u, 0.1, 0.9) ? (u < 0.5 ? 'dog out' : 'dog back') : null }))],
  ];

  // The side of a free hand (0: none), and whether a move suits a person.
  const handSide = c => !c.held.includes('R') ? 1 : !c.held.includes('L') ? -1 : 0;
  function fits(c) {
    const spot = c.aid !== 'none' || ['pushchair', 'suitcase', 'umbrella'].includes(c.item), wheels = c.aid === 'wheelchair';
    return m => ![...m.needs].some(n => n === 'f' ? wheels || spot : n === 't' ? spot : n === 'h' ? !handSide(c) : c.held.includes(n));
  }
  // The moves this passenger can make in a mood (worked out once for each person and kept).
  const lists = new WeakMap();
  const listFor = (c, id, make) => { let o = lists.get(c); if (!o) lists.set(c, o = {}); return o[id] || (o[id] = make()); };
  function movesFor(c, mood) {
    return listFor(c, mood, () => { const l = MOODS[mood].moves.filter(fits(c));
      if (mood !== 'riding') OWN.forEach(([has, m]) => { if (has(c)) l.push(m); });
      l.total = l.reduce((a, m) => a + m.w, MOODS[mood].still); return l; });
  }
  // Whose moves a passenger draws from in slot n, at restlessness r: happy with the chance that a happy phrase
  // is said, annoyed with the chance of an annoyed one, worried the rest: the sound's own blend.
  function moodFor(c, r, n) {
    const p = talkChance(r), x = hash(c.seed * 5 + n * 19 + 7);
    return x < p[0] ? 'happy' : x > 1 - p[1] ? 'annoyed' : 'worried';
  }
  // The move a passenger is in at time t (seconds), or null while they are still. `mood` is a name, or a
  // stop's restlessness. Time is cut into slots, each passenger's own length (5 to 8 s) and offset; a slot
  // holds at most one move (two half-slots when annoyed). In the game the mood is read as a slot starts.
  function moveAt(c, mood, t) {
    const L0 = 5 + 3 * hash(c.seed + 31), tl = t + hash(c.seed + 17) * 50, n0 = Math.floor(tl / L0);
    const name = typeof mood === 'number' ? moodFor(c, mood, n0) : mood, Md = MOODS[name], k = Md.split || 1;
    const L = L0 / k, j = Math.floor((tl - n0 * L0) / L), n = n0 * 4 + j, start = n0 * L0 + j * L;
    const list = movesFor(c, name), total = list.total;
    let pick = hash(c.seed * 13 + n * 7 + 3) * total, m = null;
    for (const q of list) { pick -= q.w; if (pick < 0) { m = q; break; } }
    if (!m) return null;
    const dur = Math.min(m.secs, L - 0.2), u = (tl - start - hash(c.seed + n * 11 + 5) * (L - dur)) / dur;
    return u < 0 || u > 1 ? null : { move: m, mood: name, u, d: hash(c.seed + n * 3 + 1) < 0.5 ? -1 : 1 };
  }
  // What to show at time t: null (still), or { name, k, d, x, y, up, r, sx, sy }.
  function at(c, mood, t) {
    const a = moveAt(c, mood, t); if (!a) return null;
    return Object.assign({ name: a.move.name, d: a.d }, a.move.track(a.u, a.d, a.move.secs));
  }
  // When their bus pulls in: one short move, `since` seconds ago, by the mood they were in.
  const busMove = (c, mood) => MOODS[mood].bus.find(fits(c));
  function busAt(c, mood, since) {
    const m = busMove(c, mood), u = since / m.secs;
    return u < 0 || u > 1 ? null : Object.assign({ name: m.name, d: 1 }, m.track(u, 1, m.secs));
  }

  // ---- The voice ---------------------------------------------------------------------------------------
  // The sound puts a stop's talk together phrase by phrase, a third of a second ahead (recTalk in
  // game-audio.js). It tells the figures each phrase as it schedules it: { mood: 0 happy / 1 annoyed, from,
  // until } in seconds. Two passengers at the stop are its talkers (the sound's takes are two people talking,
  // and a stop needs MIN_TALKERS to talk at all). For each phrase one of them speaks and the other listens;
  // between phrases they stay turned to each other for as long as the sound's longest pause. Everything a
  // talker does is a track, with at most one kept pose (a hand out, or the arms up), so a talking pair costs
  // what any two moving passengers cost.
  const TALK = [
    { say: [M('chat', 55, 0, '', (u, d, s) => ({ y: 0.34 * Math.max(0, beat(u, s * 1.5)) * env(u, 0.15), r: 6 * beat(u, s * 0.75) * env(u, 0.15) })),
            M('chat, a hand out', 45, 0, 'h', (u, d, s) => ({ k: hold(u, 0.15, 0.8) ? 'hand out' : null, y: 0.25 * Math.max(0, beat(u, s * 1.5)) * env(u, 0.15), r: 7 * d * beat(u, s * 0.75) * env(u, 0.15) }))],
      hear: [M('nod along', 55, 0, '', (u, d, s) => { const b = Math.max(0, beat(u, s * 1.2)) * env(u, 0.15); return { y: 0.2 * b, sy: 1 - 0.06 * b }; }),
             M('laugh', 45, 0, '', u => { const v = (u - 0.4) / 0.6; if (v < 0) return {}; const h = hops(v, 4) * env(v, 0.15); return { up: 0.4 * h, sx: 1 + 0.05 * h, sy: 1 - 0.04 * h }; })] },
    { say: [M('grumble', 55, 0, '', (u, d, s) => { const j = Math.sqrt(Math.max(0, beat(u, s * 2.5))) * env(u, 0.1); return { y: 0.6 * j, sx: 1 + 0.05 * j, sy: 1 + 0.05 * j }; }),
            M('grumble, arms up', 45, 0, 'LR', (u, d, s) => ({ k: hold(u, 0.2, 0.72) ? 'arms up' : null, up: 0.5 * env(u, 0.25), r: 7 * beat(u, s * 2) * env(u, 0.2) }))],
      hear: [shake,
             M('huff', 22, 0, '', (u, d, s) => { const b = Math.max(0, beat(u, s * 1)) * env(u, 0.1); return { sx: 1 + 0.09 * b, sy: 1 + 0.09 * b }; })] },
  ];
  const TURN_IN = 0.35, TURN_HOLD = 3.2, TURN_OUT = 0.6;                                // s; the hold is the sound's longest pause and a bit
  const phraseAt = (phrases, t) => phrases.find(p => t >= p.from && t < p.until) || null;
  // How far the talkers are turned to each other at t: 0..1. Held through a pause, so a pause costs nothing.
  function facing(phrases, t) {
    let f = 0;
    for (const p of phrases) { const v = t < p.from ? 0 : t < p.until ? Math.min(1, (t - p.from) / TURN_IN) : t < p.until + TURN_HOLD ? 1 : 1 - (t - p.until - TURN_HOLD) / TURN_OUT; if (v > f) f = v; }
    return P.ease(Math.max(0, Math.min(1, f)));
  }
  // What talker `me` (0 or 1) shows at t, or null when the talk has gone quiet (then at() takes over).
  // `turn` is how far round their partner stands, degrees clockwise (at most about 60).
  function talkAt(c, me, phrases, t, turn) {
    const f = facing(phrases, t); if (!(f > 0)) return null;
    const ph = phraseAt(phrases, t), a = { name: 'turned to talk' };
    if (ph) {
      const role = ph.who === me ? 'say' : 'hear', list = listFor(c, role + ph.mood, () => { const l = TALK[ph.mood][role].filter(fits(c)); l.total = l.reduce((s, m) => s + m.w, 0); return l; }), total = list.total, secs = ph.until - ph.from;
      let pick = hash(c.seed * 7 + Math.floor(ph.from * 10) + 2) * total, m = list[0];
      for (const q of list) { pick -= q.w; if (pick < 0) { m = q; break; } }
      const d = m.needs === 'h' ? handSide(c) : hash(c.seed + Math.floor(ph.from * 10)) < 0.5 ? -1 : 1;
      Object.assign(a, m.track((t - ph.from) / secs, d, secs), { name: m.name, d });
    }
    a.r = (a.r || 0) + turn * f;
    return a;
  }
  // A stand-in for the sound, for a stop it does not voice (sound off, too far to hear, or more stops than
  // voices) and for these mockups: the same decisions as recTalk, with phrase lengths like the hummed takes'.
  const PHRASE_S = [[2.0, 2.4], [1.65, 1.9]];
  function talker(seed) {
    let a = (seed * 2654435761) >>> 0;
    const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    return { rnd, phrases: [], layers: [0, 1].map(() => ({ next: rnd(), onUntil: 0 })) };
  }
  // Decides what is said until AHEAD_S after t, at restlessness r, with n people at the stop.
  function talkStep(tk, r, t, n) {
    if (n != null && n < MIN_TALKERS) return tk;
    const p = talkChance(r), rnd = tk.rnd;
    tk.layers.forEach((L, i) => {
      while (L.next < t + AHEAD_S) {
        const at = Math.max(L.next, t), pr = PAUSE_S[i], pause = pr[0] + rnd() * (pr[1] - pr[0]), other = tk.layers[1 - i];
        if (other.onUntil > at) { L.next = other.onUntil + pause; continue; }
        if (!(rnd() < p[i])) { L.next = at + SILENCE_S + pause; continue; }
        const len = PHRASE_S[i][0] + rnd() * (PHRASE_S[i][1] - PHRASE_S[i][0]);
        said(tk, { mood: i, from: at, until: at + len }, rnd());
        L.onUntil = at + len; L.next = at + len + pause;
      }
    });
    return tk;
  }
  // Takes a phrase the sound (or the stand-in) has scheduled: decides who speaks it, usually the other one.
  function said(tk, ph, x) {
    const last = tk.phrases[tk.phrases.length - 1];
    ph.who = last ? (x < 0.75 ? 1 - last.who : last.who) : x < 0.5 ? 0 : 1;
    tk.phrases.push(ph); if (tk.phrases.length > 4) tk.phrases.shift();
    return ph;
  }

  // Walking. The eight walk frames are kept as before and follow the distance walked; a small bounce is
  // added to the finished shape. phase 0..1 is one stride (two steps).
  const stride = phase => ({ up: 0.18 * Math.abs(Math.sin(phase * TAU)) });

  // ---- Drawing ------------------------------------------------------------------------------------
  // A key pose's outline, built once and kept. `built` counts the outlines worked out.
  const kept = new Map(), stats = { built: 0, ms: 0 };
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  function pose(c, k, d) {
    if (!k) return F.stand(c, 0, false);
    const p = F.stand(c, 0, { name: KEYS[k][0], u: KEYS[k][1], dir: d || 1 }); delete p.turn; delete p.shift; return p;
  }
  const keptId = (c, k, d, heading, scale) => c.seed + '|' + (k || '') + '|' + (k && SIDED[k] ? d : 0) + '|' + heading + '|' + scale;
  const has = (c, k, d, heading, scale) => kept.has(keptId(c, k, d, heading, scale));       // already built?
  function outline(c, k, d, heading, scale) {
    const id = keptId(c, k, d, heading, scale);
    let q = kept.get(id);
    if (!q) { const t0 = now(); q = S.solid(c, pose(c, k, d), { heading, scale }); stats.built++; stats.ms += now() - t0; kept.set(id, q); }
    return q;
  }
  // The SVG transform for a track value `a` (from at(), talkAt(), busAt() or stride()), for a figure facing
  // `heading`, `z` output units per map unit. Turns are about a point between the feet and the head, so both stay near.
  const PIVOT = 0.75;
  function transform(a, heading, z) {
    if (!a) return '';
    const h = heading * Math.PI / 180, x = a.x || 0, y = a.y || 0, X = (x * Math.cos(h) + y * Math.sin(h)) * z, Y = (x * Math.sin(h) - y * Math.cos(h) - (a.up || 0)) * z;
    let t = X || Y ? 'translate(' + X.toFixed(2) + ' ' + Y.toFixed(2) + ')' : '';
    if (a.r) t += ' rotate(' + a.r.toFixed(1) + ' 0 ' + (-PIVOT * z).toFixed(2) + ')';
    if (a.sx || a.sy) t += ' scale(' + (a.sx || 1).toFixed(3) + ' ' + (a.sy || 1).toFixed(3) + ')';
    return t;
  }

  root.FigureMoods = { MOODS, OWN, TALK, KEYS, VOICES, restless, talkChance, moodOf, ownMood, MOOD_STEP, moodName, moodFor, movesFor, moveAt, at, busMove, busAt,
    talker, talkStep, said, phraseAt, facing, talkAt, stride, pose, outline, has, transform, kept, stats, PIVOT };
})(typeof window !== 'undefined' ? window : globalThis);
