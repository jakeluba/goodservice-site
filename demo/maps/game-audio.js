/* Sound (RELEASE_PLAN.md M0 #7; M2 "drive the sounds from game events ...
   synthesise the tones in Web Audio": no assets, so no licences to record).
   Warm, cheap-synth colour; optimistic when the network works, and a second
   way to read it when it does not (owner, 2026-12-09, after the Mini
   Motorways audio interview: "calm and pleasant when everything's working
   well, and get out of tune or out of rhythm or more towards minor when
   something's wrong").

   The music: a small lo-fi band (see "The band" below), after the owner's
   reference record's way of working (owner: "take even more inspiration
   from Gorillaz - The Fall"): cheap drum machine, warm synth bass, organ,
   melodica and a tape echo. No part of that record is used;
   the patterns are our own and the tunes are generated as it plays.
   - A pad holds the chord, which moves every two bars to one sharing at
     least two notes with the last (a common-tone chord network), from a
     small set: bright major chords when calm, their relative minors as
     trouble grows, borrowed minor chords at the top. Two detuned voices per
     note.
   - Sections of 4 or 8 bars change what plays: pad alone, light groove,
     full band, melody over the pad. Each section changes one thing (its
     groove, bass line, keys style or tune) and keeps the rest, so the
     music develops rather than shuffles (owner, 2026-12-20); the homecoming
     after bad service changes the groove, bass and keys at once (2026-12-22).
   - Each city's climate gives the key, the colour and the tempo (temperate
     D at 84 bpm, mediterranean E, brighter, 92, boreal C, darker, 76).
   - Every cue is built from the chord now sounding, so edits fit the music.
   Developer mode has a switch for each part.

   The city's sound is its state, not a count of events (owner, 2026-12-12:
   "to get some conclusion player would have to count how often specific
   sounds occurred in the past and now"). Three layers, each heard where it
   is, with the zoom and the focus on the screen's centre:
   - engines: every moving bus and car, as loud as the force it drives
     with (below), so the traffic is heard as it is;
   - crowds: talk at each stop with people waiting, louder with more
     of them, more restless the longer the longest has waited against the
     stop's headway (below);
   - doors: a bus's doors opening at a stop, and closing once boarding
     is over.
   The music's mood follows the waiting crowd as a whole: the passenger
   minutes waited beyond the headway of the route each passenger is planned
   onto, summed over every waiting passenger on the map (on screen or not),
   set the tension (0 to 1), which the music follows over MOOD_TAU_S.
   Tension loosens the band off the beat (never the bass), drops drum hits
   and bass notes, steers the chord choice towards minor and, above 0.3,
   keeps the map's rag away. A network that works lets the crowd thin: the music
   finds its way back to major. (The event cues and their map rings, for
   waits, cars, delays, missed transfers and trips, were dropped then:
   "Drop the markers together with their sounds. Except the tutorial
   markers of course.")

   Nothing plays before the player's first tap or key; the context is
   suspended while the page is hidden; Settings > Game has a Music and an
   Effects volume (owner, 2026-12-15), and with both at 0 nothing plays.
   Display only: nothing here is scored or simulated.
   GoodServiceAudio.played lists the last cues, for the browser check. */
(function() {
  "use strict";
  // This file's version as the page asked for it (maps/index.js).
  const AUDIO_BUILD = (function() { try { const m = /[?&]v=([^&]+)/.exec(document.currentScript.src); return m ? m[1] : "unversioned"; } catch (e) { return "unknown"; } })();
  const SETTING = "sound", OPTIONS = "soundExperiments", KEEP = 60, PARTS_SETTING = "soundParts", LOOKAHEAD_S = 0.9;
  // The mood: the waiting crowd's minutes beyond its headways, OVERDUE_SCALE
  // passenger-headways of them giving 63% tension, followed over MOOD_TAU_S.
  const MOOD_TAU_S = 6, OVERDUE_SCALE = 6;
  // The climate arrangements on by default (owner, 2026-12-23: "Make
  // arranged the default"), and the instruments' own voices (the same day:
  // "Let's use the instrument voices"); a saved choice still wins.
  // The longer output buffer on Android only (owner, 2026-12-25, a Moto E6
  // Plus: "crackling in the phone's speakers"; "The output buffer", below).
  const ANDROID = (function() { try { return /Android/i.test(navigator.userAgent || ""); } catch (e) { return false; } })();
  const OPTION_DEFAULTS = { onScreen: true, pulse: true, voices: true, arrange: true, longBuffer: ANDROID, smallSpeaker: false };
  const OPTION_NAMES = {
    onScreen: ["Only what's on screen", "Engines, crowds and stops outside the visible map play no sound (the crowd there still darkens the music)."],
    pulse: ["Pulsing engines", "Engines pulse like pistons firing, faster with speed, instead of rising in pitch . On by default."],
    arrange: ["An arrangement for each climate", "Temperate cities play urban dub (one-drop drums, a deep, sparse bass, echoing offbeat chords), Mediterranean ones electronic bossa, boreal ones sparse and atmospheric (fewer drums, long bass notes, held chords, more glides and rests). A map's own theme groove (waltz, bossa, swing) still wins. Off: one band everywhere."],
    voices: ["Instruments with their own voices", "The melodica breathes (a breath at each note, a reed, a held note), the organ has drawbars, a key click and a slow rotary shimmer, the bass a rounder, softer attack. Off: the plain synth voices."],
    longBuffer: ["A longer output buffer", "The sound is made further ahead (about 70 ms instead of 30), so a slow phone runs out of it, and crackles, far less often. On by default on Android only. Takes effect after a reload."],
    smallSpeaker: ["Cut the deep bass", "A high-pass at 140 Hz on the way out, for a phone's small speaker, which cannot play what is lower. Off by default."]
  };
  // Each part of the sound, with its own developer switch (owner, 2026-12-09:
  // "a switch for each sound component"). All on by default.
  const PART_NAMES = {
    pad: ["Chord pad", "The soft held chords under the drift and glide sections."],
    drums: ["Drum machine", "Kick, snare and hats, in the busier sections."],
    bass: ["Bass", "A round synth bass on the chord's root."],
    keys: ["Keys", "Organ stabs, arpeggios or held chords, a new pattern each section."],
    melody: ["Melodica", "Short tunes made up on the spot, each answered once."],
    rag: ["Map's tune", "The map's tune at its own tempo (public domain): after a better score, or a long calm."],
    stops: ["Doors", "A bus's doors opening as it serves a stop, and closing once boarding is over."],
    crowds: ["Crowds", "Talk at each stop with people waiting: louder with more of them, more restless the longer the longest has waited against the headway."],
    edits: ["Edits", "Drawing a route, adding or removing a bus, refusals and button ticks."],
    score: ["Score", "The pass, silver and gold phrases."],
    tutorial: ["Tutorial pulse", "A soft note with each pulse of the tutorial's markers. Off by default."],
    theme: ["Map's tune as theme", "Each map has its own tune (a rag, a march, a dance): the band plays its chords and pieces of its tune, slowed down, when calm."],
    carEngines: ["Car engines", "Every car moving on screen: quieter than a bus and higher (smaller cars higher still), loudest pulling away, softer cruising, idling when slowing down."],
    engines: ["Bus engines", "Every bus moving on screen: as loud as the force it drives with, loudest pulling away, softer cruising, idling when slowing down, silent when stopped."]
  };
  const TIER_RANK = { pass: 1, silver: 2, gold: 3 };
  // The score phrases' level: they peaked 10 dB (pass) to 19 dB (gold) over
  // the band's loudest moments on the music bus (DECISIONS.md 2026-12-23).
  const STING = 0.4;
  // The chords, as MIDI notes in D. mood 0 bright major, 1 relative minor,
  // 2 borrowed minor (the darkest the music goes).
  const CHORDS = [
    { name: "Dadd9", mood: 0, notes: [50, 57, 64, 66] },
    { name: "Gmaj7", mood: 0, notes: [43, 50, 59, 66] },
    { name: "A6", mood: 0, notes: [45, 52, 61, 66] },
    { name: "Gadd9", mood: 0, notes: [43, 50, 57, 59] },
    { name: "Bm7", mood: 1, notes: [47, 54, 62, 69] },
    { name: "Em7", mood: 1, notes: [52, 59, 62, 67] },
    { name: "F#m7", mood: 1, notes: [54, 61, 64, 69] },
    { name: "Dm9", mood: 2, notes: [50, 57, 64, 65] },
    { name: "Gm6", mood: 2, notes: [43, 50, 58, 64] },
    { name: "Bbmaj7", mood: 2, notes: [46, 53, 57, 62] }
  ];
  const CLIMATE = { temperate: { key: 0, bright: 1, bpm: 84 }, mediterranean: { key: 2, bright: 1.25, bpm: 92 }, boreal: { key: -2, bright: 0.8, bpm: 76 } };
  let ctx = null, master = null, lift = null, ceiling = null, meter = null, partMeters = {}, echo = null, fxEcho = null, musicBus = null, fxBus = null, fxDepth = 0, padSwell = null, noise = null, padBus = null, padFilter = null, padVoices = [];
  let gestured = false, lastRefuse = -1, lastDraw = -1, tickTimer = null, lastTier = null, lastGrade = null, mapKey = null, tierKey = null, settled = false;
  let chord = CHORDS[0], tension = 0, tensionAt = 0, moodTarget = 0, crowdOverdue = 0;
  let moodHold = null;  // the checks hold the mood (tools/check-audio.cjs); null: the crowd's
  let climate = CLIMATE.temperate, climateId = "temperate", firstSeen = new Map(), crowds = new Map();
  let dj = null, djShift = 0, djFilter = null;  // free play's DJ set ("Free play: a DJ set", below)
  const played = [];

  // Sound plays while either volume is above 0 (the two sliders, below).
  function enabled() { return musicVolume() > 0 || effectsVolume() > 0; }
  // An earlier Sound switch turned off (`sound` false), or the earlier
  // audio's (maps/audio.js's `audioMuted`; review of goodservice-site #16),
  // starts both volumes at 0 until one is set.
  function oldOff() {
    try {
      const P = window.GoodServiceProgress;
      const v = P && P.setting(SETTING);
      if (v === true || v === false) return !v;
      return !!(P && P.setting("audioMuted") === true);
    } catch (e) { return false; }
  }
  // Effects play into fxBus: while fx() runs, tone(), kick() and hat() go there.
  function fx(fn) { fxDepth++; try { fn(); } finally { fxDepth--; } }
  function outBus(isFx) { return isFx || fxDepth > 0 ? fxBus : musicBus; }
  function option(k) {
    try { const o = window.GoodServiceProgress && GoodServiceProgress.setting(OPTIONS); if (o && typeof o === "object" && k in o) return !!o[k]; } catch (e) {}
    return OPTION_DEFAULTS[k];
  }
  // The pad was off by default from 2026-12-09 (owner: "that background
  // buzzing, maybe we could play that as a vehicle acceleration sound") and
  // is on again (owner, 2026-12-15: "I think the chord pad is good after all").
  // The tutorial's pulse is off by default (owner, 2026-12-23: "I think we
  // can disable the tutorial marker sounds"); its developer switch remains.
  const PART_DEFAULTS = { tutorial: false };
  function part(k) {
    try { const o = window.GoodServiceProgress && GoodServiceProgress.setting(PARTS_SETTING); if (o && typeof o === "object" && k in o) return !!o[k]; } catch (e) {}
    return k in PART_DEFAULTS ? PART_DEFAULTS[k] : true;
  }
  // The last KEEP sounds, and how many there have been (for checks that ask
  // what played since a moment: the list itself slides).
  let playedTotal = 0;
  function note(name) { played.push(name); playedTotal++; if (played.length > KEEP) played.splice(0, played.length - KEEP); }
  function ready() { return !!(ctx && ctx.state === "running" && enabled()); }
  function now() { return ctx ? ctx.currentTime : 0; }
  // The music's key: the climate's, and in free play the DJ's move (djShift)
  // and a form's part in another key (djMod: a trio, a contrast).
  function hz(midi) { return 440 * Math.pow(2, (midi + climate.key + djShift + djMod - 69) / 12); }

  // ---- Tension -------------------------------------------------------------
  // It follows the waiting crowd (moodTarget, from watch()) over MOOD_TAU_S.
  function level() {
    const t = now(), dt = Math.max(0, t - tensionAt);
    tension += (moodTarget - tension) * (1 - Math.exp(-dt / MOOD_TAU_S)); tensionAt = t;
    return tension;
  }

  // ---- The audio graph -------------------------------------------------------
  function start() {
    if (ctx || !enabled()) { resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    // The hint the context was made with: a browser that refuses "playback" gets the default (review of #560).
    outputHint = "interactive";
    try { if (option("longBuffer")) { ctx = new AC({ latencyHint: "playback" }); outputHint = "playback"; } else ctx = new AC(); } catch (e) { try { ctx = new AC(); outputHint = "interactive"; } catch (e2) { ctx = null; return; } }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    // LIFT after the compressor raises everything (owner, 2026-12-14: "the
    // general volume seems low ... leave the cars and lift everything
    // else"); the cars are trimmed by as much (CAR_TRIM), so they stay put.
    master = ctx.createGain(); master.gain.value = 0.9;
    lift = ctx.createGain(); lift.gain.value = LIFT;
    master.connect(comp); comp.connect(lift);
    // The guard (below): a soft ceiling on the way out, and a meter before it.
    ceiling = ctx.createWaveShaper(); ceiling.curve = ceilingCurve();
    // One meter per channel: an analyser mixes its input down to mono, where
    // one loud side halves and opposite sides cancel (review of #466).
    meter = meterOf(lift);
    wireSpeaker();  // lift to the ceiling, through the high-pass if it is on
    ceiling.connect(ctx.destination);
    // Two volumes into it: the music (band, pad, score phrases) and the
    // effects (engines, crowds, doors, edit cues).
    musicBus = ctx.createGain(); fxBus = ctx.createGain();
    // In free play the DJ's filter (djSweep, below) comes after the music,
    // before the master; elsewhere there is none. A low-pass, its Q at
    // -3 dB: no peak at the corner, so it never raises a level.
    if (freePlay()) {
      djFilter = ctx.createBiquadFilter(); djFilter.type = "lowpass"; djFilter.Q.value = -3; djFilter.frequency.value = djOpen();
      musicBus.connect(djFilter); djFilter.connect(master);
    } else musicBus.connect(master);
    fxBus.connect(master);
    partMeters = { music: meterOf(musicBus), effects: meterOf(fxBus) };
    applyVolume();
    loadSynth();
    loadCrowdRecordings();
    // A short tape echo: cues send to it; each repeat a little darker. One
    // for each volume.
    echo = tapeEcho(musicBus); fxEcho = tapeEcho(fxBus);
    readClimate();
    startBed();
    tensionAt = now();
    startBand();
    resume();
  }
  // ---- The output buffer ---------------------------------------------------------
  // Owner, 2026-12-25, the Android test APK on a Moto E6 Plus: "the sound
  // that's good on a PC is crackling in the phone's speakers". Measured
  // (DECISIONS.md 2026-12-25): the graph takes 7-9 % of one desktop core's
  // time on a busy map, the band most of it. With that thread slowed 6-7x
  // (a CPU quota on it alone, about a phone core), the default buffer
  // ("interactive": base latency 10 ms, output 32 ms) ran out 5567 times in
  // 240 s, 55.7 s lost in gaps (crackling); "playback" (23 ms, 72 ms) 656
  // times, 15.2 s. The output never neared the ceiling (0.6 at most), so it
  // is not clipping. So on Android the context asks for "playback" (a
  // developer switch, read when the sound starts). Elsewhere it stays as it
  // was: the PC sound is the same, and a tap's sound comes as soon as before.
  // The rest needs a lighter band on the phone, the owner's call; the
  // Output line in developer mode shows how often the phone runs out.
  // The high-pass for a small speaker is an experiment for the same phone
  // (off by default): about 70 % of the output's energy lies under 150 Hz.
  const SPEAKER_CUT_HZ = 140;
  let outputHint = null, speakerCut = null, speakerWired = null;
  function wireSpeaker() {
    if (!lift || !ceiling) return;
    const on = option("smallSpeaker");
    if (on === speakerWired) return;
    if (on && !speakerCut) {
      speakerCut = ctx.createBiquadFilter(); speakerCut.type = "highpass"; speakerCut.frequency.value = SPEAKER_CUT_HZ; speakerCut.Q.value = Math.SQRT1_2;
      speakerCut.connect(ceiling);
    }
    if (speakerWired !== null) try { lift.disconnect(on ? ceiling : speakerCut); } catch (e) {}
    lift.connect(on ? speakerCut : ceiling);
    speakerWired = on;
  }
  // What the output does: the buffer asked for, its latencies and, where the
  // browser counts them (AudioContext.playbackStats), the times it ran out.
  function outputInfo() {
    if (!ctx) return null;
    let ps = null;
    try { const p = ctx.playbackStats; if (p) ps = { underruns: p.underrunEvents, underrunS: p.underrunDuration, totalS: p.totalDuration, latency: p.averageLatency }; } catch (e) {}
    return { hint: outputHint, android: ANDROID, base: ctx.baseLatency, output: ctx.outputLatency, sampleRate: ctx.sampleRate, highPass: !!speakerWired, stats: ps };
  }
  function outputText() {
    const o = outputInfo();
    if (!o) return null;
    const ms = function(x) { return typeof x === "number" && isFinite(x) ? Math.round(x * 1000) + " ms" : "?"; };
    let t = "buffer " + o.hint + " (base " + ms(o.base) + ", output " + ms(o.output) + "), " + o.sampleRate + " Hz";
    t += o.stats ? "; ran out " + o.stats.underruns + " times (" + (+o.stats.underrunS).toFixed(2) + " s) in " + Math.round(o.stats.totalS) + " s" : "; this browser does not count running out";
    if (o.highPass) t += "; deep bass cut under " + SPEAKER_CUT_HZ + " Hz";
    return t;
  }
  function tapeEcho(dest) {
    const e = ctx.createDelay(1); e.delayTime.value = 0.21;
    const fb = ctx.createGain(), dark = ctx.createBiquadFilter(), wet = ctx.createGain();
    fb.gain.value = 0.28; dark.type = "lowpass"; dark.frequency.value = 2200; wet.gain.value = 0.5;
    e.connect(dark); dark.connect(fb); fb.connect(e); dark.connect(wet); wet.connect(dest);
    return e;
  }
  function resume() { if (ctx && enabled() && document.visibilityState !== "hidden" && ctx.state === "suspended") ctx.resume().catch(function() {}); }
  function suspend() { if (ctx && ctx.state === "running") ctx.suspend().catch(function() {}); }
  function readClimate() {
    let id = "temperate";
    try { id = window.cityClimate().id; } catch (e) {}
    climate = CLIMATE[id] || CLIMATE.temperate; climateId = CLIMATE[id] ? id : "temperate";
    retime();
  }

  // The bed: the chord's four notes, two detuned voices each, through a soft
  // filter, slowly swelling.
  function startBed() {
    if (!ctx || padBus) return;
    // padSwell breathes with each chord (and a slow LFO); padBus is the
    // part's switch and the section's level, after it, so off is silent.
    // (The LFO used to drive padBus itself: off still sounded, owner,
    // 2026-12-09: "Does the buzzing have to go constantly?")
    // Owner, 2026-12-20, reproduced in Firefox here: the bed is made while
    // the sound is still starting, and when levels() set its first glide
    // before the sound was running, Firefox began it from a GainNode's
    // default, 1, not 0: the pad 50 dB too loud, fading over about two
    // seconds. An event setValueAtTime(0) here did not stop it either (3 of
    // 4 runs), so levels() sets the first glide only once the sound runs,
    // from an explicit 0 a moment before it.
    padBus = ctx.createGain(); padBus.gain.value = 0; padBus.gain.setValueAtTime(0, ctx.currentTime);
    padSwell = ctx.createGain(); padSwell.gain.value = 0.4; padSwell.gain.setValueAtTime(0.4, ctx.currentTime);
    padFilter = ctx.createBiquadFilter(); padFilter.type = "lowpass"; padFilter.frequency.value = 900 * climate.bright; padFilter.Q.value = 0.3;
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 0.05; depth.gain.value = 0.12;
    lfo.connect(depth); depth.connect(padSwell.gain);
    chord.notes.forEach(function(m) {
      [-1, 1].forEach(function(side) {
        const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = hz(m); o.detune.value = 6 * side;
        o.connect(padFilter); o.start();
        padVoices.push({ osc: o, side: side });
      });
    });
    padFilter.connect(padSwell); padSwell.connect(padBus); padBus.connect(musicBus); lfo.start();
    partMeters.pad = meterOf(padBus);
  }
  // The next chord: one sharing two or more notes with this one, chosen by
  // how close its mood is to the tension.
  function pitchClasses(c) { return c.notes.map(function(m) { return ((m % 12) + 12) % 12; }); }
  function nextChord(t) {
    const here = pitchClasses(chord);
    const near = CHORDS.filter(function(c) { return c !== chord && pitchClasses(c).filter(function(p) { return here.indexOf(p) >= 0; }).length >= 2; });
    const pool = near.length ? near : CHORDS.filter(function(c) { return c !== chord; });
    const want = t * 2, w = pool.map(function(c) { return Math.exp(-Math.pow(c.mood - want, 2) / 0.35); });
    let r = Math.random() * w.reduce(function(a, b) { return a + b; }, 0);
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pool[i]; }
    return pool[pool.length - 1];
  }
  function setChord(c, glide, at) {
    chord = c;
    // The pad keeps the same slight detune whatever the service (owner,
    // 2026-12-23; it widened to 40 cents in trouble): the imperfection is
    // the instrument's, the frustration the composition's.
    const t = Math.max(now(), at || 0), detune = 6;
    padVoices.forEach(function(v, i) {
      v.osc.frequency.setTargetAtTime(hz(c.notes[Math.min(c.notes.length - 1, Math.floor(i / 2))]), t, glide == null ? 0.6 : glide);
      v.osc.detune.setTargetAtTime(detune * v.side, t, 1.5);
    });
    // The pad breathes: it swells in with each chord, then fades back.
    if (padSwell) { padSwell.gain.setTargetAtTime(1, t, 0.7); padSwell.gain.setTargetAtTime(0.25, t + 1.8, 1.6); }
  }
  // ---- Engines ----------------------------------------------------------------
  // The pad's voices as a bus's engine (owner, 2026-12-10: "tie it exactly
  // with the vehicle physics, as if the engine produced it, but only when
  // accelerating"). Read every animation frame from the bus's own state:
  // - throttle: the pull the physics applies now (bs.accelRate, over the
  //   path's full acceleration). It opens the filter. The loudness follows
  //   the whole driving force, pull plus resistance (below, 2026-12-11), so
  //   a vehicle is heard whenever it moves: loudest pulling away, softer
  //   cruising, idling while it slows down, silent once stopped;
  // - pitch: electric, not a combustion engine (owner, 2026-12-10: "no gear
  //   changes, just as if they were electric"). A fixed note per vehicle,
  //   ENGINE_BASE (A2, 110 Hz, the key's fifth) for a bus, not the band's
  //   chord root, whose changes every bar sounded like gear shifts. Speed
  //   lifts a bus's note BUS_SPEED_SEMITONES over the whole range and a
  //   car's not at all ("Set car engine sound to zero speed pitch"). Size
  //   moves it SIZE_SEMITONES per halving of the length against a bus
  //   (12 m): a 4.7 m car is about two octaves over a bus, small cars
  //   higher, vans lower. Two triangle voices a few cents apart.
  // - loudness: "The power of the sound must reflect the force, i.e.
  //   acceleration times mass" (owner, 2026-12-10). Sound power goes with
  //   the force, so the amplitude goes with its square root:
  //   ENGINE_PEAK x sqrt(F / F_bus), F_bus a bus at full pull. The mass
  //   comes from the length, (L / 12 m)^MASS_EXPONENT: 2.2 puts a 4.7 m car
  //   at 1.5 t against a 12 t bus. So a car is about a third of a bus's
  //   amplitude, and a smaller (higher) car quieter still ("the higher the
  //   car's pitch, the quieter it should be").
  // - pulse (a developer switch, off by default: "keep it as an option"):
  //   the engine pulses like pistons firing, faster with speed, and speed
  //   then leaves the pitch alone for buses too. PULSE_HZ from a standstill
  //   to top speed; bigger engines pulse slower.
  // Every bus and car on screen that is pulling plays ("all cars and all
  // buses"). MAX_ENGINES is only a safety ceiling on cars for the CPU, the
  // loudest (greatest force) first; buses always play.
  // Work at a steady speed too (owner, 2026-12-11: "an engine does a work
  // not only when a vehicle is accelerating but also when it's sustaining
  // its speed ... anything that moves on the screen should make some
  // sound. So a car moving on idle too"). The force the engine drives with
  // is the pull plus what holds the vehicle back, rolling resistance and
  // air drag, both per kilogram: ROLLING_MS2 (a tyre coefficient of 0.01
  // times g) and DRAG_PER_KG x v^2 (half the air density times the drag
  // area over the mass: 2.4e-4 per metre for a 12 t bus with 4.8 m^2 and
  // for a 1.5 t car with 0.7 m^2 alike). A bus cruising at top speed then
  // drives with about 5% of its full pull's force, a car cruising with
  // under 1%. Slowing down (the speed falling) the engine drives nothing
  // and only idles, IDLE_MS2 per kilogram; stopped it is silent.
  const ROLLING_MS2 = 0.098, DRAG_PER_KG = 2.4e-4, IDLE_MS2 = 0.05, BRAKE_HOLD_S = 0.15;
  // ENGINE_PEAK doubled from 0.012 (owner, 2026-12-11: "We still need all
  // engines volume x2").
  const ENGINE_PEAK = 0.024, MAX_ENGINES = 48, MASS_EXPONENT = 2.2;
  // The output's lift over the old level (+5 dB), and the cars' trim that
  // kept them where they were (see start()). Raised 6 dB more, the cars
  // too (owner, 2026-12-24: "the city sounds (vehicles, people) and the
  // music were too quiet. Every time I turn on the game I turn up the
  // volume"): normal play had measured -38.5 dBFS (median) on the output.
  // The guard's output limits rise with it ("Keep the guard, raise its
  // limit with the volume"): GUARD_LIFT below.
  const LIFT = 3.6, CAR_TRIM = 1 / 1.8;
  const ENGINE_BASE = 45, BUS_SPEED_SEMITONES = 2, SIZE_SEMITONES = 18, PULSE_HZ = [1.5, 9];  // 2x slower than first tried (owner, 2026-12-11)
  let engineVoices = new Map(), engineLoop = 0, unheardUntil = new WeakMap(), lastSpeed = new WeakMap(), brakingUntil = new WeakMap();
  function busLength() { try { return VEHICLE_LENGTH; } catch (e) { return 68; } }
  function engineState(path, vehicle, held, kind) {
    const m = (path && path.motion) || {};
    let top = 70, pull = 15, busPull = 15, len = busLength();
    try { busPull = ACCEL; top = m.maxSpeed || MAX_SPEED; pull = m.accel || ACCEL; len = roadVehicleLength(path); } catch (e) {}
    const speed = held ? 0 : Math.max(0, vehicle.speed || 0), a = held ? 0 : Math.max(0, vehicle.accelRate || 0), mass = Math.pow(len / busLength(), MASS_EXPONENT);
    // Slowing down: the speed fell since the last frame (held a moment, as
    // the traffic may not move between two frames).
    const t = now(), before = lastSpeed.get(vehicle);
    lastSpeed.set(vehicle, speed);
    if (before != null && speed < before - 1e-6 && !(a > 0)) brakingUntil.set(vehicle, t + BRAKE_HOLD_S);
    const braking = (brakingUntil.get(vehicle) || 0) > t && !(a > 0);
    return { throttle: Math.min(1, a / pull), force: tractionForce(a, speed, mass, braking, busPull), mass: mass, v: Math.max(0, Math.min(1, speed / top)), gp: path,
      size: sizeNote(len), kind: kind || "bus", moving: speed > 0.01, braking: braking };
  }
  // The force the engine drives with, over a bus's at full pull: the mass
  // (against a bus) times the pull plus the resistance at this speed (px/s
  // and px/s^2, the game's units), or only the idle when slowing down.
  function tractionForce(a, speed, mass, braking, busPull) {
    if (!(speed > 0.01)) return 0;
    const pxm = (typeof TILE !== "undefined" ? TILE : 34) / 6, vm = speed / pxm;
    if (braking) return mass * IDLE_MS2 * pxm / busPull;
    return mass * (a + (ROLLING_MS2 + DRAG_PER_KG * vm * vm) * pxm) / busPull;
  }
  function sizeNote(len) { return len > 0 ? -SIZE_SEMITONES * Math.log2(len / busLength()) : 0; }
  function pulseOn() { return option("pulse"); }
  function engineNote(st) {  // semitones above the vehicle's own note
    return st.kind === "car" || pulseOn() ? 0 : BUS_SPEED_SEMITONES * Math.max(0, Math.min(1, st.v));
  }
  function pulseHz(st) { return (PULSE_HZ[0] + (PULSE_HZ[1] - PULSE_HZ[0]) * st.v) * Math.pow(2, (st.size || 0) / 36); }
  // The whole engine sound an octave or two up or down (owner, 2026-12-11:
  // "a switch to change the base octave of the vehicle sounds"), a developer
  // setting from -OCTAVE_RANGE to +OCTAVE_RANGE, 0 by default. The tone
  // filter moves with it, so the sound keeps its colour.
  const OCTAVE_SETTING = "soundEngineOctave", OCTAVE_RANGE = 2;
  // Two octaves down by default (owner, 2026-12-11: "pulsing engines and
  // -2 octave, as then they blend into the background nicely").
  const OCTAVE_DEFAULT = -2;
  function engineOctave() {
    try { const o = window.GoodServiceProgress && GoodServiceProgress.setting(OCTAVE_SETTING); if (typeof o === "number" && isFinite(o)) return Math.max(-OCTAVE_RANGE, Math.min(OCTAVE_RANGE, Math.round(o))); } catch (e) {}
    return OCTAVE_DEFAULT;
  }
  function engineTone(st) { return (200 + 1100 * st.throttle + 500 * st.v) * Math.pow(2, (st.size || 0) / 12 + engineOctave()); }
  function engineRoot() { return ENGINE_BASE + 12 * engineOctave(); }
  // The two voices are DETUNE_CENTS apart either way at octave 0, wider
  // lower down so they beat at the same rate: at -2 octaves 6 cents beat
  // once in five seconds and the two voices cancelled for seconds at a time.
  const DETUNE_CENTS = 6;
  function engineDetune(oct) { return DETUNE_CENTS * Math.pow(2, -oct); }
  // The climate's key only: an engine's note is set, not glided, so the DJ's
  // key changes (djShift) would make every engine jump.
  function engineFreq(st) { return hz(engineRoot() + (st.size || 0) + engineNote(st)) / Math.pow(2, (djShift + djMod) / 12); }
  // ---- The engine synthesiser ----
  // One AudioWorklet renders every engine (owner, 2026-12-11: "when a lot
  // of car sounds overlapping I hear tiny random ticks ... like rain"). As
  // separate Web Audio nodes (two oscillators, a biquad, a pulse LFO, gains
  // and a panner each, all automated) 48 engines took 370 ms of audio-thread
  // time per second of sound in Chromium (measured offline), enough for the
  // audio thread to miss buffers, each a tick; this synthesiser renders the
  // same voices in about a fifth of that. The same sound per voice: two
  // triangles DETUNE apart, a two-pole lowpass with Q 2 (a TPT state-variable
  // filter), the piston pulse 0.65 + 0.35 sin, an equal-power pan, and the
  // same smoothing (pitch 30 ms, the rest 50 ms). The main thread sends every
  // voice's targets once a frame; a voice not sent fades out and is dropped.
  // Without AudioWorklet the nodes stay, with fewer cars (NODE_CAR_CAP).
  const SYNTH_STRIDE = 8, NODE_CAR_CAP = 16;
  const SYNTH_SOURCE = `
class GoodServiceEngines extends AudioWorkletProcessor {
  constructor() { super(); this.v = new Map(); this.n = 0; this.port.onmessage = (e) => this.set(e.data); }
  set(a) {
    const n = ++this.n;
    for (let i = 0; i + ${8} <= a.length; i += ${8}) {
      let v = this.v.get(a[i]);
      if (!v) { v = { p1: Math.random(), p2: Math.random(), lph: Math.random(), s1: 0, s2: 0, g: 0, f: a[i + 1], c: a[i + 4], pan: a[i + 6], lf: a[i + 5],
        rnd: (Math.random() * 4294967296) >>> 0, e: 0.5, et: 0.5, tm: 0, w1: 1, w1t: 1, w2: 1, w2t: 1, b1: 0, b2: 0, b3: 0, b4: 0 }; this.v.set(a[i], v); }
      v.ft = a[i + 1]; v.dc = a[i + 2]; v.gt = a[i + 3]; v.ct = a[i + 4]; v.lft = a[i + 5]; v.pt = a[i + 6]; v.n = n;
    }
    this.v.forEach((v) => { if (v.n !== n) v.gt = 0; });
  }
  process(inputs, outputs) {
    const L = outputs[0][0], R = outputs[0][1] || outputs[0][0], len = L.length, dur = len / sampleRate;
    L.fill(0); if (R !== L) R.fill(0);
    this.n2 = (this.n2 || 0) + 1;
    const kF = 1 - Math.exp(-dur / 0.03), kS = 1 - Math.exp(-dur / 0.05), TAU = 2 * Math.PI;
    this.v.forEach((v, id) => {
      v.f += (v.ft - v.f) * kF; v.c += (v.ct - v.c) * kS; v.pan += (v.pt - v.pan) * kS; v.lf += (v.lft - v.lf) * kS;
      const g0 = v.g, g1 = g0 + (v.gt - g0) * kS; v.g = g1;
      if (v.gt === 0 && g1 < 1e-6) { this.v.delete(id); return; }
      const r = Math.pow(2, v.dc / 1200), d1 = v.f * r / sampleRate, d2 = v.f / r / sampleRate;
      // the pulse, ramped across the block
      let a0 = 1, a1 = 1;
      if (v.lft > 0) { a0 = 0.65 + 0.35 * Math.sin(TAU * v.lph); v.lph = (v.lph + v.lf * dur) % 1; a1 = 0.65 + 0.35 * Math.sin(TAU * v.lph); }
      const th = (v.pan + 1) * Math.PI / 4, gl = Math.cos(th), gr = Math.sin(th);
      const gg = Math.tan(Math.PI * Math.min(v.c, sampleRate * 0.45) / sampleRate), k = 0.5;
      const c1 = 1 / (1 + gg * (gg + k)), c2 = gg * c1, c3 = gg * c2;
      let p1 = v.p1, p2 = v.p2, s1 = v.s1, s2 = v.s2;
      const amp0 = g0 * a0, dAmp = (g1 * a1 - amp0) / len;
      for (let i = 0; i < len; i++) {
        p1 += d1; if (p1 >= 1) p1 -= 1; p2 += d2; if (p2 >= 1) p2 -= 1;
        const x = 2 - 4 * Math.abs(p1 - 0.5) - 4 * Math.abs(p2 - 0.5);
        const v3 = x - s2, v1 = c1 * s1 + c2 * v3, v2 = s2 + c2 * s1 + c3 * v3;
        s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
        const y = v2 * (amp0 + dAmp * i);
        L[i] += y * gl; if (R !== L) R[i] += y * gr;
      }
      v.p1 = p1; v.p2 = p2; v.s1 = s1; v.s2 = s2;
    });
    return true;
  }
}
registerProcessor("good-service-engines", GoodServiceEngines);
`;
  let synth = null, synthId = 0;
  function loadSynth() {
    try {
      if (!ctx.audioWorklet || typeof AudioWorkletNode !== "function" || !window.Blob || !window.URL) return;
      const url = URL.createObjectURL(new Blob([SYNTH_SOURCE], { type: "text/javascript" }));
      const c = ctx;
      c.audioWorklet.addModule(url).then(function() {
        if (ctx !== c) return;
        synth = new AudioWorkletNode(c, "good-service-engines", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        synth.connect(fxBus);
      }).catch(function() {});
    } catch (e) {}
  }
  function synthSend() {
    if (!synth) return;
    const list = [];
    engineVoices.forEach(function(v) { if (v.synth && v.t) list.push(v); });
    const a = new Float32Array(list.length * SYNTH_STRIDE);
    list.forEach(function(v, i) { a.set([v.id].concat(v.t, [0]), i * SYNTH_STRIDE); });
    try { synth.port.postMessage(a, [a.buffer]); } catch (e) {}
  }
  // Quieter zoomed out and louder zoomed in, as if heard from further away
  // or closer (owner, 2026-12-11: "The city sounds should decrease their
  // volume while zooming out", "why not keep increasing the volume with zoom
  // over 100%?"): the amplitude goes with the zoom, 1 at 100% (the distance
  // goes as 1/zoom), up to 2 at the closest step (200%).
  function engineZoomGain() {
    try { const z = window.mapZoom && window.mapZoom(); if (z > 0) return z; } catch (e) {}
    return 1;
  }
  // Fading out towards the map's edge ("so there's no hard cutoff border";
  // "a smooth function, for example an exponential one, with no
  // thresholds"): 1 - exp(-d / EDGE_FADE_PX) for a vehicle d px inside the
  // nearest edge, 0 at the edge, 63% at 40 px, 95% at 120 px.
  const EDGE_FADE_PX = 40;
  function edgeGain(at) {
    if (!at || !(at.x >= 0) || !at.box) return 1;
    const b = at.box, d = Math.min(at.x - Math.max(0, b.left), b.vw - at.x, at.y - Math.max(0, b.top), b.vh - at.y);
    return d > 0 ? 1 - Math.exp(-d / EDGE_FADE_PX) : 0;
  }
  // Focus on the centre (owner, 2026-12-11: "something that puts more focus
  // in the center of the screen. Then we could also use it to filter out the
  // number of sounded cars by narrowing it"): a Gaussian exp(-(r / w)^2) of
  // the distance from the visible map's centre, r, measured per axis in
  // half-widths and half-heights (1 at the middle of each edge), times the
  // edge fade above so it is 0 at the edge itself. w is the focus width,
  // fixed at FOCUS_WIDTH (owner, 2026-12-11: "I don't want the focus to be
  // adjustable"; "Please do 80%"): a vehicle halfway to an edge gets 68%,
  // one at the middle of an edge 21%, in a corner 4%. Near the car limit the cars' width narrows by itself (below).
  const FOCUS_WIDTH = 0.8;
  function focusWidth() { return FOCUS_WIDTH; }
  function spotOf(at, width) {
    if (!at || !(at.x >= 0) || !at.box) return { gain: 1, r: 0 };
    const b = at.box, l = Math.max(0, b.left), tp = Math.max(0, b.top), hw = (b.vw - l) / 2, hh = (b.vh - tp) / 2;
    const rx = hw > 0 ? (at.x - l - hw) / hw : 0, ry = hh > 0 ? (at.y - tp - hh) / hh : 0, r2 = rx * rx + ry * ry;
    return { gain: Math.exp(-r2 / (width * width)) * edgeGain(at), r: Math.sqrt(r2) };
  }
  // A car is voiced only while it would be audible: a new voice needs
  // AUDIBLE of the peak (-40 dB), and one that falls under half of that
  // fades and is freed. So narrowing the focus also means fewer voices.
  const AUDIBLE = 0.01;
  // Cars as loud on average as before the focus (owner, 2026-12-11: "increase
  // the general cars volume, so it's like before on average"): their amplitude
  // is x 1 / sqrt(mean of the focus's square over the screen), so the cars'
  // total sound power, spread evenly over the map, is what it was with no
  // focus: 2.02 at the width 0.8, 2.66 at 0.6, 5.32 at 0.3. A
  // narrower focus then gathers the same sound into the middle.
  function focusBoost(width) {
    const x = Math.SQRT2 / width, t = 1 / (1 + 0.3275911 * x);  // erf(x), Abramowitz and Stegun 7.1.26
    const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return 2 / (width * Math.sqrt(Math.PI / 2) * erf);
  }
  function engineVoice(pan, kind, st) {
    if (synth) return { synth: true, id: ++synthId, kind: kind || "bus", quietSince: null, peak: ENGINE_PEAK, gain: 0, t: null };
    return nodeVoice(pan, kind, st);
  }
  // An engine as its own nodes (without AudioWorklet, and rev() for renders).
  function nodeVoice(pan, kind, st) {
    const t = now(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), out = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    lp.type = "lowpass"; lp.Q.value = 2; lp.frequency.value = 200; g.gain.value = 0; g.gain.setValueAtTime(0, t);
    if (out) { out.pan.value = pan; out.connect(fxBus); }
    const oct = engineOctave();
    const oscs = [["triangle", -1, 1], ["triangle", 1, 1]].map(function(d) {
      const o = ctx.createOscillator(), vg = ctx.createGain();
      o.type = d[0]; o.detune.value = d[1] * engineDetune(oct); vg.gain.value = d[2];
      o.frequency.value = engineFreq(st || { v: 0, size: 0, kind: kind });  // its own note from the start, no swoop
      o.connect(vg); vg.connect(lp); o.start(t); return o;
    });
    // Pistons: the amplitude swells and fades with each firing, a sine
    // between 1.0 and 0.3 (owner, 2026-12-11: "sounding smoother" than the
    // first, a falling sawtooth with a sharp start).
    let pulse = null, pulseLfo = null;
    if (pulseOn()) {
      pulse = ctx.createGain(); pulse.gain.value = 0.65;
      pulseLfo = ctx.createOscillator(); pulseLfo.type = "sine"; pulseLfo.frequency.value = pulseHz(st || { v: 0, size: 0 });
      const depth = ctx.createGain(); depth.gain.value = 0.35;
      pulseLfo.connect(depth); depth.connect(pulse.gain); pulseLfo.start(t);
      lp.connect(pulse); pulse.connect(g);
    } else lp.connect(g);
    g.connect(out || fxBus);
    return { g: g, lp: lp, out: out, oscs: oscs, pulseLfo: pulseLfo, quietSince: null, kind: kind || "bus", peak: ENGINE_PEAK, oct: oct };
  }
  function engineDrive(voice, st, pan, scale) {
    const level = ENGINE_PEAK * Math.sqrt(Math.min(1, st.force || 0)) * (scale == null ? 1 : scale);
    voice.level = level;
    if (voice.synth) {
      voice.t = [engineFreq(st), engineDetune(engineOctave()), level, engineTone(st), pulseOn() ? pulseHz(st) : 0, pan];
      return;
    }
    const t = now(), f = engineFreq(st), oct = engineOctave();
    voice.oscs.forEach(function(o) { o.frequency.setTargetAtTime(f, t, 0.03); });
    if (voice.oct !== oct) { voice.oct = oct; voice.oscs.forEach(function(o, i) { o.detune.setValueAtTime((i ? 1 : -1) * engineDetune(oct), t); }); }
    if (voice.pulseLfo) voice.pulseLfo.frequency.setTargetAtTime(pulseHz(st), t, 0.05);
    voice.lp.frequency.setTargetAtTime(engineTone(st), t, 0.05);
    // Only a few frames' smoothing, the same both ways, so it follows the
    // pull itself (which the physics already ramps up without a jump).
    voice.g.gain.setTargetAtTime(level, t, 0.05);
    if (voice.out) voice.out.pan.setTargetAtTime(pan, t, 0.05);
  }
  function engineFree(key, voice) {
    if (voice.synth) { engineVoices.delete(key); return; }  // the synthesiser fades it out
    const t = now();
    voice.g.gain.setTargetAtTime(0, t, 0.05);
    voice.oscs.concat(voice.pulseLfo ? [voice.pulseLfo] : []).forEach(function(o) { try { o.stop(t + 0.4); } catch (e) {} });
    engineVoices.delete(key);
  }
  const engineCost = { frames: 0, ms: 0, scan: 0, serve: 0, cars: 0 };  // what the loop costs (the check reports it)
  // The focus narrows as the cars to hear grow (owner, 2026-12-11: "Narrow
  // it down when the limit approaches?", then "make the automatic narrowing
  // smooth with no thresholds"). A focus s times as wide voices about s^2 as
  // many cars (the area it covers), so the cars there would be at the full
  // width are about N = voiced / s^2. The width follows s = 1 / sqrt(1 + N /
  // C), C the car limit (time constant SQUEEZE_TAU_S), which voices about
  // N C / (N + C) cars: nearly all of them when few, rising smoothly towards
  // C and never reaching it, with no threshold anywhere. The boost follows
  // the width, so the cars stay as loud on average; the ones that fall
  // silent are those furthest from the middle. If the limit is reached all
  // the same, a new car more than twice as loud as the quietest voiced car
  // takes its slot (one a frame), so the louder wins rather than whoever
  // came first.
  const SQUEEZE_TAU_S = 2;
  let squeeze = 1, squeezeAt = 0, engineLimit = null, lastStopGain = null;
  // Candidates pulling (or with a voice), hardest first; a place on screen
  // is worked out only for those that could get or keep a voice.
  function serve(list, kind, cap, keep, zoom, width) {
    const boost = focusBoost(width);
    // The quietest voiced car, which a louder newcomer may replace.
    let quietKey = null, quietVoice = null, displaced = false, voiced = 0;
    engineVoices.forEach(function(v, key) {
      if (v.kind !== kind) return;
      voiced++;
      if (kind === "car" && v.audible != null && (!quietVoice || v.audible < quietVoice.audible)) { quietKey = key; quietVoice = v; }
    });
    // Over the limit (it was lowered): the quietest go, all at once.
    if (voiced > cap && kind === "car") {
      const over = [];
      engineVoices.forEach(function(v, key) { if (v.kind === "car") over.push([key, v]); });
      over.sort(function(a, b) { return (a[1].audible || 0) - (b[1].audible || 0); });
      over.slice(0, voiced - cap).forEach(function(e) { engineFree(e[0], e[1]); unheardUntil.set(e[0], now() + 1); });
      voiced = cap; quietVoice = null;
    }
    list.sort(function(a, b) { return b.st.force - a.st.force; });  // the loudest first
    // New candidates placed a frame: six, skipping any found off screen in
    // the last half second (zoomed in, most vehicles are off screen).
    let free = cap - voiced, tries = 6;
    const t = now();
    list.forEach(function(p) {
      let voice = engineVoices.get(p.obj);
      if (!voice && (!p.st.moving || (free <= 0 && (!quietVoice || displaced)) || (unheardUntil.get(p.obj) || 0) > t || tries-- <= 0)) return;
      // A voiced vehicle is placed again every third frame, a car every
      // sixth (its pan glides), and a car's voice is driven every other frame.
      const every = kind === "car" ? 6 : 3, frame = voice ? (voice.frame = (voice.frame || 0) + 1) : 0;
      let at = voice && voice.at && frame % every ? voice.at : null;
      if (!at) {
        const q0 = performance.now();
        at = CENTRE; try { at = placeOfPointSoon(pointAtDistance(p.st.gp, p.obj.dist)); } catch (e) {}
        engineCost.place = (engineCost.place || 0) + performance.now() - q0; engineCost.places = (engineCost.places || 0) + 1;
        if (voice) voice.at = at;
      }
      if (!heard(at)) { if (!voice) unheardUntil.set(p.obj, t + 0.5); return; }
      const spot = option("onScreen") ? spotOf(at, width) : { gain: 1, r: 0 }, scale = zoom * spot.gain * (option("onScreen") ? boost : 1) * (kind === "car" ? CAR_TRIM : 1);  // buses too (owner, 2026-12-11)
      const audible = Math.sqrt(Math.min(1, p.st.force)) * scale;
      if (kind === "car" && !voice && audible < AUDIBLE) { unheardUntil.set(p.obj, t + 0.25); return; }
      if (!voice && free <= 0) {
        if (displaced || !quietVoice || !(audible > 2 * quietVoice.audible) || !engineVoices.has(quietKey)) { unheardUntil.set(p.obj, t + 0.25); return; }
        engineFree(quietKey, quietVoice); keep.delete(quietKey); unheardUntil.set(quietKey, t + 1); free++; displaced = true;
        engineCost.displaced = (engineCost.displaced || 0) + 1;
      }
      if (!voice) {
        voice = engineVoice(at.pan, kind, p.st); voice.at = at; engineVoices.set(p.obj, voice); free--;
        note(kind === "car" ? "engine-car" : "engine");
      }
      keep.add(p.obj); voice.audible = audible;
      const d0 = performance.now();
      if (kind !== "car" || frame % 2 === 0 || !(p.st.throttle > 0) !== !(voice.lastThrottle > 0) || p.st.braking !== voice.lastBraking || !p.st.moving) { engineDrive(voice, p.st, at.pan, scale); voice.zoom = zoom; voice.spot = spot.gain; voice.r = spot.r; voice.width = width; voice.boost = scale / (zoom * spot.gain || 1); voice.force = p.st.force; }
      voice.lastThrottle = p.st.throttle; voice.lastBraking = p.st.braking;
      engineCost.drive = (engineCost.drive || 0) + performance.now() - d0;
      // Let go once stopped: the engine fades and its voice is freed shortly after.
      if (p.st.moving && (kind !== "car" || audible >= AUDIBLE / 2)) voice.quietSince = null;
      else if (voice.quietSince === null) voice.quietSince = now();
      else if (now() - voice.quietSince > 0.3) engineFree(p.obj, voice);
    });
  }
  function engineFrame() {
    engineLoop = 0;
    const c0 = performance.now();
    const on = ready() && document.visibilityState !== "hidden", busesOn = on && part("engines"), carsOn = on && part("carEngines"), crowdsOn = on && part("crowds") && !!recordings(), doorsOn = on && part("stops");
    const buses = [], cars = [], keep = new Set();
    if (busesOn) try {
      routes.forEach(function(r) {
        if (r.retiring) return;
        (r.busStates || []).forEach(function(bs) {
          if (bs.retiring || !Number.isFinite(bs.dist)) return;
          const st = engineState(r.route && r.route.gridPath, bs, bs.dwelling || bs.transition, "bus");
          if (st.moving || engineVoices.has(bs)) buses.push({ obj: bs, st: st });
        });
      });
    } catch (e) {}
    if (carsOn) try {
      const live = window.privateCarTraffic && privateCarTraffic.liveCars ? privateCarTraffic.liveCars() : [];
      for (let i = 0; i < live.length; i++) {
        const c = live[i];
        if (!c.path || !Number.isFinite(c.dist) || (!(c.speed > 0.01) && !engineVoices.has(c))) continue;
        cars.push({ obj: c, st: engineState(c.path, c, false, "car") });
      }
    } catch (e) {}
    const c1 = performance.now(); engineCost.scan += c1 - c0; engineCost.cars += cars.length;
    const zoom = engineZoomGain(), width = focusWidth(), carCap = engineLimit != null ? engineLimit : synth ? MAX_ENGINES : NODE_CAR_CAP;
    serve(buses, "bus", Infinity, keep, zoom, width);
    serve(cars, "car", Math.max(0, carCap), keep, zoom, width * squeeze);
    let carVoices = 0;
    engineVoices.forEach(function(v) { if (v.kind === "car") carVoices++; });
    const st = now(), sdt = Math.min(0.5, Math.max(0, st - (squeezeAt || st))); squeezeAt = st;
    const wanted = carCap > 0 ? 1 / Math.sqrt(1 + carVoices / (squeeze * squeeze) / carCap) : 1;
    squeeze += (wanted - squeeze) * (1 - Math.exp(-sdt / SQUEEZE_TAU_S));
    engineVoices.forEach(function(voice, key) { if (!keep.has(key)) engineFree(key, voice); });
    if (crowdsOn) crowdFrame(zoom, width); else crowdClear();
    if (doorsOn) doorWatch();
    // What the synthesiser's gains are now (it smooths with 50 ms), for the checks.
    const ft = now(), fdt = Math.min(0.5, Math.max(0, ft - (engineCost.at || ft))); engineCost.at = ft;
    engineVoices.forEach(function(v) { if (v.synth && v.t) v.gain += (v.t[2] - v.gain) * (1 - Math.exp(-fdt / 0.05)); });
    synthSend();
    engineCost.serve += performance.now() - c1;
    if (busesOn || carsOn || crowdsOn || doorsOn || engineVoices.size) engineLoop = requestAnimationFrame(engineFrame);
    else synthSend();  // none left: the synthesiser fades the rest
    engineCost.frames++; engineCost.ms += performance.now() - c0;
  }
  // Started from update() (every 250 ms) when there may be engines to play;
  // the loop itself stops when the sound, the part or the tab goes away.
  function engines() {
    if (!engineLoop && ready() && (part("engines") || part("carEngines") || part("crowds") || part("stops")) && document.visibilityState !== "hidden") engineLoop = requestAnimationFrame(engineFrame);
  }
  // ---- The crowds -------------------------------------------------------------
  // Talk at each stop with people waiting (owner, 2026-12-12: the city's
  // state, heard, rather than events to count; the recordings below). Its
  // gain goes with the square root of how many wait (CROWD_FULL at most), as
  // independent voices add in power. Its mood follows restlessness r = u^2 /
  // (1 + u^2), u the longest wait over its headway (watch()): happy at 0,
  // worried at 0.5 (one headway), irritated towards 1 (0.9 at three).
  // Placed and heard like the engines, with the zoom and the focus (at the
  // plain width, with its boost); at most CROWD_CAP, the loudest.
  // Voices carry a shorter way than engines (owner, 2026-12-13: "the human
  // voices will need more focused sound range than cars, as they in reality
  // are heard from a much lower distance"; "use existing focus code as for
  // cars, but change the parameter"): the cars' focus, at the width
  // CROWD_FOCUS_WIDTH instead of FOCUS_WIDTH, with its boost.
  const CROWD_PEAK = 0.0015, CROWD_FULL = 60, CROWD_CAP = 6, CROWD_FOCUS_WIDTH = 0.4, CROWD_PER_TALK = 5, CROWD_STAY = 2, CROWD_MIN_TALKERS = 2;
  let crowdTalks = 0, crowdHeard = 0;
  let crowdVoices = new Map();
  function restlessness(u) { return u > 0 ? u * u / (1 + u * u) : 0; }
  function crowdFrame(zoom, width) {
    const cw = Math.min(width, CROWD_FOCUS_WIDTH), boost = focusBoost(cw), on = option("onScreen"), cand = [];
    crowds.forEach(function(c, stop) {
      const v = crowdVoices.get(stop), frame = v ? (v.frame = (v.frame || 0) + 1) : 0;
      let at = v && v.at && frame % 6 ? v.at : null;
      if (!at) { at = CENTRE; try { at = placeOfPointSoon(stopPoint(stop)); } catch (e) {} }
      if (!heard(at)) return;
      // A conversation needs two (owner, 2026-12-13: "one traveler seems to
      // run multiple tracks at once"): a lone traveller is silent.
      if (c.n < CROWD_MIN_TALKERS) return;
      const spot = on ? spotOf(at, cw) : { gain: 1, r: 0 }, r = restlessness(c.u);
      const level = CROWD_PEAK * Math.sqrt(Math.min(c.n, CROWD_FULL)) * zoom * spot.gain * (on ? boost : 1);
      if (!v && level < ENGINE_PEAK * AUDIBLE) return;
      cand.push({ stop: stop, c: c, at: at, r: r, level: level, spot: spot.gain });
    });
    // A stop that is talking keeps its voice unless another is twice as loud
    // (CROWD_STAY), so the talk does not hop between stops as people arrive
    // or the map moves (each hop cut a phrase and started a new pair).
    const rank = function(x) { const v = crowdVoices.get(x.stop); return x.level * (v && (v.rec || v.t) ? CROWD_STAY : 1); };
    cand.sort(function(a, b) { return rank(b) - rank(a); });
    const keep = new Set();
    // About one conversation per CROWD_PER_TALK travellers waiting within
    // hearing, all stops together (owner, 2026-12-13: "If there are 5 of them
    // on a bus stop, around one conversation should be played. Not 5"): the
    // loudest stops talk, the rest are silent. The count moves only when the
    // travellers are 0.7 of a conversation past it, so it does not flicker.
    const heardN = cand.reduce(function(a, x) { return a + x.c.n; }, 0), want = heardN / CROWD_PER_TALK;
    if (!(Math.abs(want - crowdTalks) <= 0.7)) crowdTalks = Math.round(want);
    crowdHeard = heardN;
    cand.slice(0, Math.min(CROWD_CAP, Math.max(cand.length ? 1 : 0, crowdTalks))).forEach(function(x) {
      let v = crowdVoices.get(x.stop);
      if (!v) { v = { id: ++synthId, kind: "crowd", frame: 0, stop: x.stop }; crowdVoices.set(x.stop, v); note("crowd"); }
      keep.add(x.stop);
      Object.assign(v, { at: x.at, level: x.level, n: x.c.n, restless: x.r, spot: x.spot, zoom: zoom });
      if (v.rec && v.rec.style !== crowdStyle()) recStop(v);
      if (!v.rec) recVoice(v);
      if (v.frame % 4 === 0 || !v.recSet) recSet(v, x.level, x.r, x.at.pan);
    });
    crowdVoices.forEach(function(v, k) { if (!keep.has(k)) { if (v.rec) recStop(v, true); crowdVoices.delete(k); } });
  }
  function crowdClear() { crowdVoices.forEach(function(v) { if (v.rec) recStop(v); }); crowdVoices.clear(); }
  // ---- Recorded crowds ------------------------------------------------------
  // Recordings of people talking (owner, 2026-12-12: ChatGPT's ElevenLabs
  // takes, "Ok, let's try"; assets/audio/crowd/PROVENANCE.md); silent
  // until they load. The synthesised murmur is gone (owner, 2026-12-13: "why
  // don't we just drop the 'Recorded crowds' off mode"). Only two moods
  // talk, happy and irritated; between them is silence, the worried wait (owner, 2026-12-13: "silence
  // will mean being worried ... change smoothly how much they talk with
  // peaks at both ends and a silent middle"). Each crowd has a happy and an
  // irritated pair of voices, each a random take, at 0.95 to 1.05 times speed
  // (so a take heard at two stops is two voices).
  // The conversation is put together live, phrase by phrase (owner: "please
  // randomize the conversation parts and we can use different length pauses
  // for it as well. Better to stay silent for a while than keep repeating"):
  // the phrases are the stretches between a take's pauses (listed by
  // tools/crowd-audio.cjs). After each phrase or silence the pair decides
  // whether to speak, with the chance exp(-(d/0.28)^2), d the restlessness's
  // distance from its end (0 happy, 1 irritated): always at its end, 4%
  // halfway. Speaking, it says the phrase that followed in the take three
  // times in four (CROWD_RUN_ON), else a random one, but never one it said in
  // the last CROWD_NO_REPEAT_S; with none left it stays silent. Each phrase
  // or silence is followed by a pause of random length, longer for happy
  // talk than for irritated (CROWD_PAUSE_S: 1-3 s and 0.4-1.4 s, owner: "too
  // erratic. It should be slower and more pauses"); a silence lasts 2 s.
  // The talk is heard without its words (owner: "we don't need words, even
  // made up, to make it sound like a talk"), in one of two styles, the
  // developer setting "Crowd voice" (CROWD_VOICE_SETTING):
  // - wall: the take through three 400 Hz lowpass stages, as neighbours
  //   heard through a wall: its melody, rhythm and mood stay; each take's
  //   `wall` gain (tools/crowd-audio.cjs) brings it back to -23 LUFS after
  //   them;
  // - hum, the default (owner, 2026-12-12: "I like the hummed one, it fits
  //   the game audio style"; 2026-12-14, after trying a mumble between the
  //   two: "Let's stay with the hum"): the take's pitch and loudness followed
  //   by a tone shaped by the mood (<take>-hum.ogg, -23 LUFS;
  //   tools/crowd-audio.cjs).
  // The hum is softened above 6 kHz here (owner: "sound a bit
  // clearer"). No room: dry, as out of doors (owner, 2026-12-13: "Could you
  // decrease the reverb so they feel like outside?"). Only the style in use
  // is loaded, decoded at 12 kHz (nothing in either is above 4 kHz), 4.6 MB a
  // 95 s hum.
  // CROWD_REC_GAIN: 6.7 would make a happy crowd as loud as the old murmur
  // at the same level (the murmur measured -40.5 LUFS at level 0.02, a take
  // is -23 LUFS: 10^(-17.5/20) / 0.02 = 6.7). It was twice that, then a
  // quarter of that (owner, 2026-12-13: "The talks anyway are far too loud
  // compared to the cars. Like 4x or something"): 3.35, 12 dB down. An
  // irritated crowd is 3 dB louder (CROWD_MOOD_LEVEL).
  const CROWD_MOODS = ["happy", "irritated"], CROWD_REC_GAIN = 3.35, CROWD_REC_MAX = 0.6, CROWD_MOOD_LEVEL = [1, 1.41], CROWD_TALK_W = 0.28, CROWD_RATE_SPREAD = 0.05;
  const CROWD_NO_REPEAT_S = 75, CROWD_PAUSE_S = [[1, 3], [0.4, 1.4]], CROWD_SILENCE_S = 2, CROWD_RUN_ON = 0.75, CROWD_AHEAD_S = 0.3, CROWD_EDGE_S = 0.04;
  const CROWD_WALL_STAGES = 3, CROWD_HUM_LOWPASS_HZ = 6000, CROWD_DECODE_RATE = 12000;
  const CROWD_VOICE_SETTING = "soundCrowdVoice", CROWD_STYLES = ["wall", "hum"], CROWD_STYLE_DEFAULT = 1;
  const crowdRecs = {}, crowdRecLoading = {}, crowdRecFailed = {}, crowdBuses = {};
  let crowdRecFormat = null;
  function crowdStyleIndex() {
    let v = CROWD_STYLE_DEFAULT;
    try { const s = window.GoodServiceProgress && GoodServiceProgress.setting(CROWD_VOICE_SETTING); if (typeof s === "number") v = s; } catch (e) {}
    return Math.max(0, Math.min(CROWD_STYLES.length - 1, Math.round(v)));
  }
  function crowdStyle() { return CROWD_STYLES[crowdStyleIndex()]; }
  function recordings() {
    const st = crowdStyle();
    if (!crowdRecs[st]) loadCrowdRecordings(st);
    return crowdRecs[st] || null;
  }
  function crowdDecode(c, b) {
    // At 12 kHz where the browser can, else at the context's own rate. The
    // callback form, which every browser has (older Safari has no promise).
    const dec = function(x, data) { return new Promise(function(res, rej) { const p = x.decodeAudioData(data, res, rej); if (p && p.catch) p.catch(rej); }); };
    let off = null;
    try { off = new OfflineAudioContext(1, 1, CROWD_DECODE_RATE); } catch (e) {}
    return off ? dec(off, b.slice(0)).catch(function() { return dec(c, b); }) : dec(c, b);
  }
  function crowdBusFor(c, st) {
    let node = c.createGain(), head = node;
    if (st === "wall") {
      const hz = (window.GOOD_SERVICE_CROWD && window.GOOD_SERVICE_CROWD.wallHz) || 400;
      for (let k = 0; k < CROWD_WALL_STAGES; k++) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = hz; f.Q.value = Math.SQRT1_2; node.connect(f); node = f; }
    } else { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = CROWD_HUM_LOWPASS_HZ; f.Q.value = 0.5; node.connect(f); node = f; }
    node.connect(fxBus);
    return head;
  }
  // The phrases between a take's pauses, with a little of each pause round
  // them (the pauses are digital silence, so the cuts make no click).
  function crowdPhrases(pauses) {
    const out = [], mid = function(q) { return (q[0] + q[1]) / 2; };
    for (let i = 0; i + 1 < pauses.length; i++) {
      const a = Math.max(pauses[i][1] - CROWD_EDGE_S, mid(pauses[i])), e = Math.min(pauses[i + 1][0] + CROWD_EDGE_S, mid(pauses[i + 1]));
      if (e - a > 0.15) out.push([a, e]);
    }
    return out;
  }
  // The copies come in scripts (assets/runtime/audio/crowd/crowd-<style>-
  // <format>.js, base64), which load even in a page opened from a file,
  // where fetching an audio file is refused (owner, 2026-12-13: the game
  // opened from a file played the murmur). The script's hash is in its
  // address, so a new one is never an old cached copy.
  function crowdBundle(key) {
    const d = window.GOOD_SERVICE_CROWD, have = function() { return window.GOOD_SERVICE_CROWD_AUDIO && window.GOOD_SERVICE_CROWD_AUDIO[key]; };
    if (have()) return Promise.resolve(have());
    const b = d.bundles && d.bundles[key];
    if (!b) return Promise.reject(new Error(key));
    return new Promise(function(res, rej) {
      const el = document.createElement("script");
      el.src = d.dir + b[0] + "?v=" + b[1];
      el.onload = function() { if (have()) res(have()); else rej(new Error(key)); };
      el.onerror = function() { rej(new Error(key)); };
      (document.head || document.documentElement).appendChild(el);
    });
  }
  function crowdBytes(b64) {
    const s = atob(b64), a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a.buffer;
  }
  function loadCrowdRecordings(st) {
    const d = window.GOOD_SERVICE_CROWD;
    st = st || crowdStyle();
    if (!d || crowdRecLoading[st] || !ctx || typeof atob !== "function") return;
    crowdRecLoading[st] = true;
    const c = ctx, sx = st === "wall" ? 1 : d.humStretch || 1;
    // Every take of the style in one format: Ogg Opus, or AAC where the
    // browser cannot decode that (Safari before 17, older iOS).
    const all = function(ext) {
      return crowdBundle(st + ext).then(function(data) {
        const got = {}, jobs = [];
        CROWD_MOODS.forEach(function(m) {
          got[m] = [];
          (d.files[m] || []).forEach(function(f) {
            const pauses = (f.pauses || []).map(function(q) { return [q[0] * sx, q[1] * sx]; });  // the hum is slower
            if (!data[f.take]) throw new Error(f.take);
            jobs.push(crowdDecode(c, crowdBytes(data[f.take])).then(function(buf) {
              got[m].push({ buf: buf, k: st === "wall" ? f.wall : 1, take: f.take, phrases: crowdPhrases(pauses) });
            }));
          });
        });
        return Promise.all(jobs).then(function() { crowdRecFormat = ext; try { delete window.GOOD_SERVICE_CROWD_AUDIO[st + ".ogg"]; delete window.GOOD_SERVICE_CROWD_AUDIO[st + ".m4a"]; } catch (e) {} return got; });  // the text is no longer needed
      });
    };
    all(".ogg").catch(function() { return all(".m4a"); }).then(function(got) {
      if (ctx !== c || !CROWD_MOODS.every(function(m) { return got[m].length; })) return;
      CROWD_MOODS.forEach(function(m) { got[m].sort(function(a, b) { return a.take < b.take ? -1 : 1; }); });
      crowdBuses[st] = crowdBusFor(c, st);
      crowdRecs[st] = got;
    }).catch(function() { crowdRecFailed[st] = true; });
  }

  function crowdTalk(r) { return [r, 1 - r].map(function(d) { return Math.exp(-Math.pow(d / CROWD_TALK_W, 2)); }); }
  // What each take has said and when, shared by every pair using it, so a
  // new pair (another stop, or the same one again) does not repeat it.
  const crowdSaid = {};
  let crowdVoicesMade = 0;
  function recVoice(v) {
    crowdVoicesMade++;
    const st = crowdStyle(), set = crowdRecs[st], rate = 1 + (Math.random() * 2 - 1) * CROWD_RATE_SPREAD;
    const pan = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null, out = pan || ctx.createGain(), t = now();
    out.connect(crowdBuses[st]);
    v.rec = { style: st, pan: pan, out: out, rate: rate, layers: CROWD_MOODS.map(function(m, i) {
      const take = set[m][Math.floor(Math.random() * set[m].length)], g = ctx.createGain();
      g.gain.value = 0; g.gain.setValueAtTime(0, t); g.connect(out);
      return { mood: i, g: g, buf: take.buf, k: take.k, take: take.take, phrases: take.phrases, said: crowdSaid[st + take.take] || (crowdSaid[st + take.take] = {}), last: -1, next: t + Math.random(), onUntil: 0, count: 0, srcs: [] };
    }) };
    v.recSet = false;
  }
  // The next phrase to say: the one after the last half the time, else a
  // random one; never one said in the last CROWD_NO_REPEAT_S (-1: none left).
  function recPick(L, at) {
    const fresh = function(i) { return !(L.said[i] > at - CROWD_NO_REPEAT_S); };
    if (L.last >= 0 && L.last + 1 < L.phrases.length && fresh(L.last + 1) && Math.random() < CROWD_RUN_ON) return L.last + 1;
    const free = []; for (let i = 0; i < L.phrases.length; i++) if (fresh(i)) free.push(i);
    return free.length ? free[Math.floor(Math.random() * free.length)] : -1;
  }
  // Schedules what each pair says until CROWD_AHEAD_S from now.
  function recTalk(v, p, t) {
    const rate = v.rec.rate;
    v.rec.layers.forEach(function(L, i) {
      while (L.next < t + CROWD_AHEAD_S) {
        const at = Math.max(L.next, t), pr = CROWD_PAUSE_S[L.mood], pause = pr[0] + Math.random() * (pr[1] - pr[0]);
        // One conversation at a stop: not while the other pair is talking.
        const other = v.rec.layers[1 - i];
        if (other.onUntil > at) { L.next = other.onUntil + pause; continue; }
        const k = Math.random() < p[i] ? recPick(L, at) : -1;
        if (k < 0) { L.next = at + CROWD_SILENCE_S + pause; continue; }
        const ph = L.phrases[k], s = ctx.createBufferSource(), len = (ph[1] - ph[0]) / rate;
        s.buffer = L.buf; s.playbackRate.value = rate; s.connect(L.g); s.start(at, ph[0], ph[1] - ph[0]);
        s.onended = function() { const j = L.srcs.indexOf(s); if (j >= 0) L.srcs.splice(j, 1); try { s.disconnect(); } catch (e) {} };
        L.srcs.push(s); L.said[k] = at; L.last = k; L.count++; L.onUntil = at + len; L.next = at + len + pause;
        // For the passenger figures (maps/passenger-figures.js): display only, nothing is read back.
        if (api.onPhrase) try { api.onPhrase(v.stop, L.mood, at - t, len); } catch (e) {}
      }
    });
  }
  function recSet(v, level, r, pan) {
    const p = crowdTalk(r), t = now();
    v.recTalk = p;
    recTalk(v, p, t);
    v.recGains = v.rec.layers.map(function(L, i) {
      const g = Math.min(CROWD_REC_MAX, level * CROWD_REC_GAIN * CROWD_MOOD_LEVEL[i] * L.k);  // at most CROWD_REC_MAX: peaks under full scale
      L.g.gain.setTargetAtTime(g, t, 0.08);
      return g;
    });
    if (v.rec.pan) v.rec.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan || 0)), t, 0.08);
    v.recSet = true;
  }
  // A voice leaving the talk finishes the phrase it is saying (soft); turned
  // off or changing style, it stops at once.
  function recStop(v, soft) {
    const rec = v.rec, t = now(); v.rec = null; v.recGains = null; v.recTalk = null;
    let end = t;
    rec.layers.forEach(function(L) {
      L.next = Infinity;
      const at = soft ? Math.max(t, L.onUntil) : t; end = Math.max(end, at);
      L.g.gain.setTargetAtTime(0, at, 0.08);
      L.srcs.slice().forEach(function(s) { try { s.stop(at + 0.6); } catch (e) {} });
    });
    setTimeout(function() { try { rec.out.disconnect(); } catch (e) {} }, (end - t) * 1000 + 1000);
  }

  // For listening (tools, renders): one vehicle pulling away from a stop
  // with the game's own physics constants, up to top speed: a bus, or a car
  // of the given length in metres (the car profile's pull).
  function rev(pan, metres) {
    // Scheduled ahead on the audio clock (20 ms steps), so it also renders offline.
    const car = metres > 0, tile = typeof TILE !== "undefined" ? TILE : 34, len = car ? metres * tile / 6 : busLength(), mass = Math.pow(len / busLength(), MASS_EXPONENT);
    const st = { throttle: 0, force: 0, v: 0, size: sizeNote(len), kind: car ? "car" : "bus" }, voice = nodeVoice(pan || 0, st.kind, st), t0 = now();
    let top = 70, pull = 15, jerk = 15, busPull = 15; try { top = MAX_SPEED; pull = busPull = ACCEL; jerk = PULL_AWAY_JERK; } catch (e) {}
    if (car) try { const m = privateCarTraffic.carMotion(); top = m.maxSpeed; pull = m.accel; jerk = m.jerk; } catch (e) {}
    // Pull away to top speed, cruise for CRUISE seconds, then slow to a stop.
    const CRUISE = 2, BRAKE = 2 * tile / 6;
    let speed = 0, a = 0, t = 0, topAt = null, phase = "pull";
    for (; t < 30; t += 0.02) {
      if (phase === "pull") { a = Math.min(pull, a + jerk * 0.02); speed = Math.min(top, speed + a * 0.02); if (speed >= top) { phase = "cruise"; topAt = t; a = 0; } }
      else if (phase === "cruise") { if (t - topAt >= CRUISE) phase = "brake"; }
      else { speed = Math.max(0, speed - BRAKE * 0.02); if (speed <= 0) break; }
      st.throttle = a / pull; st.force = tractionForce(a, speed, mass, phase === "brake", busPull); st.v = speed / top;
      const at = t0 + t;
      voice.oscs.forEach(function(o) { o.frequency.setValueAtTime(engineFreq(st), at); });
      if (voice.pulseLfo) voice.pulseLfo.frequency.setValueAtTime(pulseHz(st), at);
      voice.lp.frequency.setValueAtTime(engineTone(st), at);
      voice.g.gain.setValueAtTime(ENGINE_PEAK * Math.sqrt(Math.min(1, st.force)), at);
    }
    voice.g.gain.setTargetAtTime(0, t0 + t, 0.05);
    voice.oscs.concat(voice.pulseLfo ? [voice.pulseLfo] : []).forEach(function(o) { o.stop(t0 + t + 0.5); });
  }


  // Called often: schedules the band ahead, keeps the levels to the parts
  // and the section, and reads the waiting crowd.
  // ---- The guard ---------------------------------------------------------------
  // Owner, 2026-12-15: once, opening Levels right after a reload on map 2.4,
  // the sound (heard as the chord pad, rising and falling) was "louder than
  // anything, and too loud to listen on headphones" until the page was closed;
  // it did not happen again and its cause is not known. Two safeguards, so it
  // can never be that loud again, and a record of what played if it recurs:
  // - a soft ceiling on the output: straight up to CEILING_KNEE (the loudest
  //   normal play measured, at 100 % volumes and zoomed in, peaked at 0.26),
  //   then rounding off towards CEILING_MAX;
  // - every 250 ms the output's level (and each part's, below): over
  //   RUNAWAY_RMS twice running, it is muted at once, everything
  //   that holds a sound of its own (engine and crowd voices, the engines'
  //   synthesiser, the echoes, the pad) is started afresh, and it comes back
  //   over a second. A second runaway within RUNAWAY_AGAIN_S keeps it muted
  //   until the page is reloaded. What played is kept (`audioIncident` in
  //   localStorage, GoodServiceAudio.incident()) and shown in developer mode.
  // It happened again (owner, 2026-12-17: "in the menu after opening the
  // game on desktop (Firefox)"), and could not be made to happen here, in
  // Firefox or Chromium. Normal play measured since (100 % volumes, 200 %
  // zoom, two minutes of a full network) reached 0.21 on the whole output
  // (one bus pulling away in the middle of the screen), so the whole
  // output's limit (then RUNAWAY_RMS 0.3) cannot be low enough to catch a
  // sound merely far too loud. Each part has a meter of its own as well,
  // tripping at PART_RUNAWAY: about three times the most it reached (music
  // 0.048, effects 0.089) and, for the pad, five times (0.006; it cannot
  // pass about 0.02, its eight voices all at their peak at once). The record
  // says which part it was.
  // The output's limits were set at a lift of 1.8 and rise with it (owner,
  // 2026-12-24: "Keep the guard, raise its limit with the volume"): the
  // runaway limit in proportion (0.3 at 1.8, 0.6 at 3.6: at 100 % volumes
  // and 2x zoom on 5003 the most measured at 3.6 was 0.284, the margin the
  // limit was set with). The ceiling as far as full scale lets it: its knee
  // from 0.5 to 0.7, its top from 0.7 to 0.9. The part meters read before
  // the lift, so they and PART_RUNAWAY are unchanged.
  const GUARD_LIFT = LIFT / 1.8;
  const CEILING_KNEE = 0.7, CEILING_MAX = 0.9, RUNAWAY_RMS = 0.3 * GUARD_LIFT, RUNAWAY_AGAIN_S = 30;
  const PART_RUNAWAY = { pad: 0.03, music: 0.15, effects: 0.27 };
  let loudChecks = {}, lastRunaway = -1e9, guardMuted = false, incident = null;
  // After healGains() puts a gain back, the meters still hold what played
  // before it: their 2048 samples (about 45 ms) and whatever the audio
  // thread has not rendered yet. The guard counts none of it until the sound
  // has run this long past the heal, or a page stalled half a second would
  // run its late tick and the one straight after on the same stale samples
  // and mute a gain already put back (DECISIONS.md 2026-12-22, "A strayed
  // pad bus").
  const GUARD_AFTER_HEAL_S = 0.1;
  let guardFrom = 0;
  function ceilingCurve() {
    const n = 4097, c = new Float32Array(n), room = CEILING_MAX - CEILING_KNEE;
    for (let i = 0; i < n; i++) {
      const x = i * 2 / (n - 1) - 1, a = Math.abs(x);
      c[i] = a <= CEILING_KNEE ? x : Math.sign(x) * (CEILING_KNEE + room * Math.tanh((a - CEILING_KNEE) / room));
    }
    return c;
  }
  // A meter per channel of a node's output.
  function meterOf(node) {
    const split = ctx.createChannelSplitter(2);
    node.connect(split);
    return [0, 1].map(function(ch) { const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, ch); return a; });
  }
  // The louder channel's RMS, of the output or of one part.
  function outputRms(of) {
    const ms = of || meter;
    if (!ms) return 0;
    let top = 0;
    ms.forEach(function(m) {
      const a = new Float32Array(m.fftSize);
      m.getFloatTimeDomainData(a);
      let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i];
      const r = Math.sqrt(s / a.length);
      top = Math.max(top, isFinite(r) ? r : Infinity);
    });
    return top;
  }
  function savedIncident() { try { return JSON.parse(localStorage.getItem("goodService.audioIncident") || "null"); } catch (e) { return null; } }
  function partLevels() {
    const out = {};
    for (const k in partMeters) out[k] = outputRms(partMeters[k]);
    return out;
  }
  function guard() {
    if (!meter || guardMuted || !ctx || ctx.state !== "running" || now() < guardFrom) return;
    const r = outputRms(), parts = partLevels();
    // Two readings running on the same meter (review of #468: one count
    // shared by all of them added up single spikes on different parts).
    const levels = Object.assign({ output: r }, parts), limits = Object.assign({ output: RUNAWAY_RMS }, PART_RUNAWAY);
    let loud = null;
    for (const k in levels) {
      loudChecks[k] = levels[k] > limits[k] ? (loudChecks[k] || 0) + 1 : 0;
      if (!loud && loudChecks[k] >= 2) loud = k;
    }
    if (!loud) return;
    loudChecks = {};
    const t = now(), again = t - lastRunaway < RUNAWAY_AGAIN_S;
    lastRunaway = t;
    master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(0, t);
    incident = snapshot(r, again);
    incident.part = loud; incident.parts = parts;
    try { localStorage.setItem("goodService.audioIncident", JSON.stringify(incident)); } catch (e) {}
    try { console.warn("Good Service sound: a runaway was muted", incident); } catch (e) {}
    afresh();
    if (again) { guardMuted = true; return; }
    master.gain.setValueAtTime(0, t + 0.3); master.gain.linearRampToValueAtTime(0.9, t + 1.3);
  }
  // The gains that hold still, put back if one strays above the most the
  // code ever asks of it (owner, 2026-12-20: the guard's record of a runaway
  // in the menu showed the pad's bus at 0.49 where it is set to 0.003, 44 dB
  // too loud, and the pad all of the music; the swell, the volumes and the
  // engines were as set). The cause was Firefox's start from a gain's
  // default (startBed()); this stays as a safety net for whatever else
  // might do the same. Each tick
  // reads every such gain before the guard does: one over its most, by more
  // than 5 % (the swell's by more than its LFO too), has its automation
  // cleared and is set straight back, quietly and within 250 ms, rather than
  // muted by the guard half a second later. Each time is kept as
  // goodService.audioHeal (developer mode shows it), with how long the
  // sound had run and the browser.
  let healed = null;
  function gainBounds() {
    const out = [];
    if (padBus) out.push(["pad bus", padBus.gain, 0.006 * BAND, function() { return padTarget(); }]);
    if (padSwell) out.push(["pad swell", padSwell.gain, 1.12, function() { return 0.25; }]);
    if (musicBus) out.push(["music volume", musicBus.gain, gainOf(1), function() { return gainOf(musicVolume()); }]);
    if (fxBus) out.push(["effects volume", fxBus.gain, gainOf(1), function() { return gainOf(effectsVolume()); }]);
    if (master) out.push(["master", master.gain, 0.9, function() { return guardMuted ? 0 : 0.9; }]);
    if (lift) out.push(["lift", lift.gain, LIFT, function() { return LIFT; }]);
    return out;
  }
  function healGains() {
    if (!ctx || ctx.state !== "running") return;
    const t = now();
    gainBounds().forEach(function(b) {
      const v = b[1].value;
      if (v <= b[2] * 1.05 + 1e-6) return;
      const back = b[3]();
      b[1].cancelScheduledValues(0); b[1].setValueAtTime(back, t);
      guardFrom = t + GUARD_AFTER_HEAL_S; loudChecks = {};  // a reading before the heal is stale too (review of #491)
      if (b[0] === "pad bus") padSet = { node: padBus, target: back };
      healed = { at: new Date().toISOString(), gain: b[0], value: v, most: b[2], back: back, time: t, tick: watchTicks, build: AUDIO_BUILD, map: mapKeyNow(),
        section: section && section.name, ua: (navigator && navigator.userAgent) || null, count: ((healed && healed.count) || (savedHeal() || {}).count || 0) + 1 };
      try { localStorage.setItem("goodService.audioHeal", JSON.stringify(healed)); } catch (e) {}
      try { console.warn("Good Service sound: a gain strayed and was put back", healed); } catch (e) {}
    });
  }
  function savedHeal() { try { return JSON.parse(localStorage.getItem("goodService.audioHeal") || "null"); } catch (e) { return null; } }
  // What was playing when it ran away.
  function snapshot(r, again) {
    const out = { at: new Date().toISOString(), rms: r, again: again, build: AUDIO_BUILD, map: mapKeyNow(), sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, time: ctx.currentTime, ua: (navigator && navigator.userAgent) || null,
      volumes: { music: musicVolume(), effects: effectsVolume() }, section: section && section.name, tension: tension, chord: chord && chord.name,
      pad: padBus ? { bus: padBus.gain.value, swell: padSwell.gain.value, notes: padVoices.map(function(v) { return v.osc.frequency.value; }) } : null,
      synth: !!synth, engines: [], crowds: [] };
    engineVoices.forEach(function(v) { out.engines.push({ kind: v.kind, synth: !!v.synth, level: v.level, t: v.t ? v.t.slice() : null }); });
    crowdVoices.forEach(function(v, stop) { out.crowds.push({ stop: stop, level: v.level, n: v.n }); });
    return out;
  }
  function afresh() {
    engineVoices.forEach(function(v, key) { engineFree(key, v); });
    crowdClear();
    if (synth) {
      try { synth.disconnect(); } catch (e) {}
      try { synth = new AudioWorkletNode(ctx, "good-service-engines", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }); synth.connect(fxBus); } catch (e) { synth = null; }
    }
    [echo, fxEcho].forEach(function(e) { try { e.disconnect(); } catch (x) {} });
    echo = tapeEcho(musicBus); fxEcho = tapeEcho(fxBus);
    try { padBus.disconnect(); } catch (e) {}
    padVoices.forEach(function(v) { try { v.osc.stop(); } catch (e) {} });
    padVoices = []; padBus = null; padSwell = null; padFilter = null;
    startBed();
  }
  let watchTicks = 0;
  function update() {
    watchTicks++;
    if (!ctx) { if (api.watchCrowds) watch(); return; }  // the figures need the crowds with Sound off too
    healGains();
    wireSpeaker();
    guard();
    devShow();
    schedule();
    levels();
    engines();
    watch();
  }

  // ---- The band ----------------------------------------------------------------
  // A lo-fi road-trip band, after the owner's reference (made on the road,
  // cheap drum machine, warm synth bass, organ and melodica, tape wobble),
  // but every pattern here is our own and every tune is made up on the spot.
  // It plays in sections of a few bars, each choosing its own drum groove,
  // bass line, keys style and melody, so the music keeps changing:
  //   drift  pad, sparse keys, a little melody   (4 bars)
  //   walk   light drums, bass, keys             (8 bars)
  //   ride   full drums, bass, keys, melody      (8 bars)
  //   glide  no drums, bass, melody over the pad (4 bars)
  //   hush   nothing but the stops and the road (8 bars, 21-25 s)
  //   rag    the map's rag (its theme, below; public domain,
  //          maps/rag-phrases.js), a phrase at its own tempo: its melody on
  //          the melodica, its bass, its offbeat chords on the organ, a
  //          light two-beat drum part. After a better score tier, or after
  //          a long calm (RAG_GAP_S, RAG_CALM_S, RAG_CHANCE).
  // When calm the chords are the theme's, one a bar; otherwise the chord
  // moves every two bars (the common-tone network above). Trouble
  // loosens it: drum hits drift off the grid and drop out (the bass stays on
  // it, and no note goes out of tune), and above 0.3 the band leaves it to the pad (drift) until it heals.
  // Bad service is different music, not bad music (owner, 2026-12-20): the
  // drift keeps the map's theme, unfinished. Its chords, but its last bar
  // (the cadence) skipped, so it never resolves; only the opening notes of
  // each phrase, the last left out; a bass that plays beat one or not at all
  // (never late; the bass is never off the grid, and trouble puts no note
  // out of tune: owner, 2026-12-22). When it heals the band comes home: a glide of the whole strain.
  const SECTIONS = {
    drift: { len: 4, pad: 1, drums: 0, bass: 0, keys: 0.5, melody: 0.5, next: ["arc", "glide", "arc"] },
    // The calm band's long arrangement (ARC, below): 32 bars, its levels set
    // every four.
    arc: { len: 32, pad: 1, drums: 0, bass: 0, keys: 0.5, melody: 0, next: ["hush", "glide", "arc", "arc"] },
    walk: { len: 8, pad: 0.35, drums: 0.6, bass: 1, keys: 1, melody: 0, next: ["ride", "arc"] },
    ride: { len: 8, pad: 0, drums: 1, bass: 1, keys: 0.8, melody: 1, next: ["glide", "hush", "arc"] },
    glide: { len: 4, pad: 0.9, drums: 0, bass: 0.8, keys: 0.3, melody: 1, next: ["arc", "arc", "hush"] },
    // Silence but for the stops and the road: a rest from the band.
    // Eight bars (21-25 s, by the climate's tempo): the player thinks
    // (owner, 2026-12-20, after a review: "use silence more").
    // After a rest the long arrangement starts again from the pad alone, so a
    // calm reaches it within a glide and a rest (review of #488).
    hush: { len: 8, pad: 0, drums: 0, bass: 0, keys: 0, melody: 0, next: ["arc"] },
    // A phrase of the map's rag (maps/rag-phrases.js, public domain):
    // its own melody, bass and chords; its length is the phrase's.
    rag: { len: 4, pad: 0, drums: 0.6, bass: 1, keys: 1, melody: 1, next: ["glide", "drift", "arc"] }
  };
  // Passed (owner, 2026-12-24: "after the pass the music should feel more
  // positive and stay that way"): from a map's first tier this visit, a calm
  // band plays only its sections with a beat and the melody's glide, never
  // the pad-alone arrangement, a rest or a drift (settled). Trouble is
  // still the drift; healed, the band is back to these.
  const SETTLED_NEXT = ["walk", "ride", "ride", "glide"];
  // The slowly developing arrangement (owner, 2026-12-22, from the review's
  // chart): eight blocks of four bars, each part's level in each. The pad
  // alone with a little organ; the bass comes in; the drums and the melodica
  // build to the middle; then the band thins back to the pad. Levels are the
  // chart's shades, never above a section's 1. [pad, drums, bass, keys, melody]
  const ARC = [
    [1, 0, 0, 0.49, 0], [0.745, 0, 1, 0.66, 0], [0.49, 0.575, 1, 0.745, 0.575], [0, 1, 1, 1, 0],
    [0, 1, 1, 0.575, 1], [0.49, 0.575, 1, 0.405, 0], [1, 0, 0.66, 0, 0.745], [1, 0, 0, 0.49, 0.405]
  ];
  function arcLevels(block) {
    const a = ARC[Math.min(ARC.length - 1, block)];
    return { pad: a[0], drums: a[1], bass: a[2], keys: a[3], melody: a[4] };
  }
  // Sixteen steps a bar: kick, snare, hat.
  const GROOVES = [
    { k: "x.......x.x.....", s: "....x.......x...", h: "x.x.x.x.x.x.x.x." },
    { k: "x......x..x.....", s: "....x.......x..x", h: "..x...x...x...x." },
    { k: "x.....x...x..x..", s: "....x.......x...", h: "x.xxx.xxx.xxx.xx" },
    { k: "x.......x.......", s: "....x..x....x...", h: "x...x.x.x...x.x." },
    { k: "x..x......x.....", s: "....x.......x.x.", h: "xx.xxx.xxx.xxx.x" }
  ];
  // A bossa nova, for a theme tune that asks for one (Odeon, Tico-Tico:
  // owner, 2026-12-14): the kick and bass on the dotted beat, the rim on the
  // clave's five strokes, soft even eighths on the hat.
  const BOSSA = { k: "x.....x.x.....x.", s: "x..x..x...x..x..", h: "x.x.x.x.x.x.x.x.", rim: true };
  const BOSSA_BASS = [[0, "R", 6], [6, "5", 2], [8, "5", 6], [14, "R", 2]];
  // Swing, for a jazz theme (owner, 2026-12-14): a soft kick on every beat,
  // the rim on two and four, the hat's "ding, ding-a ding", a walking bass;
  // each beat's second eighth falls two thirds of the way through it.
  const SWING = { k: "x...x...x...x...", s: "....x.......x...", h: "x...x.x.x...x.x.", rim: true, swing: true };
  const SWING_BASS = [[0, "R", 4], [4, "3", 4], [8, "5", 4], [12, "8", 4]];
  // A waltz, for a theme in 3/4 (owner, 2026-12-20, after a review: "respect
  // each composition's metre"): twelve steps a bar, the kick on one, the rim
  // on two and three, the bass on one (the root, the fifth every other bar),
  // the organ's chords on two and three: oom-pah-pah.
  const WALTZ = { k: "x...........", s: "....x...x...", h: "x...x.x.x.x.", rim: true };
  // Bass lines: [step, note (R root, 3 third, 5 fifth, 8 octave), length in steps].
  const BASSLINES = [
    [[0, "R", 3], [3, "R", 1], [6, "5", 2], [8, "R", 3], [11, "8", 1], [14, "5", 2]],
    [[0, "R", 6], [8, "5", 4], [12, "3", 2], [14, "5", 2]],
    [[0, "R", 2], [2, "R", 1], [4, "8", 2], [7, "R", 1], [10, "5", 2], [12, "R", 4]],
    [[0, "R", 4], [6, "R", 1], [7, "3", 1], [8, "5", 4], [13, "8", 1], [14, "5", 2]]
  ];
  const KEY_STYLES = ["skank", "arp", "organ"];
  // An arrangement for each climate (owner, 2026-12-21, after a review: "give
  // the three climates different arrangements, not just a different tempo,
  // key and brightness"), while the experiment is on. Each has its own pools
  // of grooves, bass lines and keys styles, which the band draws from one
  // change a section as before; its drum level; its keys' echo; and, for
  // boreal, sections that lean to glides and rests.
  // - temperate, urban dub: the one drop (kick and rim together on beat
  //   three), hats on the offbeats, a deep bass with space in it, the
  //   offbeat chords into a long echo;
  // - mediterranean, electronic bossa: the bossa's dotted kick and clave
  //   rim, soft busy hats, bass on the dotted beat, arpeggios and stabs;
  // - boreal, sparse and atmospheric: a kick on one and little else, long
  //   bass notes, held organ chords and slow arpeggios, few full rides.
  const ARRANGEMENTS = {
    temperate: {
      grooves: [
        { k: "........x.......", s: "........x.......", h: "..x...x...x...x.", rim: true },
        { k: "x.......x.......", s: "........x.......", h: "..x...x...x...x.", rim: true },
        { k: "........x.....x.", s: "........x.......", h: "..x...x...x.x.x.", rim: true }
      ],
      basslines: [
        [[0, "R", 6], [8, "5", 4], [12, "R", 2], [14, "8", 2]],
        [[0, "R", 3], [4, "R", 2], [8, "5", 6], [14, "3", 2]],
        [[2, "R", 4], [8, "R", 2], [10, "5", 4]]
      ],
      keys: ["skank"], keyEcho: 0.65, drums: 0.9, skank: [4, 12]
    },
    mediterranean: {
      grooves: [
        { k: "x.....x.x.....x.", s: "x..x..x...x..x..", h: "x.x.x.x.x.x.x.x.", rim: true },
        { k: "x.....x.x.....x.", s: "x..x...x..x..x..", h: "xxxxxxxxxxxxxxxx", rim: true }
      ],
      basslines: [
        [[0, "R", 6], [6, "5", 2], [8, "5", 6], [14, "R", 2]],
        [[0, "R", 4], [6, "5", 2], [8, "5", 4], [14, "R", 2]],
        [[0, "R", 6], [6, "3", 2], [8, "5", 6], [14, "8", 2]]
      ],
      keys: ["arp", "skank"], keyEcho: 0.3, drums: 0.85
    },
    boreal: {
      grooves: [
        { k: "x...............", s: "................", h: "....x.......x..." },
        { k: "x.........x.....", s: "............x...", h: "........x.......", rim: true }
      ],
      basslines: [
        [[0, "R", 14]],
        [[0, "R", 8], [8, "5", 8]],
        [[0, "R", 12], [12, "8", 4]]
      ],
      keys: ["organ", "arp"], keyEcho: 0.55, drums: 0.6, arpEvery: 4,
      next: { walk: ["glide", "drift", "hush", "ride"], ride: ["glide", "walk", "hush"], glide: ["hush", "drift", "walk", "glide"] }
    }
  };
  // None in trouble (from 0.3, where the theme plays unfinished: a drift for
  // tension starts with the plain band's pools) nor in the homecoming: both
  // are the plain band's, pools, drums and keys (reviews of #480).
  function arrangement() { return option("arrange") && !(section && section.home) && level() < 0.3 ? ARRANGEMENTS[climateId] || null : null; }
  const PENTA = [0, 2, 4, 7, 9];
  // The band's level against the cues (owner, 2026-12-09: "it could be
  // quieter too"): about 6 dB under the first band.
  const BAND = 0.5;
  let stepS = 60 / 84 / 4, seqOrigin = 0, nextStep = 0, section = null, sectionBar = 0, nextSection = null;
  let plan = null, ragNow = null, ragIndex = 0, lastRagAt = -1e9, homeDue = false;
  const RAG_GAP_S = 150, RAG_CHANCE = 0.2;
  function rags() { return Array.isArray(window.GOOD_SERVICE_RAGS) ? window.GOOD_SERVICE_RAGS : []; }
  let groove = GROOVES[0], bassline = BASSLINES[0], keyStyle = "skank", motif = null, chordHeldUntil = 0, drumBus = null;
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  // Steps in the band's bar: 16 (4/4), or 12 (3/4) while a waltz is the
  // map's theme. A rag section keeps 16: its phrase has its own timing.
  let barLen = 16, barPos = 0;
  function metre() { return themeOn() && theme.waltz ? 12 : 16; }
  function barS() { return stepS * barLen; }
  function nextEighth(t) { if (!seqOrigin) return t; const e = stepS * 2; return seqOrigin + Math.ceil((t - seqOrigin) / e) * e; }
  function retime() {
    const s2 = 60 / (dj && dj.bpm || climate.bpm) / 4;
    if (ctx && seqOrigin) { seqOrigin = seqOrigin + nextStep * stepS - nextStep * s2; }
    stepS = s2;
  }
  // ---- The map's theme --------------------------------------------------------
  // One rag per map (owner, 2026-12-10: "once we decide to use one, we could
  // use it as a motive multiple times ... Maybe one song per map"). The map's
  // place in the course picks it (consecutive maps differ). While calm
  // (tension under 0.3) the band takes from its first strain, at half speed
  // (a rag bar of 2/4 becomes a band bar):
  // - harmony: the chord of each of its eight bars, one a bar, in turn;
  // - melody: the melodica's phrases are the tune of the bar now sounding,
  //   plain, thinned, or (now and then) the generated motif fitted to it;
  // - comping: the skank keys hit where the rag's left hand does.
  // The phrase itself, at its own tempo, is the reward: a better score tier
  // on the map, or a long calm (RAG_CALM_S with the tension under 0.3,
  // lastTenseAt; it read the old trouble events' clock, gone since
  // 2026-12-12, which threw in every bar after a calm 150 s and left the
  // band repeating one bar: owner, 2026-12-14, "the music tends to stuck in a
  // short loop").
  let theme = null, themeBar = 0, themeVariant = "plain", lastTenseAt = -1e9, barErrors = 0, wasTense = false;
  let stepErrors = 0, lastStepError = null;  // a step that threw (it is skipped; for the checks)
  const RAG_CALM_S = 90;
  function themeOn() { return !!theme && part("theme"); }
  function themeNow() { return themeOn() && level() < 0.3; }
  // Trouble: the theme unfinished (the drift, above).
  function themeFragment() { return themeOn() && level() >= 0.3; }
  // The theme revealed (owner, 2026-12-22, after a review: "the full
  // historical melody should feel like a revelation when it eventually
  // appears"). On a fresh map the calm band plays only the opening notes of
  // each phrase; after half the reveal time the first bar of each pair; after
  // the reveal time the whole strain, brought in at the next section by the
  // whole band (a homecoming). The time is a minute of calm per bus of the
  // map's fleet, 1 to 5 minutes (owner: "differ it by the map size"). Only
  // calm counts; trouble pauses it. Once revealed the tune stays whole for the
  // visit; a medal (it plays the map's tune in full) or developer mode's pick
  // reveals it at once. The natural rag, the map's tune in full at its own
  // tempo, waits for the reveal.
  // calmBar: the bar now playing, credited at the next boundary if the
  // mood is calm at both its ends (review of #486: count only elapsed calm).
  let calmS = 0, calmBar = 0, revealed = false, revealing = false;
  function resetReveal() { calmS = 0; calmBar = 0; revealed = false; revealing = false; }
  function fleet() {
    try { const lv = sessionLevelPicks[currentLevelIndex], b = Number(lv && lv.buses); if (b > 0) return Math.min(5, b); } catch (e) {}
    return 3;
  }
  function revealS() { return 60 * fleet(); }
  // 0: opening notes, 1: half phrases, 2: whole.
  function themeStage() {
    if (revealed || themePick() > 0) return 2;
    // Free play: by the form's part (the build's first parts; the DJ set, below).
    if (dj) return dj.block && dj.block.stage != null ? dj.block.stage : 2;
    return calmS < revealS() / 2 ? 0 : 1;
  }
  function courseRank(id) {
    try {
      const ids = []; MAP_LIBRARY.forEach(function(level) { level.forEach(function(p) { const m = /map-(\d+)/.exec(p); if (m) ids.push(m[1]); }); });
      return ids.indexOf(String(id));
    } catch (e) { return -1; }
  }
  // tune: the bar's on-beat tune notes, for a piece whose left hand plays
  // no full chords (open fifths, a bass line: tuneHarmony in its phrase).
  function chordOfBar(bass, chords, tune) {
    const count = {};
    bass.forEach(function(n) { const pc = ((n[1] % 12) + 12) % 12; count[pc] = (count[pc] || 0) + 2; });
    chords.forEach(function(c) { c[1].forEach(function(m) { const pc = ((m % 12) + 12) % 12; count[pc] = (count[pc] || 0) + 1; }); });
    (tune || []).forEach(function(n) { const pc = ((n[1] % 12) + 12) % 12; count[pc] = (count[pc] || 0) + 1; });
    const pcs = Object.keys(count).map(Number);
    if (!pcs.length) return null;
    const has = function(p) { return count[((p % 12) + 12) % 12] > 0; };
    // The root: the note the others make a triad (and seventh) over.
    let root = pcs[0], best = -1;
    pcs.forEach(function(r) {
      const sc = (has(r + 4) || has(r + 3) ? 2 : 0) + (has(r + 7) ? 2 : 0) + (has(r + 10) ? 1 : 0) + (bass.length && ((bass[0][1] % 12) + 12) % 12 === r ? 0.5 : 0);
      if (sc > best) { best = sc; root = r; }
    });
    // No triad (a unison run, passing notes only): the bar keeps the chord
    // around it.
    if (best < 3) return null;
    let r0 = root; while (r0 < 43) r0 += 12; while (r0 > 54) r0 -= 12;
    // Chord tones only (passing notes left out), one third, at most three.
    const iv = function(pc) { return ((pc - root) % 12 + 12) % 12; };
    const third = (count[(root + 4) % 12] || 0) >= (count[(root + 3) % 12] || 0) ? 4 : 3;
    const ORDER = [third, 7, 10, 11, 9, 2];
    const others = pcs.filter(function(p) { return ORDER.indexOf(iv(p)) >= 0; }).sort(function(a, b) { return ORDER.indexOf(iv(a)) - ORDER.indexOf(iv(b)); }).slice(0, 3)
      .map(function(p) { const i = ((p - root) % 12 + 12) % 12; return r0 + i + (i < 5 ? 12 : 0); }).sort(function(a, b) { return a - b; });
    // Four notes, like the other chords (the pad has a voice pair for each).
    const notes = [r0].concat(others);
    [r0 + 12, r0 + 19, r0 + 24].forEach(function(m) { if (notes.length < 4 && notes.indexOf(m) < 0) notes.push(m); });
    return { name: "theme", mood: 0, notes: notes.sort(function(a, b) { return a - b; }) };
  }
  // A tune's bar is r.bar steps (8, two beats, unless it says otherwise: a
  // waltz has 12). Two beats at half speed fill a band bar of four; a longer
  // bar lends the band its chord and its first two beats of tune. A waltz's
  // bar is the band's bar in 3/4, all three beats, at the band's beat.
  function buildTheme(r) {
    const lead = r.lead || 0, L = r.bar || 8, harmony = [], cells = [], comp = [], bassCells = [];
    // scale: band steps a tune step lasts; span: the tune steps a band bar holds.
    const waltz = !!r.waltz && L === 12, scale = waltz ? 1 : 2, span = waltz ? 12 : 8;
    const inBar = function(b) { const lo = (b + lead) * L; return function(n) { return n[0] >= lo && n[0] < lo + L; }; };
    for (let b = 0; b < 8; b++) {
      const lo = (b + lead) * L, bass = r.bass.filter(inBar(b)), ch = r.chords.filter(inBar(b));
      harmony.push(chordOfBar(bass, ch, r.tuneHarmony ? r.melody.filter(inBar(b)).filter(function(n) { return r.tuneHarmony === "all" || n[0] % 4 === 0; }) : null));
      cells.push(r.melody.filter(inBar(b)).filter(function(n) { return n[0] - lo < span; }).map(function(n) { return [n[0] - lo, n[1], n[2]]; }));
      comp.push(ch.map(function(c) { return (c[0] - lo) * scale; }));
      bassCells.push(bass.filter(function(n) { return n[0] - lo < span; }).map(function(n) { return [(n[0] - lo) * scale, n[1], Math.max(1, n[2]) * scale]; }));
    }
    // A bar without its own chord keeps the one before (the first, the first found).
    const first = harmony.find(Boolean) || CHORDS[0];
    for (let b = 0; b < 8; b++) if (!harmony[b]) harmony[b] = b ? harmony[b - 1] : first;
    const top = Math.max.apply(null, r.melody.map(function(n) { return n[1]; }));
    return { rag: r, harmony: harmony, cells: cells, comp: comp, bassCells: bassCells, octave: top + djShift + djMod > 86 ? -12 : 0, waltz: waltz, scale: scale };
  }
  // A tune's name, composer and year (a traditional tune has none).
  function tuneName(r) { return r.title + " (" + (r.composer || "Scott Joplin") + (r.year ? ", " + r.year : "") + ")"; }
  // Developer mode can pick any tune as the theme, to hear how each fits
  // (owner, 2026-12-12); 0 is the map's own.
  // Saved as the tune's id, not its place in the list, so a change to the
  // catalogue never turns one pick into another (review of #485). A saved
  // number (the place, before) or an id no longer in it is the map's own.
  const THEME_SETTING = "soundThemeTune";
  function themePick() {
    let v = null; try { v = window.GoodServiceProgress && GoodServiceProgress.setting(THEME_SETTING); } catch (e) {}
    if (typeof v !== "string") return 0;
    const i = rags().findIndex(function(r) { return r.id === v; });
    return i < 0 ? 0 : i + 1;
  }
  // The tune the band takes for the map now open (or the one developer mode picked).
  function themeTune() {
    const list = rags(); let id = null;
    try { id = currentMapId(); } catch (e) {}
    const rank = courseRank(id), pickNo = themePick();
    // Free play: the DJ set's track (developer mode's pick still wins).
    if (dj && dj.tune && !pickNo) return dj.tune;
    // A course map's tune is the one docs/THEME_MATCHING.md gives it (maps/theme-tunes.js;
    // owner, 2026-12-14); any other map, its catalogue rank's.
    const named = window.GOOD_SERVICE_THEME_TUNES && GOOD_SERVICE_THEME_TUNES[id];
    const own = named && list.find(function(r) { return r.id === named; }) || (list.length && rank >= 0 ? list[rank % list.length] : null);
    return pickNo ? list[pickNo - 1] : own || null;
  }
  // After a pass a minor tune plays in major (owner, 2026-12-26: on 2005,
  // Old French Song, "the music is still sad after pass+gold"; chose "the
  // tune turns major" over the band leaving the tune). Every tune is stored
  // in D or D minor (tools/rag-phrases.cjs `shift`), so its minor degrees
  // are F, Bb and C: each a semitone up, in the melody, the bass and the
  // chords (D minor to D, G minor to G, A minor to A; A7 stays). The tune
  // played whole after the sting, and the band's sections after it, are in
  // major for as long as the map stays passed.
  function minorTune(r) { return !!r && /m$/.test(r.key || ""); }
  const majorTunes = new Map();
  function majorTune(r) {
    if (majorTunes.has(r)) return majorTunes.get(r);
    const up = function(m) { const pc = ((m - 2) % 12 + 12) % 12; return pc === 3 || pc === 8 || pc === 10 ? m + 1 : m; };
    const note = function(n) { return [n[0], up(n[1])].concat(n.slice(2)); };
    const out = Object.assign({}, r, { major: true, melody: r.melody.map(note), bass: r.bass.map(note),
      chords: r.chords.map(function(c) { return [c[0], c[1].map(up)].concat(c.slice(2)); }) });
    majorTunes.set(r, out);
    return out;
  }
  function readTheme() {
    const r = themeTune();
    theme = r ? buildTheme((settled || djMajor) && minorTune(r) ? majorTune(r) : r) : null;
    themeMain = theme;
    themeBar = 0;
  }
  // Passed or not: a minor theme changes mode with it, at the same bar.
  function settle(v) {
    if (settled === v) return;
    settled = v;
    if (theme && minorTune(themeTune())) { const bar = themeBar; readTheme(); themeBar = bar; }
  }
  // ---- Free play: a DJ set ------------------------------------------------------
  // Owner, 2026-12-25: "We need tune, but not one. As the play may last long,
  // it need to be like a DJ set, which never gets boring and tunes aren't
  // randomly played, but there's some continuity. Maybe we could give the DJ
  // some extra powers to alter the music further."
  // On a free-play map the band plays the whole catalogue as a set, a tune a
  // track of four and a quarter to five and a half minutes (owner, the same
  // day: "we could stick to one track longer than around 3 mins. I don't
  // want it to be too busy"):
  // - a track has a form of its tune's genre (Free play: the track's form,
  //   below; docs/DJ_FORMS.md): a classic rag's strains and trio, a stomp's
  //   solos and breaks, the head arrangement's drop first and last, a waltz
  //   chain, a dub version..., or the build every track once had (the tune by
  //   stages, a breakdown, the drop, an outro); the next track comes in on
  //   the beat, the filter open again;
  // - the order (owner, the same day: "some treated like a main theme and
  //   some very rarely chosen, so there's always some surprise. The main
  //   theme could last around a real time hour"; then, "time to 45 min and a
  //   little lighter"): a main theme, 45 minutes of playing time (DJ_ERA_S;
  //   the bars the band played, so a hidden tab or a closed game does not
  //   count; kept for the map; an "hour" below), back every third track on
  //   average but not regularly (owner: "every 3 tracks on average, but not
  //   regularly": gaps of 2, 3 and 4 tracks, each three in a seeded order)
  //   and different each time (another form, another key, a tempo up or
  //   down, every other return from its middle part on); between, a medium rotation of
  //   DJ_MEDIUM tunes of the map's climate close to the main theme (the hour
  //   before's main theme among them), each about twice an hour, chosen by
  //   the set's energy (DJ_WAVE: warm up, build, peak, cool down; a tune's
  //   energy is its notes a bar, as a rank), a groove close to the last one's
  //   (a waltz in a trough) and how long since it played; about one track in
  //   eight a rare one, any other tune, the longest unheard first, so each
  //   comes round once in many hours. In the last DJ_GUEST_S of the hour the
  //   next main theme sits in once as a guest, then takes over. The first
  //   main theme is the map's own (maps/theme-tunes.js, the most complex of
  //   its climate's tunes no course map plays: free maps are the biggest),
  //   the later ones its climate's others in a seeded order. The choices are
  //   seeded by the map, the hour and the track: a planned set, not a draw;
  //   the place in it is kept (localStorage goodService.freeSet.<map>), so
  //   the next visit or a reload carries on with the next track;
  // - the DJ's powers: the key (each tune moved, at most a fourth or fifth,
  //   into the key the last played in or a fifth from it: a harmonic mix;
  //   the engines keep the city's key), the tempo (the climate's, 5 % down
  //   to 5 % up with the track's energy, eased a bpm a bar), the filter (a
  //   low-pass on the music: opened through the breakdown, closed through
  //   the outro, dipped in a dub version), the loop and the drop, and the
  //   echo throw.
  // A set does not stop: a rest (hush) is a glide here.
  // Trouble still wins: from 0.3 the drift, the track's tune unfinished; the
  // DJ's moves wait for a calm section's end. A pass (ahead of the planner,
  // maps/free-play-rival.js) is a pass's: the sting, then the drop.
  const DJ_WAVE = [0.2, 0.4, 0.6, 0.8, 0.95, 0.65, 0.35];
  function freePlay() { try { return typeof isFreePlay === "function" && !!isFreePlay(); } catch (e) { return false; } }
  function djOpen() { return ctx ? Math.min(18000, ctx.sampleRate / 2 - 200) : 18000; }
  const PITCH = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };
  // A tune's key as its major (a minor key's relative major), 0-11.
  function tuneKey(r) {
    const m = /^([A-G][b#]?)(m?)$/.exec((r && r.key) || "C"), pc = m && m[1] in PITCH ? PITCH[m[1]] : 0;
    return m && m[2] ? (pc + 3) % 12 : pc;
  }
  // Steps apart on the circle of fifths.
  function fifthsApart(a, b) { const d = (((a - b) * 7) % 12 + 12) % 12; return Math.min(d, 12 - d); }
  // The DJ's move for a tune after one played in key prev: the smallest, into
  // prev or a fifth from it (the same key a little dearer than a fifth: a
  // set that changes key). The first track plays as written.
  function djShiftFor(r, prev) {
    if (prev == null) return 0;
    const k = tuneKey(r); let best = 0, cost = Infinity;
    for (let s = -5; s <= 6; s++) {
      const gap = fifthsApart((k + s + 12) % 12, prev);
      if (gap > 1) continue;
      const c = Math.abs(s) + (gap === 0 ? 0.6 : 0);
      if (c < cost) { cost = c; best = s; }
    }
    return best;
  }
  function grooveOf(r) { return r.waltz ? "waltz" : r.groove || "straight"; }
  function grooveGap(a, b, trough) {
    if (a === b) return 0;
    if (a === "waltz" || b === "waltz") return trough ? 0.8 : 2.5;
    const pair = [a, b].sort().join("+");
    return { "straight+swing": 0.6, "bossa+straight": 0.8, "bossa+swing": 1 }[pair] || 1;
  }
  function composerOf(r) { return String(r.composer || "").split(" and ")[0]; }
  // A tune's energy: its rank by notes a bar (a swing or bossa groove counts
  // as a note more), 0 the sparest, 1 the busiest.
  function energies() {
    const list = rags(), raw = function(r) { return r.melody.length / Math.max(1, r.steps / (r.bar || 8)) + (r.groove === "swing" || r.groove === "bossa" ? 1 : 0); };
    const by = list.slice().sort(function(a, b) { return raw(a) - raw(b) || (a.id < b.id ? -1 : 1); });
    const out = {}; by.forEach(function(r, i) { out[r.id] = by.length > 1 ? i / (by.length - 1) : 0.5; });
    return out;
  }
  function seeded(seed) {
    let a = seed >>> 0;
    return function() { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const DJ_ERA_S = 2700, DJ_GUEST_S = 900, DJ_MAIN_EVERY = 3, DJ_MEDIUM = 6, DJ_RARE = 1 / 8, DJ_TRACK_S = 270;
  function djFamily(clim) {
    const F = window.GOOD_SERVICE_TUNE_FAMILIES || {}, ids = rags().map(function(r) { return r.id; });
    const own = (F[clim] || []).filter(function(id) { return ids.indexOf(id) >= 0; });
    return own.length >= DJ_MEDIUM + 2 ? own : ids;
  }
  function djHash(mapId, a, b) { return ((Number(mapId) || 1) * 2654435761 + (a || 0) * 40503 + (b || 0) * 97) >>> 0; }
  // The main theme of each hour: the map's own first, then its climate's
  // other tunes in a seeded order, round again.
  function djMains(mapId, clim) {
    const fam = djFamily(clim), named = window.GOOD_SERVICE_FREE_THEMES && GOOD_SERVICE_FREE_THEMES[mapId];
    const first = fam.indexOf(named) >= 0 ? named : fam[0], rest = fam.filter(function(id) { return id !== first; }), rnd = seeded(djHash(mapId, 7));
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), x = rest[i]; rest[i] = rest[j]; rest[j] = x; }
    return [first].concat(rest);
  }
  function djMain(mapId, clim, era) { const m = djMains(mapId, clim); return m[era % m.length]; }
  // An hour's medium rotation: the hour before's main theme, then its
  // climate's tunes closest to the main theme in groove and energy.
  function djMediumFor(mapId, clim, era) {
    const list = rags(), byId = function(id) { return list.find(function(r) { return r.id === id; }); }, E = energies();
    const main = byId(djMain(mapId, clim, era)), next = djMain(mapId, clim, era + 1), out = [];
    if (era > 0) { const old = djMain(mapId, clim, era - 1); if (old !== main.id && old !== next) out.push(old); }
    djFamily(clim).filter(function(id) { return id !== main.id && id !== next && out.indexOf(id) < 0; })
      .map(function(id) { const r = byId(id); return { id: id, c: grooveGap(grooveOf(main), grooveOf(r), false) + Math.abs(E[id] - E[main.id]) * 2 + (composerOf(r) === composerOf(main) ? 0.3 : 0) }; })
      .sort(function(a, b) { return a.c - b.c || (a.id < b.id ? -1 : 1); })
      .forEach(function(x) { if (out.length < DJ_MEDIUM) out.push(x.id); });
    return out;
  }
  // Whether the set's track t is a main theme's: the first, then gaps of 2,
  // 3 and 4 tracks, each three shuffled by the map (counted through the
  // whole set, not from each hour: a new hour would start with its main
  // theme and come back sooner).
  function djMainAt(mapId, era, t) {
    let at = 0, k = 0;
    while (at < t) {
      const bag = [2, 3, 4], rnd = seeded(djHash(mapId, era + 11, Math.floor(k / 3)));
      for (let i = 2; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), x = bag[i]; bag[i] = bag[j]; bag[j] = x; }
      at += bag[k % 3]; k++;
    }
    return at === t;
  }
  // The set's state: era (the hour), eraS (its seconds played), t (its
  // tracks), n (all tracks), seen (each tune's last track n), guests, mainN.
  function djFresh() { return { era: 0, eraS: 0, t: 0, n: 0, seen: {}, guests: 0, lastGuest: -9, mainN: 0, prev: null, form: null, mainForm: null }; }
  // The next track: { id, kind: "main" | "medium" | "rare" | "guest" }, the state moved on.
  function djNext(st, mapId, clim) {
    if (st.eraS >= DJ_ERA_S) { st.era++; st.eraS = 0; st.t = 0; st.guests = 0; st.lastGuest = -9; st.mainN = 0; }
    const list = rags(), byId = function(id) { return list.find(function(r) { return r.id === id; }); }, E = energies();
    const rnd = seeded(djHash(mapId, st.era + 1, st.t + 1)), main = djMain(mapId, clim, st.era), next = djMain(mapId, clim, st.era + 1);
    const prev = st.prev && byId(st.prev), ago = function(id) { return id in st.seen ? st.n - st.seen[id] : 1e6; };
    let id, kind;
    // The main theme every two to four tracks, and twice an era at the least:
    // whole pieces are long (owner, 2026-12-29), so past the era's middle
    // one heard only once comes back next.
    if ((djMainAt(mapId, 0, st.n) || st.mainN < 2 && st.eraS >= DJ_ERA_S / 2) && st.prev !== main) { id = main; kind = "main"; }
    else if (next !== main && st.eraS >= DJ_ERA_S - DJ_GUEST_S && st.guests < 1 && st.prev !== next) { id = next; kind = "guest"; }
    else if (rnd() < DJ_RARE * DJ_MAIN_EVERY / (DJ_MAIN_EVERY - 1)) {
      const med = djMediumFor(mapId, clim, st.era);
      const rare = list.map(function(r) { return r.id; }).filter(function(x) { return x !== main && x !== next && med.indexOf(x) < 0 && x !== st.prev; })
        .sort(function(a, b) { return ago(b) - ago(a) || (a < b ? -1 : 1); });
      id = rare[Math.floor(rnd() * Math.min(4, rare.length))]; kind = "rare";
    } else {
      const med = djMediumFor(mapId, clim, st.era).filter(function(x) { return x !== st.prev; });
      const es = med.map(function(x) { return E[x]; }).sort(function(a, b) { return a - b; });
      const target = DJ_WAVE[st.n % DJ_WAVE.length], aim = es[Math.min(es.length - 1, Math.round(target * (es.length - 1)))];
      let cost = Infinity;
      med.forEach(function(x) {
        const r = byId(x), a = ago(x);
        const c = Math.abs(E[x] - aim) * 2 + (prev ? grooveGap(grooveOf(prev), grooveOf(r), target < 0.45) + (composerOf(prev) === composerOf(r) ? 0.5 : 0) : 0) +
          (a <= 3 ? 3 : a <= 6 ? 1 : 0) + rnd() * 0.35;
        if (c < cost) { cost = c; id = x; }
      });
      kind = "medium";
    }
    if (kind === "guest") { st.guests++; st.lastGuest = st.t; }
    const form = djFormFor(st, mapId, id, kind, clim);
    st.form = form; if (kind === "main") st.mainForm = form;
    const out = { id: id, kind: kind, era: st.era, ret: kind === "main" ? st.mainN : -1, form: form };
    if (kind === "main") st.mainN++;
    st.seen[id] = st.n; st.n++; st.t++; st.prev = id;
    return out;
  }
  // For the checks: the first tracks of a fresh set, three minutes each.
  function djPlan(mapId, tracks, clim) {
    const st = djFresh(), out = [];
    for (let i = 0; i < tracks; i++) {
      const x = djNext(st, String(mapId), clim || climateId), r = rags().find(function(t) { return t.id === x.id; });
      const f = r ? djExpand(x.form, r, djBpm(r, x.ret, clim || climateId)) : null, from = f ? djStartPart(f, x.ret).at : 0;
      // Its playing time: a short edit's from where it starts.
      x.edit = from > 0;
      x.secs = f ? Math.round(f.parts.reduce(function(a, p) { return a + (p.at >= from ? p.secs : 0); }, 0)) : DJ_TRACK_S;
      x.parts = f ? f.parts.map(function(p) { return p.k; }) : [];
      out.push(x); st.eraS += x.secs;
    }
    return out;
  }
  // ---- Free play: the track's form ----------------------------------------------
  // Owner, 2026-12-27: every track had one shape (the tune coming in, the
  // breakdown at bar 60, the drop, the outro), "heavy, predictable"; wanted
  // "different order/share/length of the tune sections. For example the
  // drop could occur at the start and then at the end with solos in
  // between, like some Brazilian songs do", "even more of them. But not
  // randomly, maybe do some research first". So a track has a form, taken
  // from how its tune's genre is played (docs/DJ_FORMS.md, with the
  // research): a list of parts, each eight bars unless it says otherwise.
  // - intro (how: tail, the tune's last four bars; vamp, its first chord,
  //   rhythm only; bass, the bass alone; fanfare, four marcato bars; free,
  //   pad and arpeggio, slower);
  // - the parts that play the piece's next section as written, eight bars a
  //   section (DJ_SEC_PARTS): head (the tune at half speed, in its voice),
  //   drop (as written: the rag section), trio (in the subdominant, softer,
  //   on the organ), contrast (a minor tune in its major, a major one in the
  //   subdominant, the band thinner), shout (the full band, melodica and
  //   organ in octaves);
  // - band: the band's own sections (arc, walk, ride, glide), over the
  //   section just heard, its melody cut or out, so it covers none; stage:
  //   the tune's head coming in by stages;
  // - the repeats, the section just heard again (DJ_REPEAT_PARTS): vari (a
  //   variation by the listener's ear; busy: more of it), trade (four bars
  //   each, a, b, or a voice and the drums, a line over its chords), brk
  //   (the break strain: the band's hits answered by the drums), version
  //   (the dub: bass and drums, parts dropped two bars at a time, fragments
  //   into the echo, the filter dipping);
  // - the endings, the last section's bars: tag (its last two bars three
  //   times), coda (its last four, slowing), fade (its last two again and
  //   again, thinning), stinger (one chord), outro (the filter closing, the
  //   echo throw); loop (the breakdown).
  // voice: melodica (the default), organ, arp (the triangle). again: the
  // parts played again, before part againAt, until the piece's every section
  // has its part and the track lasts DJ_FORM_MIN_S (djExpand). tempo: the
  // part's tempo against the track's (ease: bpm a bar towards it); accel: the
  // form gathers that much speed over its length. No solos (owner,
  // 2026-12-29, after hearing each part alone: the variations and trading
  // fours stay, the solos and the walking bass go).
  const DJ_FORM_MIN_S = 240, DJ_FORM_MAX_S = 480;
  const DJ_VOICES = ["melodica", "organ", "arp", "bass"];
  const DJ_FORMS = {
    classic: { name: "Classic rag", big: true, againAt: 6, again: [["vari", { busy: 1 }], ["head"]],
      parts: [["intro", { how: "tail" }], ["head"], ["vari"], ["vari", { voice: "organ" }], ["vari", { voice: "arp" }], ["head"], ["trio"], ["trio", { voice: "melodica" }], ["drop"], ["drop"], ["shout"], ["stinger"]] },
    march: { name: "March", big: true, againAt: 5, again: [["vari", { voice: "melodica" }]],
      parts: [["intro", { how: "fanfare" }], ["head"], ["head", { voice: "organ" }], ["vari", { voice: "organ" }], ["vari", { voice: "arp" }], ["trio"], ["trio", { voice: "arp" }], ["brk"], ["shout", { mod: 5 }], ["brk"], ["shout", { mod: 5 }], ["stinger"]] },
    stomp: { name: "Stomp", big: true, againAt: 8, again: [["head", { voice: "arp" }], ["trade", { a: "arp", b: "drums" }]],
      parts: [["intro", { how: "vamp" }], ["head"], ["drop"], ["head", { voice: "organ" }], ["trade", { a: "melodica", b: "drums" }], ["head", { voice: "arp" }], ["trade", { a: "organ", b: "drums" }], ["shout"], ["drop"], ["tag"], ["stinger"]] },
    headsolos: { name: "Drops around the strains", againAt: 6, again: [["head", { voice: "organ" }], ["trade", { a: "organ", b: "drums" }]],
      parts: [["drop"], ["drop"], ["head", { voice: "arp" }], ["head"], ["head", { voice: "organ" }], ["trade", { a: "melodica", b: "arp" }], ["head"], ["drop"], ["drop"], ["tag"]] },
    stride: { name: "Stride", big: true, againAt: 5, again: [["vari", { voice: "organ", busy: 1 }], ["head", { voice: "arp" }]],
      parts: [["intro", { how: "tail" }], ["head"], ["drop"], ["vari", { busy: 1 }], ["shout"], ["trade", { a: "organ", b: "melodica" }], ["trade", { a: "melodica", b: "organ" }], ["drop"], ["shout"], ["tag"], ["stinger"]] },
    // AABBACCA, then the second time through (the segunda volta), varied.
    choro: { name: "Choro", againAt: 8, again: [["vari", { voice: "organ" }], ["head", { voice: "arp" }], ["contrast", { voice: "melodica" }]],
      parts: [["intro", { how: "tail" }], ["drop"], ["vari"], ["head"], ["vari", { voice: "arp" }], ["head"], ["contrast", { voice: "organ" }], ["contrast", { voice: "arp" }], ["drop"], ["stinger"]] },
    bossa: { name: "Bossa", gentle: true, againAt: 5, again: [["head", { voice: "organ" }], ["vari", { voice: "organ" }], ["head"]],
      parts: [["intro", { how: "bass" }], ["head"], ["head", { voice: "arp" }], ["vari", { voice: "arp" }], ["head"], ["head"], ["drop"], ["fade"]] },
    // A chain of waltzes, the first returning at the end.
    waltz: { name: "Waltz chain", gentle: true, againAt: 7, again: [["head", { voice: "organ" }], ["vari"], ["contrast", { voice: "arp" }], ["head"]],
      parts: [["intro", { how: "free", n: 8, tempo: 0.9, ease: 3 }], ["head", { ease: 3 }], ["head", { voice: "arp" }], ["contrast", { voice: "organ" }], ["contrast", { voice: "organ" }], ["vari", { voice: "arp" }], ["vari"], ["head"], ["coda"], ["stinger", { soft: 1 }]] },
    // A B A, the middle and the return again when long enough (A B A B A).
    ternary: { name: "Ternary", gentle: true, againAt: 6, again: [["contrast", { voice: "melodica" }], ["head", { voice: "organ" }]],
      parts: [["intro", { how: "free", tempo: 0.92, ease: 3 }], ["head", { ease: 3 }], ["vari", { voice: "arp" }], ["contrast", { voice: "organ" }], ["contrast", { voice: "arp" }], ["head"], ["vari"], ["coda"]] },
    // ABACA, another episode and return when long enough.
    rondo: { name: "Rondo", gentle: true, againAt: 5, again: [["vari", { voice: "arp" }], ["head", { voice: "organ" }]],
      parts: [["head"], ["vari", { voice: "organ" }], ["head"], ["contrast", { voice: "arp" }], ["contrast", { voice: "organ" }], ["head"], ["drop"], ["coda"]] },
    tarantella: { name: "Tarantella", big: true, accel: 0.16, againAt: 5, again: [["head", { voice: "arp" }], ["vari", { voice: "organ", busy: 1 }]],
      parts: [["intro", { how: "vamp" }], ["head"], ["head", { voice: "organ" }], ["vari", { voice: "arp" }], ["contrast"], ["head"], ["drop"], ["drop"], ["stinger"]] },
    // Entrée, adagio, two variations, coda.
    grandpas: { name: "Grand pas", big: true, againAt: 6, again: [["vari", { voice: "organ" }]],
      parts: [["intro", { how: "fanfare" }], ["head"], ["head", { voice: "organ", tempo: 0.8, ease: 3 }], ["head", { voice: "arp", tempo: 0.8 }], ["vari", { tempo: 1, ease: 3 }], ["vari", { voice: "arp" }], ["drop", { tempo: 1.08, ease: 3 }], ["drop", { tempo: 1.08 }], ["shout", { tempo: 1.08 }], ["stinger"]] },
    // Round and round, the lead passed on.
    fiddle: { name: "Fiddle tune", againAt: 7, again: [["head", { voice: "organ" }], ["vari", { busy: 1 }], ["head", { voice: "arp" }]],
      parts: [["intro", { how: "vamp", n: 2 }], ["head"], ["vari"], ["head", { voice: "organ" }], ["vari", { voice: "arp" }], ["vari", { busy: 1 }], ["head", { voice: "arp" }], ["tag"], ["stinger"]] },
    dub: { name: "Dub version", againAt: 7, again: [["version"], ["head", { voice: "arp" }]],
      parts: [["head"], ["drop"], ["version"], ["version"], ["version"], ["head", { voice: "organ" }], ["version"], ["drop"], ["outro"]] },
    build: { name: "Build", big: true, againAt: 6, again: [["band", { n: 8 }]],
      parts: [["band", { n: 24, stage: 0 }], ["band", { n: 24, stage: 1 }], ["band", { n: 12 }], ["loop"], ["drop"], ["band", { n: 20 }], ["outro"]] }
  };
  // Each tune's genre (docs/DJ_FORMS.md) and each genre's forms, weighted.
  const DJ_GENRE = {
    entertainer: "rag", elite: "rag", pineapple: "rag", harlem: "rag", stlouis: "rag", possum: "rag", strenuous: "rag", maple: "rag",
    solace: "rag", sunflower: "rag", winners: "rag", peacherine: "rag", something: "rag", breeze: "rag", searchlight: "rag",
    sugarcane: "rag", rialto: "rag", redapple: "fiddle", soldiersjoy: "fiddle", blitz: "march", troldhaugen: "march",
    odeon: "choro", ticotico: "choro", brejeiro: "choro", tango: "tango", carolina: "stride", jellyroll: "jazz", neworleans: "jazz",
    rhapsody: "rhapsody", mist: "character", bethena: "waltz", styrienne: "waltz", brahms: "waltz", gymnopedie: "character",
    napoli: "tarantella", bayadere: "ballet", kuhlau: "rondo", glueck: "character", fremden: "character", mountaineer: "character",
    oldfrench: "character", arabesque: "character", reunion: "rondo", gnossienne: "character", arietta: "character"
  };
  const DJ_GENRE_FORMS = {
    rag: [["classic", 3], ["stomp", 2], ["headsolos", 1], ["dub", 1], ["build", 1]],
    march: [["march", 4], ["classic", 1], ["build", 1]],
    fiddle: [["fiddle", 4], ["headsolos", 1], ["stomp", 1]],
    choro: [["choro", 3], ["headsolos", 2], ["bossa", 1]],
    tango: [["ternary", 2], ["bossa", 2], ["headsolos", 1]],
    stride: [["stride", 3], ["stomp", 1], ["headsolos", 1]],
    jazz: [["stomp", 3], ["headsolos", 2], ["stride", 1], ["dub", 1]],
    rhapsody: [["headsolos", 2], ["ternary", 1], ["build", 1]],
    waltz: [["waltz", 3], ["ternary", 1], ["rondo", 1]],
    character: [["ternary", 3], ["rondo", 1], ["bossa", 1]],
    rondo: [["rondo", 3], ["ternary", 1], ["bossa", 1]],
    tarantella: [["tarantella", 3], ["grandpas", 1], ["rondo", 1]],
    ballet: [["grandpas", 3], ["tarantella", 1], ["ternary", 1]]
  };
  // The track's form: weighted by its genre, the set's energy (the big forms
  // at its peak, the gentle ones in its troughs), the dub only where the
  // arrangement is urban dub; never the last track's form, nor a main
  // theme's last; seeded by the map and the track.
  function djFormFor(st, mapId, id, kind, clim) {
    const list = DJ_GENRE_FORMS[DJ_GENRE[id]] || DJ_GENRE_FORMS.rag, target = DJ_WAVE[st.n % DJ_WAVE.length];
    const rnd = seeded(djHash(mapId, st.era + 31, st.n + 7));
    const w = list.map(function(x) {
      const f = DJ_FORMS[x[0]];
      if (x[0] === st.form || (kind === "main" && x[0] === st.mainForm) || (x[0] === "dub" && clim !== "temperate")) return 0;
      return x[1] * (f.big ? 0.5 + target : f.gentle ? 1.5 - target : 1);
    });
    const sum = w.reduce(function(a, b) { return a + b; }, 0);
    const names = list.map(function(x) { return x[0]; });
    // Every weight nil (the genre's forms used up by the two rules): the
    // last track's form is still not played again, the dub still only here.
    const may = names.filter(function(f) { return f !== "dub" || clim === "temperate"; });
    if (!(sum > 0)) return may.find(function(f) { return f !== st.form && f !== st.mainForm; }) || may.find(function(f) { return f !== st.form; }) || may[0] || "build";
    let r = rnd() * sum;
    for (let i = 0; i < list.length; i++) { r -= w[i]; if (r < 0 && w[i] > 0) return list[i][0]; }
    return list[list.length - 1][0];
  }
  // A track's tempo: the climate's (clim's, for the plan), 5 % down to 5 % up with the tune's
  // energy; a main theme's return a little up or down.
  function djBpm(r, ret, clim) { return Math.round((CLIMATE[clim] || climate).bpm * (0.95 + 0.1 * (energies()[r.id] || 0.5)) * (ret > 0 ? [1, 1.04, 0.96][ret % 3] : 1)); }
  // The parts laid out in bars: { k, at, len, ... }, the form's group
  // played again until the track is long enough.
  function djExpand(name, r, bpm) {
    const f = DJ_FORMS[name] || DJ_FORMS.build, waltz = !!r.waltz && r.bar === 12;
    const barS0 = (waltz ? 3 : 4) * 60 / bpm, drop = Math.max(2, Math.round(r.steps / 16));
    const lenOf = function(p) { return p.n || (p.k === "drop" ? drop : p.k === "tag" ? 6 : p.k === "coda" ? 4 : p.k === "stinger" ? 1 : p.k === "loop" || p.k === "mix" ? 4 : p.k === "intro" ? 4 : 8); };
    // In bars, each part's tempo with the form's gathering speed (accel), and
    // its seconds.
    const layout = function(ps) {
      const total = ps.reduce(function(a, p) { return a + lenOf(p); }, 0);
      let at = 0;
      return ps.map(function(p, i) {
        const b = Object.assign({}, p, { i: i, at: at, len: lenOf(p) });
        if (f.accel) b.tempo = (p.tempo || 1) * (1 + f.accel * at / total);
        b.secs = b.len * barS0 / (b.tempo || 1);
        at += b.len;
        return b;
      });
    };
    const secs = function(ps) { return layout(ps).reduce(function(a, p) { return a + p.secs; }, 0); };
    let parts = f.parts.map(function(x) { return Object.assign({ k: x[0] }, x[1] || {}); });
    // The sections a part plays as written (the band's stages bringing the
    // tune in play its head's fragments), and the piece's count.
    const P = window.GOOD_SERVICE_RAG_PIECES && GOOD_SERVICE_RAG_PIECES[r.id], n = P ? P.sections.length : 1;
    const covers = function(p) { return DJ_SEC_PARTS.indexOf(p.k) < 0 || p.stage != null ? 0 : p.k === "drop" ? 1 : Math.ceil(lenOf(p) / 8); };
    const covered = function(ps) { return ps.reduce(function(a, p) { return a + covers(p); }, 0); };
    // The mix into the next track (owner, 2026-12-29: "Blend, no gap"): the
    // band's groove on, the melody out, the filter closing, the next tune's
    // tempo eased in (djApply); the outro is one already.
    if (parts[parts.length - 1].k !== "outro") parts.push({ k: "mix" });
    // The form's group again, before part againAt, each round's voices moved
    // on by one; with a part that plays a section in it.
    let where = Math.min(f.againAt, parts.length - 1), round = 0;
    const again = function() {
      round++;
      const grp = (f.again || [["head"]]).map(function(x) {
        const extra = Object.assign({ k: x[0], again: round }, x[1] || {});
        if (extra.k !== "band" && extra.k !== "trade") extra.voice = DJ_VOICES[(DJ_VOICES.indexOf(extra.voice || "melodica") + round) % 3];
        return extra;
      });
      if (!grp.some(covers)) grp.push({ k: "head", again: round, voice: DJ_VOICES[round % 3] });
      return grp;
    };
    // The whole piece: every section has its part.
    while (covered(parts) < n && round < 80) again().forEach(function(p) { parts.splice(where++, 0, p); });
    // Too long: the middle's repeats out (a variation, trading fours, a
    // version; the last first), then the parts past the piece's end; never
    // one of the piece's own sections, however long the piece.
    for (let i = parts.length - 2; i > 0 && secs(parts) > DJ_FORM_MAX_S; i--) if (["vari", "trade", "version"].indexOf(parts[i].k) >= 0 || parts[i].k === "band" && parts[i].again) parts.splice(i, 1);
    // (The build's stages bringing the tune in: eight bars each at the least.)
    parts.forEach(function(p) { if (p.stage != null && secs(parts) > DJ_FORM_MAX_S) p.n = 8; });
    // (The band's own sections, which cover none: eight bars each too.)
    parts.forEach(function(p) { if (p.k === "band" && p.stage == null && (p.n || 8) > 8 && secs(parts) > DJ_FORM_MAX_S) p.n = 8; });
    // (Still too long: those sections out, the first first, the breakdown
    // coming straight after the tune's entrance.)
    for (let i = 1; i < parts.length - 1 && secs(parts) > DJ_FORM_MAX_S; ) { if (parts[i].k === "band" && parts[i].stage == null) parts.splice(i, 1); else i++; }
    for (let i = parts.length - 2; i > 0 && secs(parts) > DJ_FORM_MAX_S; i--) if (covers(parts[i]) && covered(parts) - covers(parts[i]) >= n) parts.splice(i, 1);
    // Too short: the group again, round the piece from the head, never past
    // DJ_FORM_MAX_S.
    for (let k = 0; k < 12 && secs(parts) < DJ_FORM_MIN_S; k++) {
      const grp = again();
      if (secs(parts.concat(grp)) > DJ_FORM_MAX_S) break;
      grp.forEach(function(p) { parts.splice(where++, 0, p); });
    }
    // Each part's section: the next for one that plays them, the one just
    // heard for a repeat and an ending, the head for an intro and a stage.
    let next = 0;
    parts.forEach(function(p) {
      if (covers(p)) { p.sec = next; next += covers(p); }
      else p.sec = p.k === "intro" || p.stage != null ? 0 : Math.max(0, next - 1);
    });
    parts = layout(parts);
    const last = parts[parts.length - 1];
    // need: the piece's sections alone, in seconds (a track is longer than
    // DJ_FORM_MAX_S only for them).
    return { name: name, title: f.name, parts: parts, total: last.at + last.len, pieced: !!P, n: n, need: n * 8 * barS0, secs: parts.reduce(function(a, p) { return a + p.secs; }, 0) };
  }
  // Where a track starts: at its first bar (a main theme's return once began
  // at its middle, a short edit; the piece is played whole now).
  function djStartPart(form) { return form.parts[0]; }
  function djBlockAt(bar) {
    const ps = dj.form.parts;
    for (let i = 0; i < ps.length; i++) if (bar < ps[i].at + ps[i].len) return ps[i];
    return ps[ps.length - 1];
  }
  // The parts' levels: [pad, drums, bass, keys, melody] and the keys' style.
  const DJ_LEVELS = {
    head: [0.2, 0.8, 1, 0.8, 1], vari: [0.2, 0.8, 1, 0.7, 1], solo: [0.15, 0.75, 1, 0.6, 1], trade: [0.1, 0.85, 1, 0.6, 1],
    trio: [0.5, 0.45, 0.8, 0.6, 0.85, "organ"], contrast: [0.6, 0.35, 0.75, 0.5, 0.85], brk: [0, 1, 0.9, 1, 0, "skank"],
    shout: [0, 1, 1, 1, 1], version: [0, 1, 1, 0.6, 0.6, "skank"], tag: [0.2, 0.85, 1, 0.8, 1], coda: [0.6, 0.3, 0.8, 0.6, 0.9],
    fade: [0.3, 0.8, 1, 0.8, 0.9], stinger: [0, 1, 1, 1, 1], mix: [0.3, 0.8, 1, 0.45, 0],
    tail: [0.3, 0.6, 1, 0.8, 0.8], vamp: [0.2, 0.8, 1, 0.8, 0], bass: [0, 0, 1, 0, 0], fanfare: [0, 1, 0.8, 1, 0, "skank"], free: [1, 0, 0.4, 0.6, 0, "arp"]
  };
  // The band's section a part plays in (the DJ's own: theirs; the rest a
  // ride, its levels set by the part).
  function djSectionFor(b, at) {
    if (b.k === "band") return pick(settled ? SETTLED_NEXT : ["arc", "walk", "ride", "glide"]);
    if (b.k === "loop") { dj.loop = true; djSweep("rise", at); return "glide"; }
    if (b.k === "drop") return part("rag") ? "rag" : "ride";
    if (b.k === "outro") { dj.outro = true; dj.loop = false; djSweep("close", at); djThrow(at); return "walk"; }
    return "ride";
  }
  // A part begins (its section started): its length, levels, key, tempo, filter.
  function djApply(b, at) {
    section.dj = b;
    const left = Math.max(1, b.at + b.len - dj.bar);
    if (section.name !== "rag") section.len = Math.min(left, b.k === "band" ? section.len : 8);
    const lv = DJ_LEVELS[b.k === "intro" ? b.how : b.k];
    if (lv) { Object.assign(section, { pad: lv[0], drums: lv[1], bass: lv[2], keys: lv[3], melody: lv[4] }); section.keyStyle = lv[5] || null; }
    if (b.k === "contrast") section.keyStyle = b.voice === "organ" ? "arp" : "organ";
    section.change = DJ_FORMS[dj.form.name].name + ", " + djPartName(b);
    // The key: a trio and a major tune's contrast in the subdominant (and a
    // march's last strains with it), a minor tune's contrast in its major.
    const minor = minorTune(themeTune()), mod = b.k === "trio" || (b.k === "contrast" && !minor) ? 5 : b.mod || 0, major = b.k === "contrast" && minor;
    if (mod !== djMod || major !== djMajor) { djMod = mod; djMajor = major; readTheme(); }
    dj.bpmTarget = Math.round(dj.bpmBase * (b.tempo || 1)); dj.ease = b.ease || 1;
    if (b.k === "version") djSweep("dip", at);
    else if (b.k === "mix") djSweep("mix", at);
    else if (b.k !== "band" && b.k !== "loop" && b.k !== "outro") djSweep("open", at);
    djSolo = { prev: null, dir: 1 };
    // The mix (and the outro): the next track chosen now, on a copy of the
    // set with its clock at the track's end, so its tempo comes in over
    // these bars. djTrack plays this choice (dj.ahead), not a second one:
    // the era's clock crosses its marks during the mix (review, 2026-12-29).
    if (b.k === "mix" || b.k === "outro") {
      if (!dj.ahead || dj.ahead.n !== dj.st.n) {
        const st = JSON.parse(JSON.stringify(dj.st)), eraS = st.eraS + Math.max(0, dj.form.total - dj.bar) * barS();
        st.eraS = eraS;
        dj.ahead = { n: dj.st.n, pick: djNext(st, dj.map, climateId), st: st, eraS: eraS };
      }
      const look = dj.ahead.pick, nr = rags().find(function(x) { return x.id === look.id; });
      if (nr) { dj.bpmTarget = djBpm(nr, look.ret); dj.ease = Math.max(1, Math.ceil(Math.abs(dj.bpmTarget - dj.bpm) / b.len)); }
    }
  }
  function djPartName(b) {
    const v = b.voice && b.voice !== "melodica" ? " (" + (b.voice === "arp" ? "arpeggio" : b.voice) + ")" : "";
    const names = { intro: "intro: " + b.how, head: (b.sec > 0 ? "the next strain" : "the tune") + v, drop: "the drop", vari: "a variation" + v,
      trade: "trading fours: " + b.a + " and " + b.b, trio: "the trio" + v, contrast: "the middle" + v, brk: "the break strain", shout: "the shout chorus" + (b.mod ? " (the trio)" : ""),
      version: "the version", tag: "the tag", coda: "the coda", fade: "the fade", stinger: "the stinger", mix: "the mix into the next track", band: b.stage === 0 ? "the tune coming in" : b.stage === 1 ? "half of each phrase" : "the band",
      loop: "the breakdown", outro: "the outro" };
    return names[b.k] || b.k;
  }
  // The tune's bar a part plays now.
  function djThemeBar(b) {
    const k = dj.bar - b.at;
    const seq = b.k === "tag" || b.k === "fade" ? [6, 7] : b.k === "coda" || b.k === "mix" ? [4, 5, 6, 7] : b.k === "stinger" ? [7] :
      b.k === "intro" ? (b.how === "tail" ? [4, 5, 6, 7] : b.how === "fanfare" ? [0, 0, 6, 6] : b.how === "bass" ? [0, 1, 2, 3] : [0]) : null;
    return seq ? seq[k % seq.length] : k % 8;
  }
  let djMod = 0, djMajor = false, djSolo = { prev: null, dir: 1 };
  // The tune's other strains (owner, 2026-12-29: "Please don't let the DJ to
  // create his own melodic lines. Please use existing ones. You've only used
  // a fragment of each tunes notes so far"): the whole piece, eight bars a
  // section (maps/rag-pieces.js, from the same MIDI as the phrase; loaded for
  // free play only), each section with its own harmony. A tune with no piece
  // (one written out by hand) plays its phrase.
  const DJ_PIECES_SRC = "maps/rag-pieces.js?v=pieces-20261230rialto";
  // A track plays the whole piece in its order (owner, 2026-12-29: "It's
  // more important to keep the composition in tact than to match the target
  // tune length"): its sections from the head on, each once, eight bars a
  // section (djExpand numbers them, b.sec). The parts that play a section as
  // written (DJ_SEC_PARTS) take the next one; a variation, trading fours,
  // the break strain and the version play the one just heard again, as
  // players vary a repeat; the intro plays the head's bars, the endings the
  // last section's. Past the piece's end it comes round from the head.
  const DJ_SEC_PARTS = ["head", "trio", "contrast", "shout", "drop"], DJ_REPEAT_PARTS = ["vari", "trade", "brk", "version"];
  let djPiecesAsked = false, djStrainCache = { key: null, list: [] }, themeMain = null;
  function djPiecesLoad() {
    if (djPiecesAsked || window.GOOD_SERVICE_RAG_PIECES) return;
    djPiecesAsked = true;
    try { const el = document.createElement("script"); el.src = DJ_PIECES_SRC; el.async = true; (document.head || document.body).appendChild(el); } catch (e) {}
  }
  // The strains other than the head, as themes, in the key and mode the
  // tune plays now; each in the head's octave unless it climbs too high.
  function djStrains() {
    const r = dj && dj.tune, all = window.GOOD_SERVICE_RAG_PIECES, P = r && all && all[r.id];
    if (!P || !themeMain) return [];
    const major = (settled || djMajor) && minorTune(r), key = r.id + "|" + major + "|" + djShift + "|" + djMod + "|" + themeMain.octave;
    if (djStrainCache.key === key) return djStrainCache.list;
    // From the section after the head on, round to the one before it
    // (review of #629: a head in the piece's middle went back first).
    const list = [], n = P.sections.length;
    for (let o = 1; o < n; o++) {
      const i = (P.head + o) % n, sec = P.sections[i];
      const t = Object.assign({}, r, { melody: sec.melody, bass: sec.bass, chords: sec.chords });
      const th = buildTheme(major ? majorTune(t) : t), top = Math.max.apply(null, sec.melody.map(function(n) { return n[1]; }));
      th.octave = top + djShift + djMod + themeMain.octave > 93 ? themeMain.octave - 12 : themeMain.octave;
      th.strain = i;
      list.push(th);
    }
    djStrainCache = { key: key, list: list };
    return list;
  }
  // The section a part plays now, counted from the head (0).
  function djSecAt(b) {
    if (b.sec == null) return 0;
    return DJ_SEC_PARTS.indexOf(b.k) >= 0 && b.k !== "drop" && b.stage == null ? b.sec + Math.floor((dj.bar - b.at) / 8) : b.sec;
  }
  // The strain a part plays at the current bar, or null (the head).
  function djStrainTheme(b) {
    const list = djStrains(), j = djSecAt(b) % (list.length + 1);
    return j === 0 || !list.length ? null : list[j - 1];
  }
  // The listener's ear (owner, 2026-12-28: "at many points it's painfully
  // obvious what the next note will be. Human brain doesn't like it. The
  // rate of surprises must be balanced throughout the song"). A line's
  // listener learns its intervals as it goes (statistical learning of
  // melody, as in Pearce's IDyOM, simplified): the chance of an interval
  // after the last one, two and three, from the line so far (djEarP). Each new note is chosen
  // from what is right for the music there (chord tones on the beats, the
  // scale between, a leap filled by a step back) by how far it keeps the
  // ear's running surprise (information content, -log2 of the chance) from
  // the style's aim (DJ_EAR_STYLE): a line grown predictable takes a turn,
  // one that surprised settles. Never more than the style's run of obvious
  // notes (a chance of 0.5 or more). One ear for the melody's lines, one for the bass's, from
  // each track's start.
  const DJ_EAR_A = 25;
  // Not the same everywhere (owner, 2026-12-28: "don't apply it everywhere at
  // the same intensity. It depends on the style and vibe too"): per genre,
  // the running surprise aimed at (bits), how readily an obvious note is left
  // out (rest, times each place's own chance) and how many obvious notes may
  // run (run). The march and the tarantella stay even and rarely skip;
  // ragtime and stride are busy but take turns and leave a note out now and
  // then; choro and fiddle tunes keep their runs but turn more; tango and
  // jazz leave room; the character pieces (Satie, the mist) are the
  // sparsest; the waltzes, the ballet and the rondos sit between. A dub form
  // thins any genre: half again the rests.
  // Not too strict ("it would be interesting to hear more jazzy ragtime"):
  // a track (one in three) leans towards jazz by a random part of the way.
  const DJ_EAR_STYLE = {
    rag: { bits: 2.3, rest: 0.7, run: 4 }, stride: { bits: 2.3, rest: 0.6, run: 4 }, march: { bits: 1.9, rest: 0.4, run: 4 },
    tarantella: { bits: 2.1, rest: 0.4, run: 4 }, fiddle: { bits: 2.5, rest: 0.7, run: 3 }, choro: { bits: 2.5, rest: 0.7, run: 3 },
    tango: { bits: 2.4, rest: 1.1, run: 3 }, jazz: { bits: 2.6, rest: 1.1, run: 3 }, rhapsody: { bits: 2.6, rest: 0.9, run: 3 },
    waltz: { bits: 2.2, rest: 0.9, run: 3 }, ballet: { bits: 2.3, rest: 0.8, run: 3 }, rondo: { bits: 2.2, rest: 0.7, run: 3 },
    character: { bits: 2.3, rest: 1.4, run: 2 }
  };
  let djStyle = DJ_EAR_STYLE.rag;
  function djStyleFor(id, form, lean) {
    const g = DJ_EAR_STYLE[DJ_GENRE[id]] || DJ_EAR_STYLE.rag, j = DJ_EAR_STYLE.jazz;
    const t = lean != null ? lean : Math.random() < 1 / 3 ? 0.3 + 0.7 * Math.random() : 0;
    const st = { bits: g.bits + t * (j.bits - g.bits), rest: g.rest + t * (j.rest - g.rest), run: t >= 0.5 ? j.run : g.run, lean: t, genre: DJ_GENRE[id] || "rag" };
    if (form === "dub") st.rest *= 1.5;
    return st;
  }
  function djEarNew() { return { iv: [], counts: [new Map(), new Map(), new Map(), new Map()], ema: djStyle.bits, run: 0, last: null }; }
  let djEar = djEarNew(), djEarBass = djEarNew();
  // The chance from the shortest context up: an order's counts, trusted by
  // how often its context has come (tot / (tot + 0.5)), else the order below.
  function djEarP(ear, d) {
    d = Math.max(-12, Math.min(12, d));
    const iv = ear.iv, n = iv.length;
    let p = 1 / DJ_EAR_A;
    for (let o = 0; o <= 3 && o <= n; o++) {
      const m = ear.counts[o].get(iv.slice(n - o).join(",")), tot = m ? m.tot : 0;
      if (!tot) break;
      const lam = tot / (tot + 0.5);
      p = lam * (m.c[d] || 0) / tot + (1 - lam) * p;
    }
    return p;
  }
  // The ear hears a note (chosen or the tune's own).
  function djHear(ear, m) {
    if (ear.last != null) {
      const d = Math.max(-12, Math.min(12, m - ear.last)), p = djEarP(ear, d), n = ear.iv.length;
      ear.ema = 0.75 * ear.ema + 0.25 * -Math.log2(p);
      ear.run = p >= 0.5 ? ear.run + 1 : 0;
      for (let o = 0; o <= 3 && o <= n; o++) {
        const k = ear.iv.slice(n - o).join(","); let c = ear.counts[o].get(k);
        if (!c) ear.counts[o].set(k, c = { tot: 0, c: {} });
        c.tot++; c.c[d] = (c.c[d] || 0) + 1;
      }
      ear.iv.push(d); if (ear.iv.length > 64) ear.iv.shift();
    }
    ear.last = m;
    return m;
  }
  // A note left out (owner, 2026-12-28: "Often a good and aesthetic trick is
  // just to skip a note. Minimalism is aesthetic"): where the note the ear
  // expects most is obvious, the line rests there instead of playing it or
  // anything else, with the chance rest. The ear hears nothing: its run of
  // obvious notes ends, and the expectation is left hanging.
  function djSkip(ear, cands, rest) {
    rest = Math.min(0.85, rest * djStyle.rest);
    if (!(rest > 0) || ear.last == null) return false;
    const top = cands.reduce(function(b, c) { return Math.max(b, djEarP(ear, c[0] - ear.last)); }, 0);
    if (top < 0.5 || Math.random() >= rest) return false;
    ear.run = 0; ear.ema = 0.75 * ear.ema + 0.25 * djStyle.bits;
    return true;
  }
  // A note from the candidates [[midi, weight], ...] (the music's own
  // weights), by the ear; heard.
  function djPick(ear, cands) {
    if (ear.last == null) return djHear(ear, cands[0][0]);
    const ws = cands.map(function(c) {
      const p = djEarP(ear, c[0] - ear.last), ic = -Math.log2(p), ema = 0.75 * ear.ema + 0.25 * ic;
      if (p >= 0.5 && ear.run >= djStyle.run) return 0;
      return c[1] * Math.exp(-Math.pow(ema - djStyle.bits, 2) / 0.5);
    });
    const sum = ws.reduce(function(a, b) { return a + b; }, 0);
    let r = Math.random() * sum, pick = cands[0][0];
    if (sum > 0) for (let i = 0; i < cands.length; i++) { r -= ws[i]; if (r <= 0 && ws[i] > 0) { pick = cands[i][0]; break; } }
    else pick = cands[cands.length - 1][0];
    return djHear(ear, pick);
  }
  // How right an interval is for a line (smaller ones more, as in most
  // melodies), a leap's turn back weighted up.
  function djStepWeight(d, lastD) {
    const a = Math.abs(d);
    let w = a === 0 ? 0.5 : a <= 2 ? 1 : a <= 4 ? 0.6 : a <= 7 ? 0.3 : 0.1;
    if (a === 6) w *= 0.3;
    if (Math.abs(lastD) >= 5 && a <= 2 && a > 0 && Math.sign(d) === -Math.sign(lastD)) w *= 1.6;
    return w;
  }
  function djLastD(ear) { return ear.iv.length ? ear.iv[ear.iv.length - 1] : 0; }
  // The tune's own scale: its pitch classes, from its melody.
  function djScale() {
    const count = {}, mel = theme ? theme.rag.melody : [];
    mel.forEach(function(n) { const pc = ((n[1] % 12) + 12) % 12; count[pc] = (count[pc] || 0) + 1; });
    const pcs = Object.keys(count).map(Number).filter(function(p) { return count[p] >= Math.max(1, mel.length * 0.02); });
    return pcs.length >= 5 ? pcs : [0, 2, 4, 5, 7, 9, 11].map(function(p) { return (p + 2) % 12; });
  }
  function djStepScale(m, dir, pcs) {
    for (let d = 1; d <= 3; d++) { const x = m + dir * d; if (pcs.indexOf(((x % 12) + 12) % 12) >= 0) return x; }
    return m + dir * 2;
  }
  // The tune's bar as notes: [band step, midi, length in band steps].
  function djThemeLine(i) {
    const cell = theme.cells[((i % 8) + 8) % 8] || [];
    return cell.map(function(n) { return [n[0] * theme.scale, n[1] + theme.octave, Math.max(1, n[2]) * theme.scale]; }).filter(function(n) { return n[0] < barLen; });
  }
  // A variation (choro, fiddle): passing notes between the tune's notes a
  // third or more apart, neighbour notes beside the rest, now and then a
  // grace note before a strong beat; busy, more of them.
  function djVariation(i, busy) {
    const line = djThemeLine(i), next = djThemeLine(i + 1), pcs = djScale(), out = [], p = busy ? 0.8 : 0.5;
    const inScale = function(m) { return pcs.indexOf(((m % 12) + 12) % 12) >= 0; };
    line.forEach(function(n, j) {
      const t2 = j + 1 < line.length ? line[j + 1][0] : barLen + (next.length ? next[0][0] : 0), to = j + 1 < line.length ? line[j + 1][1] : next.length ? next[0][1] : n[1];
      const gap = t2 - n[0];
      // A grace note before a strong beat: from above or below, by the ear.
      if (n[0] % 8 === 0 && n[0] >= 2 && Math.random() < (busy ? 0.25 : 0.12) && !out.some(function(o) { return o[0] >= n[0] - 1; }))
        { const gc = [[djStepScale(n[1], 1, pcs), 1], [djStepScale(n[1], -1, pcs), 1], [n[1] - 1, 0.4]]; if (!djSkip(djEar, gc, 0.5)) out.push([n[0] - 1, djPick(djEar, gc), 1]); }
      // The tune's own note, in a run the ear already finds obvious, off the
      // bar's first beat: left out now and then (a dense bar has no gap to
      // ornament, and a rest is the lighter change).
      if (n[0] > 0 && djEar.last != null && djEar.run >= djStyle.run && djEarP(djEar, n[1] - djEar.last) >= 0.5 && Math.random() < Math.min(0.85, 0.85 * djStyle.rest)) {
        // A note held over it is cut short there: the rest is heard.
        const held = out[out.length - 1];
        if (held && held[0] + held[2] > n[0]) held[2] = Math.max(1, n[0] - held[0]);
        djEar.run = 0; djEar.ema = 0.75 * djEar.ema + 0.25 * djStyle.bits; return;
      }
      djHear(djEar, n[1]);
      if (gap >= 4 && Math.random() < p) {
        // What fills the gap: a passing note towards the next, a neighbour
        // away from it, a leap to another note of the scale, the next note
        // early (an anticipation), the same note struck again.
        const mid = n[0] + Math.max(2, Math.round(gap / 4) * 2), dir = to > n[1] ? 1 : to < n[1] ? -1 : (Math.random() < 0.5 ? 1 : -1), lastD = djLastD(djEar);
        // Only an ornament the bar plays: the ear hears only what sounds
        // (review of #620).
        if (mid >= barLen) { out.push(n); return; }
        const cands = [];
        for (let d = -7; d <= 7; d++) { const m = n[1] + d; if (d !== 0 && !inScale(m)) continue; cands.push([m, djStepWeight(d, lastD) * (m === to ? 0.6 : 1) * (Math.sign(d) === dir ? 1.2 : 1)]); }
        // Left out, the tune's note sounds alone for its own length.
        if (djSkip(djEar, cands, 0.4)) { out.push(n); return; }
        const m2 = djPick(djEar, cands);
        out.push([n[0], n[1], mid - n[0]]);
        out.push([mid, m2, busy && gap >= 8 ? 2 : Math.max(1, Math.min(gap - (mid - n[0]), 4))]);
        const t3 = n[0] + Math.round(gap * 0.75 / 2) * 2;
        if (busy && gap >= 8 && t3 > mid && t3 < barLen && Math.random() < 0.7) {
          const lastD2 = djLastD(djEar), c2 = [];
          for (let d = -5; d <= 5; d++) { const m = m2 + d; if (d !== 0 && !inScale(m)) continue; c2.push([m, djStepWeight(d, lastD2) * (Math.abs(to - m) <= 2 ? 1.5 : 1)]); }
          out.push([t3, djPick(djEar, c2), 2]);
        }
      } else out.push(n);
    });
    return out.sort(function(a, b) { return a[0] - b[0]; });
  }
  // A line over the tune's chords (trading fours): the rhythm of another bar of the tune,
  // chord tones on the beats and the tune's scale between, moving on in one
  // direction and turning at the ends of its range; the second bar of each
  // pair breathes at its end, the last bar lands on the chord's root.
  function djImprovise(i, k) {
    const ch = theme.harmony[((i % 8) + 8) % 8], pcs = djScale(), chordPcs = ch.notes.map(function(x) { return ((x % 12) + 12) % 12; });
    const mel = theme.rag.melody.map(function(n) { return n[1] + theme.octave; }), lo = Math.min.apply(null, mel), hi = Math.max.apply(null, mel) + 3;
    const isChord = function(m) { return chordPcs.indexOf(((m % 12) + 12) % 12) >= 0; }, inScale = function(m) { return pcs.indexOf(((m % 12) + 12) % 12) >= 0; };
    if (djEar.last == null) djHear(djEar, djSolo.prev == null ? Math.round((lo + hi) / 2) : djSolo.prev);
    // The phrase's end: home on a chord tone near where the line is.
    if (k % 8 === 7) {
      const at = djEar.last, c = [];
      for (let m = at - 5; m <= at + 5; m++) if (isChord(m) && m >= lo - 2 && m <= hi) c.push([m, (m % 12 === ch.notes[0] % 12 ? 2 : 1) * djStepWeight(m - at, djLastD(djEar))]);
      const m = c.length ? djPick(djEar, c) : djHear(djEar, at);
      djSolo.prev = m; return [[0, m, barLen - 2]];
    }
    let src = djThemeLine(i + 3 + (k >> 3));
    if (src.length < 2) src = barLen === 12 ? [[0, 0, 4], [4, 0, 4], [8, 0, 4]] : [[0, 0, 4], [4, 0, 2], [6, 0, 2], [8, 0, 4], [12, 0, 4]];
    const out = [];
    src.forEach(function(n, j) {
      if (k % 2 === 1 && n[0] >= barLen - 4) return;
      // On a beat a chord tone, between them the scale (a chromatic
      // neighbour now and then), within a seventh, in the range.
      const at = djEar.last, lastD = djLastD(djEar), beat = n[0] % 4 === 0, c = [];
      for (let d = -9; d <= 9; d++) {
        const m = at + d; if (m > hi || m < lo - 2) continue;
        const w = beat ? (isChord(m) ? 1 : 0) : (inScale(m) ? 1 : Math.abs(d) === 1 ? 0.15 : 0);
        if (w > 0) c.push([m, w * djStepWeight(d, lastD)]);
      }
      // A rest: an obvious note off the bar's first beat, now and then.
      if (n[0] > 0 && c.length && djSkip(djEar, c, beat ? 0.2 : 0.35)) return;
      const m = c.length ? djPick(djEar, c) : djHear(djEar, Math.max(lo, Math.min(hi, at)));
      const t2 = j + 1 < src.length ? src[j + 1][0] : barLen;
      out.push([n[0], m, Math.max(1, Math.min(6, t2 - n[0]))]);
    });
    djSolo.prev = djEar.last;
    return out;
  }
  // Past the piece's end (a tune with no piece, written out by hand, has
  // only its head), a part that plays a section as written plays its melody
  // one eight bars in three, the band going on, so a phrase is not heard
  // through the track (owner, 2026-12-29). A drop always plays.
  function djWrapRests(b) {
    if (DJ_SEC_PARTS.indexOf(b.k) < 0 || b.k === "drop" || b.stage != null) return false;
    const over = djSecAt(b) - (djStrains().length + 1);
    return over >= 0 && over % 3 !== 2;
  }
  // Each bar of a part: its melody (plan.dj.line), the bass's own line, what
  // is muted, a break, the drums' fill.
  function djPlanBar(b) {
    const k = dj.bar - b.at, i = plan.theme == null ? djThemeBar(b) : plan.theme, d = { line: [], bassLine: null, mute: {}, brk: false, hit: false };
    const voice = b.voice || "melodica", tl = function(v, lvl, echo) { return djThemeLine(i).map(function(n) { return n.concat([v, lvl == null ? 1 : lvl, echo]); }); };
    plan.dj = d;
    if (b.k === "head" || b.k === "trio" || b.k === "contrast" || b.k === "tag" || b.k === "coda" || b.k === "fade") d.line = tl(b.k === "trio" && !b.voice ? "organ" : voice);
    else if (b.k === "shout") d.line = tl("melodica").concat(djThemeLine(i).map(function(n) { return [n[0], n[1] - 12, n[2], "organ", 0.7]; }));
    else if (b.k === "intro" && b.how === "tail") d.line = tl("organ", 0.8);
    else if (b.k === "vari") d.line = djVariation(i, !!b.busy).map(function(n) { return n.concat([voice, 1, null]); });
    else if (b.k === "trade") {
      const v = (k % 8) < 4 ? b.a : b.b;
      if (v === "drums") { d.mute = { bass: 1, keys: 1 }; d.fill = true; }
      else d.line = djImprovise(i, k).map(function(n) { return n.concat([v, 1, null]); });
    } else if (b.k === "brk") {
      if (k % 4 < 2) { plan.k = "x.......x......."; plan.s = "x.......x......."; plan.skankSteps = [0, 8]; }
      else { d.mute = { bass: 1, keys: 1 }; d.fill = true; }
    } else if (b.k === "intro" && b.how === "fanfare") { plan.k = "x...x...x...x..."; plan.s = "....x.......x..x"; plan.skankSteps = [0, 8]; }
    else if (b.k === "version") {
      const pat = [{}, { keys: 1 }, { drums: 1 }, { keys: 1, drums: 1 }, { bass: 1 }][Math.floor(Math.random() * 5)];
      if (k % 2 === 0) dj.verMute = k % 8 === 0 ? {} : pat;
      d.mute = dj.verMute || {};
      if (k % 4 === 0) d.line = djThemeLine(i).slice(0, 2).map(function(n) { return n.concat(["melodica", 1, 0.9]); });
      else if (k % 4 === 2 && Math.random() < 0.5) d.line = djThemeLine(i).slice(0, 1).map(function(n) { return n.concat(["organ", 0.8, 0.95]); });
    }
    if (djWrapRests(b)) d.line = [];
    if (barLen === 12) { plan.k = plan.k.slice(0, 12); plan.s = plan.s.slice(0, 12); }
    if (d.fill) { plan.k = mutate("x.....x...x.....", 0.15, 0).slice(0, barLen); plan.s = mutate("....x..x..x.x.xx", 0.2, 0).slice(0, barLen); plan.h = "x.x.x.x.x.x.x.x.".slice(0, barLen); }
    if (b.k === "fade") { const f = Math.pow(0.72, Math.floor(k / 2)), lv = DJ_LEVELS.fade; section.pad = lv[0] * f; section.keys = lv[3] * f; section.melody = lv[4] * f; }
  }
  // A part's note in its voice.
  function djVoice(n, at) {
    const v = n[3], lvl = (n[4] == null ? 1 : n[4]) * (v === "bass" ? section.bass : section.melody), e = n[5];
    if (!(lvl > 0)) return;
    if (v === "organ") tone("sine", hz(n[1]), at, n[2] * stepS * 1.05, 0.02 * lvl * BAND, { voice: "organ", bright: 1800, attack: 0.03, wobble: 9, echo: e == null ? 0.3 : e, pan: -0.15 });
    else if (v === "arp") tone("triangle", hz(n[1] + (n[1] + djShift + djMod < 80 ? 12 : 0)), at, Math.min(0.5, n[2] * stepS) + 0.15, 0.022 * lvl * BAND, { bright: 2600, echo: e == null ? 0.5 : e, pan: 0.15, attack: 0.004 });
    else if (v === "bass") tone("sawtooth", hz(n[1]), at, n[2] * stepS * 1.1, 0.07 * lvl * BAND, { voice: "bass", bright: 700, detune: 4, wobble: 2, echo: 0, attack: 0.01, pan: -0.05 });
    else tone("square", hz(n[1]), at, n[2] * stepS * 1.1, 0.022 * lvl * BAND, { voice: "melodica", bright: 1900, attack: 0.045, wobble: 11, detune: 5, echo: e == null ? 0.5 : e, pan: 0.3 });
  }
  // The stinger: one chord by the whole band (soft: the organ alone).
  function djStinger(at, soft) {
    const v = voicing(), root = chord.notes[0];
    if (!soft && part("drums")) { kick(at, 0.16 * BAND, drumBus); snare(at, 0.05 * BAND); }
    if (part("keys")) v.forEach(function(m) { tone("sine", hz(m), at, soft ? 1.6 : 0.7, 0.012 * BAND, { voice: "organ", bright: 1800, attack: 0.02, wobble: 9, echo: 0.3, pan: -0.25 }); });
    if (part("bass")) { let r = root; while (r > 45) r -= 12; while (r < 34) r += 12; tone("sawtooth", hz(r), at, soft ? 1.4 : 0.6, 0.07 * BAND, { voice: "bass", bright: 700, detune: 4, wobble: 2, echo: 0, attack: 0.01, pan: -0.05 }); }
    if (part("melody") && !soft) tone("square", hz(root + 24 > 86 ? root + 12 : root + 24), at, 0.6, 0.022 * BAND, { voice: "melodica", bright: 1900, attack: 0.03, wobble: 9, detune: 5, echo: 0.4, pan: 0.3 });
  }
  const DJ_SAVED = "goodService.freeSet.";
  // A free-play map opened: its set, from the track after the one last started.
  function djStart() {
    dj = null; djShift = 0; djMod = 0; djMajor = false;
    if (!freePlay() || !rags().length) return;
    djPiecesLoad();
    let id = null; try { id = String(currentMapId()); } catch (e) {}
    let saved = null; try { saved = JSON.parse(localStorage.getItem(DJ_SAVED + id) || "null"); } catch (e) {}
    const st = djFresh(), v = saved && typeof saved === "object" && saved.st && typeof saved.st === "object" ? saved.st : null;
    // A saved place is kept only if it reads right (a review of #553): whole
    // counts, the hour's seconds, a tune id for each last play; else a fresh set.
    const whole = function(x, lo) { return Number.isInteger(x) && x >= lo; }, ids = rags().map(function(r) { return r.id; });
    if (v && whole(v.era, 0) && whole(v.t, 0) && whole(v.n, 0) && whole(v.guests, 0) && whole(v.lastGuest, -9) && whole(v.mainN, 0) &&
        Number.isFinite(v.eraS) && v.eraS >= 0 && v.seen && typeof v.seen === "object" && !Array.isArray(v.seen) &&
        Object.keys(v.seen).every(function(k) { return ids.indexOf(k) >= 0 && whole(v.seen[k], 0) && v.seen[k] < v.n; })) {
      ["era", "eraS", "t", "n", "guests", "lastGuest", "mainN"].forEach(function(k) { st[k] = v[k]; });
      Object.keys(v.seen).forEach(function(k) { st.seen[k] = v.seen[k]; });
      st.prev = ids.indexOf(v.prev) >= 0 ? v.prev : null;
      st.form = DJ_FORMS[v.form] ? v.form : null; st.mainForm = DJ_FORMS[v.mainForm] ? v.mainForm : null;
    }
    dj = { map: id, st: st, key: saved && saved.key >= 0 && saved.key < 12 ? saved.key : null, played: 0, bpm: null };
    djTrack();
  }
  function djSave() {
    try { localStorage.setItem(DJ_SAVED + dj.map, JSON.stringify({ st: dj.st, tune: dj.tune.id, kind: dj.kind, key: dj.key })); } catch (e) {}
  }
  // The next track of the set.
  function djTrack() {
    // The choice made at the mix, where it was made for this set (the
    // clock put right by what the mix really took), else chosen now.
    const ahead = dj.ahead && dj.ahead.n === dj.st.n ? dj.ahead : null;
    dj.ahead = null;
    if (ahead) { const eraS = dj.st.eraS; dj.st = ahead.st; dj.st.eraS = Math.max(0, dj.st.eraS + eraS - ahead.eraS); }
    const pick = ahead ? ahead.pick : djNext(dj.st, dj.map, climateId), list = rags(), r = list.find(function(x) { return x.id === pick.id; }) || list[0];
    djShift = djShiftFor(r, dj.key);
    dj.key = (tuneKey(r) + djShift + 12) % 12;
    dj.tune = r; dj.kind = pick.kind; dj.ret = pick.ret; dj.dropped = false; dj.loop = false; dj.outro = false; dj.played++;
    djMod = 0; djMajor = false; dj.block = null; dj.verMute = null; djSolo = { prev: null, dir: 1 };
    // Its form (Free play: the track's form, above).
    dj.form = djExpand(dj.forced || pick.form, r, djBpm(r, pick.ret)); dj.forced = null;
    // The ear: the style of the tune's genre and form, fresh for the track.
    djStyle = djStyleFor(r.id, dj.form.name); djEar = djEarNew(); djEarBass = djEarNew();
    // A main theme's return is not the last one again: another form, a
    // tempo up or down, and every other return from its middle part on (a
    // short edit).
    dj.bar = djStartPart(dj.form, pick.ret).at;
    dj.bpmBase = djBpm(r, pick.ret);
    dj.bpmTarget = Math.round(dj.bpmBase * (djStartPart(dj.form, pick.ret).tempo || 1)); dj.ease = 1;
    // No gap (owner, 2026-12-29): the tempo eased in over four bars, from
    // the mix (a slowed or quickened ending too); only the set's first track
    // starts at its own.
    if (!dj.bpm) { dj.bpm = dj.bpmTarget; retime(); }
    else dj.ease = Math.max(dj.ease || 1, Math.ceil(Math.abs(dj.bpm - dj.bpmTarget) / 4));
    revealed = false; revealing = false;
    djSave();
  }
  // Each band bar: the track's clock, the tempo eased towards the track's.
  function djBar() {
    dj.bar++; dj.st.eraS += barS();
    if (dj.bar % 8 === 0) djSave();
    if (dj.bpm !== dj.bpmTarget) { const d = dj.bpmTarget - dj.bpm; dj.bpm += Math.sign(d) * Math.min(Math.abs(d), dj.ease || 1); retime(); }
  }
  // At a calm section's end: the section of the form's part now due (the
  // next track first, past the form's end); djApply sets it up once begun.
  let djPending = null;
  function djCue(at) {
    if (dj.bar >= dj.form.total) {
      djTrack(); readTheme(); djSweep("open", at);
      note("dj-track-" + dj.tune.id);
    }
    // The pieces came after the track's form was laid out (they load with
    // the set): laid out again for the whole piece, early on.
    if (!dj.form.pieced && dj.bar < 24 && window.GOOD_SERVICE_RAG_PIECES && GOOD_SERVICE_RAG_PIECES[dj.tune.id]) dj.form = djExpand(dj.form.name, dj.tune, dj.bpmBase);
    const b = djBlockAt(dj.bar);
    dj.block = b; djPending = b;
    if (b.k !== "loop") dj.loop = false;
    if (b.k !== "outro") dj.outro = false;
    return djSectionFor(b, at);
  }
  // The filter: "rise" from 350 Hz to open over four bars (the breakdown),
  // "close" from four bars on to 700 Hz by the eighth (the outro), "dip"
  // (the dub version, below), "open" at once.
  function djSweep(how, at) {
    if (!djFilter || !ctx) return;
    const f = djFilter.frequency, t = Math.max(now(), at || 0), b = barS(), open = djOpen();
    f.cancelScheduledValues(0); f.setValueAtTime(f.value, now());
    if (how === "rise") { f.setValueAtTime(350, t); f.exponentialRampToValueAtTime(open, t + 4 * b); }
    else if (how === "close") { f.setValueAtTime(open, t + 4 * b); f.exponentialRampToValueAtTime(700, t + 8 * b); }
    // The dub's dip: down to 900 Hz over two bars, open again over two.
    // The mix: down to 1400 Hz over its four bars (the next track opens it).
    else if (how === "mix") { f.setValueAtTime(open, t); f.exponentialRampToValueAtTime(1400, t + 4 * b); }
    else if (how === "dip") { f.setValueAtTime(open, t); f.exponentialRampToValueAtTime(900, t + 2 * b); f.exponentialRampToValueAtTime(open, t + 4 * b); }
    else f.setValueAtTime(open, t);
  }
  // The echo throw: the tune's first note, held a bar, into the long echo.
  function djThrow(at) {
    if (!theme || !part("melody") || !(musicVolume() > 0)) return;
    const cell = theme.cells.find(function(c) { return c.length; });
    if (!cell) return;
    tone("square", hz(cell[0][1] + theme.octave), Math.max(0, at - now()), barS(), 0.022 * BAND,
      { voice: "melodica", bright: 1900, attack: 0.045, wobble: 11, detune: 5, echo: 0.95, pan: 0.3 });
  }
  function djText() {
    if (!dj || !dj.tune) return "";
    const NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    const b = dj.block, what = DJ_FORMS[dj.form.name].name + " form, part " + (b ? b.i + 1 : 1) + " of " + dj.form.parts.length + ": " + (b ? djPartName(b) : "starting");
    const main = rags().find(function(r) { return r.id === djMain(dj.map, climateId, dj.st.era); });
    const KIND = { main: dj.ret > 0 ? "the main theme again (return " + dj.ret + (dj.ret % 2 ? ", from its middle" : "") + ")" : "the main theme", medium: "in rotation", rare: "a rare one", guest: "a guest: the next hour's main theme" };
    return "DJ set, main theme " + (dj.st.era + 1) + " (" + Math.floor(dj.st.eraS / 60) + " of " + DJ_ERA_S / 60 + " min: " + (main ? main.title : "?") + "), track " + dj.st.t + ", " + KIND[dj.kind] + ": " + tuneName(dj.tune) +
      " in " + NAMES[dj.key] + " (" + (djShift > 0 ? "+" : "") + djShift + "), " + dj.bpm + (dj.bpm !== dj.bpmTarget ? " to " + dj.bpmTarget : "") + " bpm, bar " + Math.min(dj.bar, dj.form.total) + " of " + dj.form.total + ", " + what;
  }
  // The credit under the Music volume (owner, 2026-12-21, after a review:
  // "credit the composers proudly ... make its age part of the
  // aesthetic"): the map's tune, its composer and its year.
  function creditText() {
    const r = themeTune();
    if (!r || !part("theme")) return "";
    const by = !r.composer || r.composer === "Traditional" ? ", a traditional tune" : " by " + r.composer + (r.year ? ", " + r.year : "");
    return (dj ? "Now playing: " : "This map's tune: ") + r.title + by + ".";
  }
  // A chord held for two bars from now (a score, the trouble healed).
  function holdChord(c, glide) { setChord(c, glide); chordHeldUntil = now() + barS() * 2; }
  function startBand() {
    drumBus = ctx.createBiquadFilter(); drumBus.type = "lowpass"; drumBus.frequency.value = 5200; drumBus.Q.value = 0.5;
    const dg = ctx.createGain(); dg.gain.value = 0.8; drumBus.connect(dg); dg.connect(musicBus);
    const len = ctx.sampleRate; noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    retime(); seqOrigin = now() + 0.2; nextStep = 0;
    startSection("drift");
  }
  function startSection(name, home) {
    section = Object.assign({ name: name, home: !!home }, SECTIONS[name]); sectionBar = 0;
    if (name === "rag") {
      const list = rags();
      // A free-play drop plays its strain as written (djStrainTheme).
      const st = dj && dj.block && themeMain ? djStrainTheme(dj.block) : null;
      ragNow = st ? st.rag : theme ? (dj && themeMain ? themeMain.rag : theme.rag) : list[ragIndex++ % list.length];
      themeBar = 0;  // the band's harmony starts the strain again after it
      // Its first chord from the start, before the left hand comes in (a pickup bar has none).
      if (ragNow.chords.length) chord = { name: "rag", mood: 0, notes: ragNow.chords[0][1].slice() };
      section.len = ragNow.steps / 16;
      // Keep the tune in the melodica's range.
      const top = Math.max.apply(null, ragNow.melody.map(function(n) { return n[1]; }));
      section.octave = top + djShift + djMod > 86 ? -12 : 0;
      lastRagAt = now();
      if (dj) { dj.dropped = true; dj.loop = false; }
      note("rag-" + ragNow.id);
      return;
    }
    // One change a section, the rest kept (owner, 2026-12-20, after a
    // review: "develop rather than vary"): a bass line establishes itself,
    // a tune returns.
    if (!motif) motif = makeMotif();
    // The pools: the climate's arrangement, or the one band. Something not
    // in them (the arrangement switched, a new city) is replaced at once.
    const ar = arrangement(), gs = ar ? ar.grooves : GROOVES, bs = ar ? ar.basslines : BASSLINES, ks = ar ? ar.keys : KEY_STYLES;
    if (gs.indexOf(groove) < 0) groove = pick(gs);
    if (bs.indexOf(bassline) < 0) bassline = pick(bs);
    if (ks.indexOf(keyStyle) < 0) keyStyle = pick(ks);
    const other = function(pool, now) { const rest = pool.filter(function(x) { return x !== now; }); return rest.length ? pick(rest) : now; };
    // Good service back is the exception (owner, 2026-12-22): the homecoming
    // is the whole band under the theme, after the trouble's drums-less
    // drift: the drums come in, bass and keys at full, and (where the band's
    // own groove plays; a theme's waltz, swing or bossa keeps its own) a new
    // groove, bass line and keys style at once (review of #483: a glide had
    // no drums, so the change was not heard).
    if (section.home) {
      groove = other(gs, groove); bassline = other(bs, bassline); keyStyle = other(ks, keyStyle);
      Object.assign(section, { pad: 0.5, drums: 0.8, bass: 1, keys: 0.8, melody: 1 });
      section.change = "the whole band";
      return;
    }
    developOne();
  }
  // One change: a new groove, bass line, keys style or tune, the rest kept.
  // A section's start; in the long arrangement, every eight bars too.
  function developOne() {
    const ar = arrangement(), gs = ar ? ar.grooves : GROOVES, bs = ar ? ar.basslines : BASSLINES, ks = ar ? ar.keys : KEY_STYLES;
    const other = function(pool, now) { const rest = pool.filter(function(x) { return x !== now; }); return rest.length ? pick(rest) : now; };
    const change = pick(["groove", "bass", "keys", "motif"]);
    if (change === "groove") groove = other(gs, groove);
    else if (change === "bass") bassline = other(bs, bassline);
    else if (change === "keys") keyStyle = other(ks, keyStyle);
    else motif = makeMotif();
    section.change = change;
  }
  // A short tune: 3 to 6 notes over two bars on the key's major pentatonic,
  // moving mostly by step; played, then answered with a new ending.
  function makeMotif() {
    const n = 3 + Math.floor(Math.random() * 4), slots = [];
    // Over two of the band's bars (32 steps, or 24 in 3/4), its last four free.
    for (let st = Math.floor(Math.random() * 3) * 2; st < 2 * metre() - 4; st += 2) slots.push(st);
    const steps = []; while (steps.length < n && slots.length) steps.push(slots.splice(Math.floor(Math.random() * slots.length), 1)[0]);
    steps.sort(function(a, b) { return a - b; });
    let deg = 5 + Math.floor(Math.random() * 3);
    const notes = steps.map(function(st, i) {
      deg = Math.max(2, Math.min(10, deg + pick([-2, -1, -1, 1, 1, 2, 0])));
      const next = i + 1 < steps.length ? steps[i + 1] : 2 * metre();
      return { step: st, deg: deg, len: Math.min(6, Math.max(2, next - st)) };
    });
    const answer = notes.map(function(x) { return Object.assign({}, x); });
    answer.slice(-2).forEach(function(x) { x.deg = Math.max(2, Math.min(10, x.deg + pick([-3, -2, 2, 3]))); });
    answer[answer.length - 1].deg = 5 + pick([0, 2, 3]);  // home-ish: the key, its third or fifth
    return { call: notes, answer: answer, metre: metre() };
  }
  function degMidi(deg) { return 62 + Math.floor(deg / 5) * 12 + PENTA[((deg % 5) + 5) % 5]; }
  // The nearest note of the chord to m (within two semitones), for strong beats.
  function toChord(m) {
    const pcs = chord.notes.map(function(x) { return ((x % 12) + 12) % 12; });
    for (let d = 0; d <= 2; d++) for (const s of [d, -d]) if (pcs.indexOf(((m + s) % 12 + 12) % 12) >= 0) return m + s;
    return m;
  }
  function bassMidi(sym) {
    let r = chord.notes[0]; while (r > 45) r -= 12; while (r < 34) r += 12;
    if (sym === "5") return r + 7;
    if (sym === "8") return r + 12;
    if (sym === "3") {
      const pcs = chord.notes.map(function(x) { return (((x - chord.notes[0]) % 12) + 12) % 12; });
      return r + (pcs.indexOf(4) >= 0 ? 4 : pcs.indexOf(3) >= 0 ? 3 : 7);
    }
    return r;
  }
  function voicing() {
    return chord.notes.slice(1).map(function(m) { while (m < 60) m += 12; while (m > 72) m -= 12; return m; }).sort(function(a, b) { return a - b; });
  }
  function snare(at, peak) {
    const t = now() + at, src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; bp.type = "bandpass"; bp.frequency.value = 1900; bp.Q.value = 0.8;
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(bp); bp.connect(g); g.connect(drumBus); src.start(t, Math.random() * 0.5); src.stop(t + 0.2);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    og.gain.setValueAtTime(peak * 0.7, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(og); og.connect(drumBus); o.start(t); o.stop(t + 0.1);
  }
  function rim(at, peak) {
    const t = now() + at, o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = "square"; o.frequency.value = 820; bp.type = "bandpass"; bp.frequency.value = 1700; bp.Q.value = 3;
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    o.connect(bp); bp.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 0.04);
  }
  // The pad follows its switch and the section. (The "tape and road" part,
  // a tape hiss coming and going and the odd car swooshing by, was dropped,
  // owner 2026-12-12: not pleasant, and the real traffic is heard now.)
  // Set only when it changes, not again every 250 ms (owner, 2026-12-20: the
  // pad's bus once stood at 0.49, its target 0.003; see healGains()).
  let padSet = { node: null, target: null };
  function padTarget() { return part("pad") ? 0.006 * BAND * (section ? section.pad : 1) : 0; }
  // A new bed's first glide waits until the sound runs, and starts from an
  // explicit 0 a moment before (see startBed()).
  function levels() {
    if (!padBus || !ctx || ctx.state !== "running") return;
    const target = padTarget(), t = now();
    if (padSet.node === padBus && padSet.target === target) return;
    if (padSet.node !== padBus) { padBus.gain.cancelScheduledValues(0); padBus.gain.setValueAtTime(0, t); }
    padSet = { node: padBus, target: target };
    padBus.gain.setTargetAtTime(target, t + 0.01, 0.8);
  }
  // Steps due within LOOKAHEAD_S are scheduled now; steps already past
  // (the page was busy) are skipped but still move the bars on.
  function schedule() {
    if (!seqOrigin || !section) return;
    const t = now(), until = t + LOOKAHEAD_S;
    let guard = 0;
    while (seqOrigin + nextStep * stepS < until && guard++ < 256) {
      const at = seqOrigin + nextStep * stepS;
      // A bad bar must not stall the band: it is counted (barErrors, for the
      // checks) and a new section starts, so no bar repeats on and on.
      if (barPos === 0) try { bar(at); } catch (e) { barErrors++; try { startSection("drift"); section.barIndex = sectionBar++; plan = varyBar(0); barLen = 16; } catch (e2) {} }
      if (at >= t - 0.02 && ready() && musicVolume() > 0) try { step(barPos, at); } catch (e) { stepErrors++; lastStepError = String(e && e.message || e); }
      nextStep++;
      if (++barPos >= barLen) barPos = 0;
    }
  }
  // Each bar varies the section's patterns, so no bar-long loop repeats
  // exactly (owner, 2026-12-09: "the frequency of repetitions in it is much
  // too high"): kicks move or drop, hats thin out, the snare gets the odd
  // ghost note, the bass changes line or leaves notes out and walks up to
  // the next chord, the keys rest some bars and reorder the arpeggio, and
  // the melody leaves two bars of space after each phrase.
  function mutate(row, add, drop) {
    return row.split("").map(function(c, i) {
      if (c === "x") return Math.random() < drop && i % 4 !== 0 ? "." : "x";
      return Math.random() < add && i % 2 === 1 ? "x" : ".";
    }).join("");
  }
  function varyBar(b) {
    const style = metre() === 12 ? "waltz" : theme && themeNow() ? theme.rag.groove : null, fixed = style === "bossa" || style === "swing" || style === "waltz";
    // The section's groove and bass line all through it (one change a
    // section, startSection); a bar only varies them.
    const g = style === "waltz" ? WALTZ : style === "bossa" ? BOSSA : style === "swing" ? SWING : groove;
    const line = style === "waltz" ? [[0, b % 2 ? "5" : "R", 4]] : style === "bossa" ? BOSSA_BASS : style === "swing" ? SWING_BASS : bassline.filter(function(n, i) { return i === 0 || Math.random() > 0.25; });
    const walkUp = b % 2 === 1 && Math.random() < 0.4;
    const order = voicing().map(function(m, i) { return i; }).sort(function() { return Math.random() - 0.5; });
    // The tune develops: one note of it moves (a new tune is a section's change).
    if (b % 8 === 0 && b && motif) motif.call[Math.floor(Math.random() * motif.call.length)].deg += pick([-1, 1]);
    return {
      k: fixed ? g.k : mutate(g.k, 0.05, 0.2), s: fixed ? g.s : mutate(g.s, 0.04, 0), h: mutate(g.h, fixed ? 0 : 0.05, 0.3), rim: !!g.rim, swing: !!g.swing, style: style || "band",
      bass: walkUp && !fixed ? line.filter(function(n) { return n[0] < 12; }).concat([[12, "5", 1], [14, "8", 1]]) : line,
      keysRest: Math.random() < 0.3, order: order,
      skankSteps: style === "waltz" ? [4, 8] : !style && arrangement() && arrangement().skank ? arrangement().skank : Math.random() < 0.5 ? [2, 6, 10, 14] : pick([[2, 10], [6, 14], [2, 6, 14], [6, 10]])
    };
  }
  function bar(at) {
    const tense = level();
    if (dj) djBar();
    if (tense >= 0.3) lastTenseAt = now();
    if (calmBar && tense < 0.3 && !revealed && !dj) { calmS += calmBar; if (calmS >= revealS()) revealing = true; }
    calmBar = 0;
    // The long arrangement gives way at its next block to trouble, a
    // homecoming or a reveal (they would otherwise wait up to 32 bars).
    if (section.name === "arc" && sectionBar > 0 && sectionBar < section.len && sectionBar % 4 === 0 &&
        (tense > 0.3 || homeDue || revealing || settled || (wasTense && themeOn() && tense < 0.3))) sectionBar = section.len;
    // A form's part gives way to trouble within two bars.
    if (dj && section.dj && section.name !== "rag" && sectionBar > 0 && sectionBar < section.len && sectionBar % 2 === 0 && tense > 0.3) sectionBar = section.len;
    if (sectionBar >= section.len) {
      const ragDue = !dj && part("rag") && rags().length && tense < 0.3 && (revealed || !themeOn()) && ["arc", "walk", "ride", "glide"].indexOf(section.name) >= 0 &&
        now() - lastRagAt >= RAG_GAP_S && now() - lastTenseAt >= RAG_CALM_S && Math.random() < RAG_CHANCE;
      // Healed on this very boundary counts too (wasTense: the last bar's trouble).
      // A due reveal waits for a calm boundary (revealing stays until it plays).
      const home = (homeDue || revealing || (wasTense && themeOn())) && !nextSection && tense < 0.3;
      const ar = arrangement(), next = settled ? SETTLED_NEXT : ar && ar.next && ar.next[section.name] || section.next;
      // Free play: the DJ's move, at a calm end (a homecoming first).
      if (dj && tense < 0.3 && !nextSection && !home) nextSection = djCue(at);
      // In trouble the set goes on (owner, 2026-12-27: "I've opened a free
      // play city, but there seem to be one tune all the time"): the DJ's
      // moves wait for calm, so a city in trouble for long, as a big free
      // map is while its network is built, kept one track, bars past its
      // end. A track past its end gives way to the next at a section's end,
      // its tune unfinished in the drift as the last one's was; the filter
      // opened again, should the outro have begun to close it.
      if (dj && tense >= 0.3 && dj.bar >= dj.form.total) { djTrack(); readTheme(); djSweep("open", at); note("dj-track-" + dj.tune.id); }
      // A set does not stop: in free play a rest is a glide.
      const name = nextSection || (tense > 0.3 ? "drift" : home ? "glide" : ragDue ? "rag" : pick(next));
      startSection(dj && name === "hush" ? "glide" : name, home);
      if (dj && dj.loop && section.name === "glide") { section.loop = true; section.change = "the breakdown"; }
      // The form's part, set up in the section it plays in.
      if (dj && djPending && name === nextSection) djApply(djPending, at);
      djPending = null;
      if (home) {
        // Coming home: the whole strain, from its first bar, every bar of it
        // (once revealed; before, the band comes home to what it has heard).
        section.home = true; section.len = 8; themeBar = 0; themeVariant = "plain";
        wasTense = false;  // the recovery is spent: one glide home, not two
        if (revealing) { revealed = true; revealing = false; section.reveal = true; }
      }
      nextSection = null; homeDue = false;
    }
    section.barIndex = sectionBar++;
    if (section.name === "arc" && section.barIndex % 4 === 0) {
      Object.assign(section, arcLevels(section.barIndex / 4));
      if (section.barIndex > 0 && section.barIndex % 8 === 0) developOne();
    }
    // A new metre (a waltz theme on or off) starts a new tune in it.
    barLen = section.name === "rag" ? 16 : metre();
    if (motif && section.name !== "rag" && motif.metre !== barLen) motif = makeMotif();
    plan = varyBar(section.barIndex);
    if (section.name === "rag") return;
    if (tense < 0.3 && themeOn() && !revealed) calmBar = barS();
    const fragment = themeFragment();
    // Unfinished: the cadence bar is skipped, back to the strain's first.
    if (fragment && themeBar % 8 === 7) themeBar++;
    // The breakdown loops the strain's first bar.
    if (section.loop) themeBar = 0;
    // A form's part plays its own bar of the tune (a tag its last two, an
    // intro its tail...).
    const djPart = dj && section.dj && ["band", "loop", "outro", "drop"].indexOf(section.dj.k) < 0 ? section.dj : null;
    // A part with another strain plays it, with its harmony (djStrains).
    if (dj && themeMain) theme = section.dj && !fragment && djStrainTheme(section.dj) || themeMain;
    if (djPart && !fragment) themeBar = djThemeBar(djPart);
    plan.theme = themeNow() || fragment ? themeBar % 8 : null;
    plan.fragment = fragment;
    themeBar++;
    // Healed after trouble: the next section brings the theme home.
    if (themeOn() && wasTense && !fragment && section.name !== "rag") homeDue = true;
    wasTense = fragment;
    if (plan.theme !== null) {
      if (at >= chordHeldUntil) setChord(theme.harmony[plan.theme], 0.3, at);
      if (theme.comp[plan.theme].length) plan.skankSteps = theme.comp[plan.theme].filter(function(x) { return x < barLen; });
      if (plan.fragment) themeVariant = "plain";
      else if (section.barIndex % 4 === 0 && !section.home) themeVariant = pick(["plain", "plain", "sparse", "motif"]);
    } else if (section.barIndex % 2 === 0 && at >= chordHeldUntil) setChord(nextChord(level()), 0.5, at);
    plan.dj = null;
    plan.headRest = !!(dj && themeMain && section.dj && !fragment && djWrapRests(section.dj));
    if (djPart && !fragment && plan.theme !== null) djPlanBar(djPart);
  }
  function step(s, at) {
    // Swing: the second eighth of each beat (r.beat steps; four, unless a
    // tune's step is an eighth) two thirds of the way through it; otherwise
    // a light lilt on the odd sixteenths.
    const r0 = section.name === "rag" ? ragNow : null, beat = r0 && r0.beat || 4;
    const swung = r0 ? r0.groove === "swing" : !!(plan && plan.swing);
    const tense = level(), rel = at - now(), swing = swung ? (s % beat === beat / 2 ? stepS * beat / 6 : 0) : s % 2 === 1 ? stepS * 0.14 : 0;
    const loose = function() { return (Math.random() * 2 - 1) * 0.35 * stepS * tense; };
    const off = function(x) { return Math.max(0, rel + swing + x); };
    if (section.name === "rag") { ragStep(section.barIndex * 16 + s, s, off, loose, tense); return; }
    // A form's part (Free play: the track's form): a stinger is one chord;
    // a break stops the band but for its first beat; some parts mute a part.
    const dd = plan && plan.dj;
    if (dd && section.dj.k === "stinger") { if (s === 0) djStinger(off(0), !!section.dj.soft); return; }
    if (dd && dd.brk) {
      if (dd.hit && s === 0) djStinger(off(0), false);
      if (part("melody")) dd.line.forEach(function(n) { if (n[0] === s) djVoice(n, off(loose())); });
      return;
    }
    const lastBar = section.barIndex === section.len - 1, keyStyleNow = keyStyle;
    const nextHasDrums = !lastBar || ["walk", "ride"].indexOf(nextSection || "") >= 0 || section.drums > 0;
    // Drums.
    if (section.drums > 0 && part("drums") && !(dd && dd.mute.drums)) {
      const ar = arrangement(), lv = section.drums * (ar && plan.style === "band" ? ar.drums : 1), drop = function() { return Math.random() < 0.35 * tense; };
      if (plan.k[s] === "x" && !drop()) kick(off(loose()), 0.16 * lv * BAND, drumBus);
      if (lastBar && s >= barLen - 4 && nextHasDrums) snare(off(loose()), (0.025 + 0.012 * (s - barLen + 4)) * BAND);
      else if (plan.s[s] === "x" && !drop()) { if (lv >= 1 && !plan.rim) snare(off(loose()), 0.06 * BAND); else rim(off(loose()), 0.05 * BAND); }
      if (plan.h[s] === "x" && !drop()) hat(off(loose()), (s % 4 === 0 ? 0.03 : 0.018) * lv * BAND, drumBus);
    }
    // The bass settles as service improves (owner, 2026-12-23): each note
    // is missed with a chance of half the tension, so in trouble the line
    // is hesitant and as the network gets better it steadies, smoothly,
    // with no threshold. Missing notes, never late ones (2026-12-22); the
    // band bass's note on beat one always plays, the line's anchor.
    const bassMisses = function() { return Math.random() < 0.5 * tense; };
    // The theme unfinished: a hesitant bass, the bar's root on beat one or
    // not at all.
    if (plan.fragment && section.bass === 0 && part("bass") && s === 0 && !bassMisses())
      tone("sawtooth", hz(bassMidi("R")), off(0), 6 * stepS, 0.05 * BAND,
        { voice: "bass", bright: 600, detune: 4, wobble: 2, echo: 0, attack: 0.02, pan: -0.05 });
    // Bass.
    // A form's bass line (a bass solo, the baixaria under a variation).
    if (dd && dd.bassLine && section.bass > 0 && part("bass")) dd.bassLine.forEach(function(n) { if (n[0] === s) djVoice([n[0], n[1], n[2], "bass", 1], off(0)); });
    if (section.bass > 0 && part("bass") && !(dd && (dd.mute.bass || dd.bassLine))) plan.bass.forEach(function(n) {
      if (n[0] !== s || (s !== 0 && bassMisses())) return;
      tone("sawtooth", hz(bassMidi(n[1])), off(0), n[2] * stepS * 1.1, 0.07 * section.bass * BAND,
        { voice: "bass", bright: 700, detune: 4, wobble: 2, echo: 0, attack: 0.01, pan: -0.05 });
    });
    // Keys.
    if (section.keys > 0 && part("keys") && !plan.keysRest && !(dd && dd.mute.keys)) {
      const v = voicing(), lv = section.keys, keyStyle = section.keyStyle || keyStyleNow;
      // The climate's arrangement (when the band's own groove plays): its keys' echo, its arpeggio's pace.
      const kar = plan.style === "band" ? arrangement() : null, ke = function(e) { return kar ? kar.keyEcho : e; }, arpEvery = kar && kar.arpEvery || 2;
      // In 3/4 every style plays the waltz's chords where the plan puts them
      // (two and three, or the theme's left hand), in its own colour: the
      // organ held a beat, the arpeggio's triangle rolled up the chord.
      if (barLen === 12) {
        if (plan.skankSteps.indexOf(s) >= 0) v.forEach(function(m, i) {
          if (keyStyle === "organ") tone("sine", hz(m), off(0), stepS * 3.5, 0.012 * lv * BAND, { voice: "organ", bright: 1800, attack: 0.04, wobble: 9, echo: 0.2, pan: -0.25 });
          else if (keyStyle === "arp") tone("triangle", hz(m), off(loose() + i * stepS * 0.18), 0.3, 0.012 * lv * BAND, { bright: 2400, echo: 0.45, pan: -0.35 });
          else tone("square", hz(m), off(loose()), 0.14, 0.011 * lv * BAND, { voice: "organ", bright: 1500, echo: 0.3, detune: 5, pan: -0.3 });
        });
      } else if (keyStyle === "skank" && plan.skankSteps.indexOf(s) >= 0) v.forEach(function(m) { tone("square", hz(m), off(loose()), 0.14, 0.011 * lv * BAND, { voice: "organ", bright: 1500, echo: ke(0.3), detune: 5, pan: -0.3 }); });
      else if (keyStyle === "arp" && s % arpEvery === 0) {
        const seq = plan.order.map(function(i) { return v[i]; }).concat([v[plan.order[0]] + 12]), m = seq[(s / arpEvery) % seq.length];
        // A skipped arpeggio note skips only itself: the melodica still plays.
        if (Math.random() >= 0.25) tone("triangle", hz(m), off(loose()), 0.3 * arpEvery / 2, 0.02 * lv * BAND, { bright: 2400, echo: ke(0.45), pan: -0.35 });
      } else if (keyStyle === "organ" && (s === 0 || s === 8)) v.forEach(function(m) { tone("sine", hz(m), off(0), barS() * 0.45, 0.012 * lv * BAND, { voice: "organ", bright: 1800, attack: 0.08, wobble: 9, echo: ke(0.2), pan: -0.25 }); });
    }
    // A form's part: its own line, in its voices.
    if (dd) { if (part("melody")) dd.line.forEach(function(n) { if (n[0] === s) djVoice(n, off(loose())); }); return; }
    // Melodica: the call over two bars, the answer over the next two.
    if (section.melody > 0 && motif && part("melody")) {
      // Call (bars 0-1), space, answer (bars 4-5), space.
      const phraseBar = section.barIndex % 8, line = phraseBar < 2 ? motif.call : motif.answer, pos = (phraseBar % 2) * barLen + s;
      // Coming home, the theme plays every bar of its strain (once revealed).
      const whole = (section.home || section.loop) && plan.theme !== null && themeStage() === 2;
      if (!whole && (phraseBar % 4 >= 2 || (section.melody < 1 && phraseBar >= 4 && section.name !== "arc"))) return;
      // The theme: the tune of the rag's bar now sounding, at half speed.
      if (dj && plan.headRest) return;
      if (plan.theme !== null && themeVariant !== "motif") {
        // Unfinished: the phrase's first bar only, its opening notes, never its last.
        let cell = theme.cells[plan.theme];
        if (plan.fragment) cell = phraseBar % 2 ? [] : cell.slice(0, Math.min(3, cell.length - 1));
        // Not yet revealed: the opening notes of each phrase, then its first bar.
        else if (themeStage() === 0) cell = phraseBar % 2 ? [] : cell.slice(0, 3);
        else if (themeStage() === 1) cell = phraseBar % 2 ? [] : cell;
        cell.forEach(function(n) {
          if (n[0] * theme.scale !== s) return;
          if (themeVariant === "sparse" && s % 8 !== 0 && Math.random() < 0.45) return;
          tone("square", hz(n[1] + theme.octave), off(loose()), Math.max(1, n[2]) * theme.scale * stepS * 1.1, 0.022 * section.melody * BAND,
            { voice: "melodica", bright: 1900, attack: 0.045, wobble: 11, detune: 5, echo: 0.5, pan: 0.3 });
        });
        return;
      }
      line.forEach(function(n) {
        if (n.step !== pos) return;
        let m = degMidi(n.deg); if (pos % 8 === 0 || plan.theme !== null) m = toChord(m);
        tone("square", hz(m), off(loose()), n.len * stepS * 1.2, 0.022 * section.melody * BAND,
          { voice: "melodica", bright: 1900, attack: 0.045, wobble: 11, detune: 5, echo: 0.5, pan: 0.3 });
      });
    }
  }

  // One sixteenth of the rag phrase now playing. Rags are in 2/4: a rag bar
  // is half a band bar, its beats on sixteenths 0 and 4.
  function ragStep(pos, s, off, loose, tense) {
    const r = ragNow;
    if (!r) return;
    // Two beats a bar (a march, or a 4/4 tune as two halves); a waltz is
    // one-two-three: the kick on the first beat, the rim on the others.
    if (section.drums > 0 && part("drums")) {
      if (r.groove === "bossa") {
        // The bossa over two of the tune's bars (sixteen steps).
        const q = pos % 16;
        if (q % 8 === 0) kick(off(loose()), 0.12 * BAND, drumBus);
        else if (q % 8 === 6) kick(off(loose()), 0.07 * BAND, drumBus);
        if (BOSSA.s[q] === "x") rim(off(loose()), 0.04 * BAND);
        if (pos % 2 === 0) hat(off(loose()), (pos % 4 === 0 ? 0.014 : 0.009) * BAND, drumBus);
      } else if (r.groove === "swing") {
        // Four beats over the tune's bar (b steps each): kick on every beat,
        // stronger on one; rim on two and four; ride on the beats and the
        // swung eighth before two and four.
        const b = r.beat || 4, q = pos % (4 * b);
        if (q % b === 0) kick(off(loose()), (q === 0 ? 0.1 : 0.05) * BAND, drumBus);
        if (q % (2 * b) === b) rim(off(loose()), 0.045 * BAND);
        if (q % b === 0) hat(off(loose()), 0.02 * BAND, drumBus);
        else if (q % (2 * b) === b + b / 2) hat(off(loose()), 0.012 * BAND, drumBus);
      } else if (r.waltz) {
        if (pos % 12 === 0) kick(off(loose()), 0.14 * BAND, drumBus);
        else if (pos % 4 === 0) rim(off(loose()), 0.035 * BAND);
      } else {
        if (pos % 8 === 0) kick(off(loose()), 0.14 * BAND, drumBus);
        if (pos % 8 === 4) rim(off(loose()), 0.045 * BAND);
        if (pos % 4 === 2) hat(off(loose()), 0.016 * BAND, drumBus);
      }
    }
    r.bass.forEach(function(n) {
      if (n[0] !== pos) return;
      let m = n[1]; while (m > 47) m -= 12; while (m < 33) m += 12;
      if (part("bass")) tone("sawtooth", hz(m), off(0), n[2] * stepS * 1.1, 0.07 * BAND,
        { voice: "bass", bright: 700, detune: 4, wobble: 2, echo: 0, attack: 0.01, pan: -0.05 });
    });
    r.chords.forEach(function(c) {
      if (c[0] !== pos) return;
      // The chord the cues and stop notes build on, while the rag plays.
      chord = { name: "rag", mood: 0, notes: c[1].slice() };
      if (part("keys")) c[1].forEach(function(m) {
        while (m < 55) m += 12; while (m > 72) m -= 12;
        tone("square", hz(m), off(loose()), 0.14, 0.009 * BAND, { voice: "organ", bright: 1500, echo: 0.25, detune: 5, pan: -0.3 });
      });
    });
    if (part("melody")) r.melody.forEach(function(n) {
      if (n[0] !== pos) return;
      tone("square", hz(n[1] + section.octave), off(loose()), Math.max(1, n[2]) * stepS * 1.1, 0.024 * BAND,
        { voice: "melodica", bright: 1900, attack: 0.03, wobble: 9, detune: 5, echo: 0.4, pan: 0.3 });
    });
  }

  // ---- Voices ----------------------------------------------------------------
  function panner(pan, isFx) {
    const dest = outBus(isFx);
    if (!ctx.createStereoPanner) return dest;
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0)); p.connect(dest); return p;
  }
  // Each band instrument's own voice (owner, 2026-12-21, after a review:
  // "not more realistic, more individual"), while the experiment is on:
  // - melodica: a reed's harmonics (odd ones strong, even ones there), a
  //   breath of air at the start, a small scoop up into the pitch, and the
  //   note held while the air lasts instead of fading at once;
  // - organ: drawbars (8', 4', 2 2/3', 2', 1 3/5', 1'), a key click, a
  //   rotary shimmer (a slow tremolo), held flat and let go at once;
  // - bass: three soft harmonics, a slower attack and a filter that opens
  //   only a little: round, not buzzing.
  const VOICE_HARMONICS = {
    melodica: [1, 0.42, 0.62, 0.22, 0.38, 0.12, 0.22, 0.08, 0.12, 0.05],
    organ: [1, 0.8, 0.55, 0.38, 0.22, 0.18, 0, 0.14],
    bass: [1, 0.32, 0.1, 0.03]
  };
  // Each voice's level against the plain one's, so the band's balance stays:
  // a held note carries more than a fading one (measured with
  // tools/band-voices.cjs, the mean level of each phrase within 1 dB).
  const VOICE_TRIM = { melodica: 0.85, organ: 0.6, bass: 0.45 };
  let voiceWaves = null, tapNode = null;
  function voiceWave(v) {
    if (!voiceWaves || voiceWaves.ctx !== ctx) voiceWaves = { ctx: ctx };
    if (!voiceWaves[v]) {
      const h = VOICE_HARMONICS[v], re = new Float32Array(h.length + 1), im = new Float32Array(h.length + 1);
      h.forEach(function(a, i) { im[i + 1] = a; });
      voiceWaves[v] = ctx.createPeriodicWave(re, im);
    }
    return voiceWaves[v];
  }
  function voiceOf(opt) { return opt.voice && VOICE_HARMONICS[opt.voice] && ctx.createPeriodicWave && option("voices") ? opt.voice : null; }
  // One note: two voices a few cents apart, a slight tape wobble, a filter
  // that closes as it fades; opt: bright, detune, wobble, attack, echo, pan,
  // bend (semitones it slides by over the note), voice (above).
  function tone(type, f, at, len, peak, opt) {
    opt = opt || {};
    const voice = voiceOf(opt);
    if (voice) { voiced(voice, f, at, len, peak, opt); return; }
    const t = now() + (at || 0), g = ctx.createGain(), filt = ctx.createBiquadFilter(), out = panner(opt.pan);
    filt.type = "lowpass"; filt.Q.value = 0.8;
    const bright = (opt.bright || 2600) * climate.bright;
    filt.frequency.setValueAtTime(bright, t); filt.frequency.exponentialRampToValueAtTime(Math.max(300, bright * 0.3), t + len);
    const wob = ctx.createOscillator(), wd = ctx.createGain();
    wob.frequency.value = 5.2; wd.gain.value = opt.wobble == null ? 5 : opt.wobble;
    wob.connect(wd);
    const spread = opt.detune == null ? 7 : opt.detune;
    (spread === 0 ? [0] : [-spread, spread]).forEach(function(c) {
      const o = ctx.createOscillator();
      o.type = type;
      if (Array.isArray(f)) { o.frequency.setValueAtTime(f[0], t); o.frequency.exponentialRampToValueAtTime(f[1], t + len * 0.7); }
      else {
        o.frequency.setValueAtTime(f, t);
        if (opt.bend) o.frequency.exponentialRampToValueAtTime(f * Math.pow(2, opt.bend / 12), t + len * 0.8);
      }
      o.detune.value = c + (opt.cents || 0); wd.connect(o.detune);
      o.connect(filt); o.start(t); o.stop(t + len + 0.05);
    });
    wob.start(t); wob.stop(t + len + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + (opt.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    filt.connect(g); g.connect(out);
    const e = fxDepth > 0 ? fxEcho : echo;
    if (e && opt.echo !== 0) { const s = ctx.createGain(); s.gain.value = opt.echo || 0.35; g.connect(s); s.connect(e); }
  }
  // A note in an instrument's own voice (VOICE_HARMONICS): the same two
  // detuned oscillators, tape wobble, pan and echo as tone(), its own
  // wave, envelope and touch. Never louder than tone()'s peak.
  function voiced(voice, f, at, len, peak, opt) {
    peak *= VOICE_TRIM[voice];
    const t = now() + (at || 0), g = ctx.createGain(), filt = ctx.createBiquadFilter(), out = panner(opt.pan);
    g.gain.value = 0;
    filt.type = "lowpass"; filt.Q.value = voice === "bass" ? 0.5 : 0.7;
    const bright = (opt.bright || 2600) * climate.bright;
    if (voice === "bass") {
      // Opens a little over the attack, then closes: no click, no buzz.
      filt.frequency.setValueAtTime(bright * 0.45, t); filt.frequency.linearRampToValueAtTime(bright * 0.8, t + 0.05);
      filt.frequency.exponentialRampToValueAtTime(Math.max(180, bright * 0.35), t + len);
    } else {
      filt.frequency.setValueAtTime(bright, t); filt.frequency.exponentialRampToValueAtTime(Math.max(400, bright * (voice === "organ" ? 0.8 : 0.55)), t + len);
    }
    const wob = ctx.createOscillator(), wd = ctx.createGain();
    wob.frequency.value = 5.2; wd.gain.value = opt.wobble == null ? 5 : opt.wobble;
    wob.connect(wd);
    const spread = opt.detune == null ? 7 : opt.detune, end = t + len + 0.08;
    (spread === 0 ? [0] : [-spread, spread]).forEach(function(c) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(voiceWave(voice));
      o.frequency.setValueAtTime(f, t);
      o.detune.setValueAtTime(c + (opt.cents || 0) - (voice === "melodica" ? 22 : 0), t);
      // The melodica's scoop: a little flat as the air starts, up to pitch.
      if (voice === "melodica") o.detune.linearRampToValueAtTime(c + (opt.cents || 0), t + 0.07);
      wd.connect(o.detune);
      o.connect(filt); o.start(t); o.stop(end);
    });
    wob.start(t); wob.stop(end);
    // The envelope: 0.0001 -> peak -> held -> 0.0001, each instrument its own.
    const hold = voice === "organ" ? 1 : voice === "melodica" ? 0.7 : 0.55;
    const att = voice === "organ" ? 0.004 : voice === "melodica" ? 0.05 : 0.03;
    const rel = voice === "organ" ? 0.03 : voice === "melodica" ? 0.09 : 0.12;
    const top = t + Math.min(att, len * 0.4), off = Math.max(top + 0.01, t + len - rel);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, top);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * hold), Math.min(off, top + 0.12));
    g.gain.setValueAtTime(Math.max(0.0001, peak * hold), off);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.02);
    filt.connect(g);
    if (voice === "organ") {
      // The rotary shimmer: a slow tremolo, about a tenth deep.
      const trem = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      trem.gain.value = 0.9; lfo.frequency.value = 5.8; depth.gain.value = 0.1;
      lfo.connect(depth); depth.connect(trem.gain); g.connect(trem); trem.connect(out);
      lfo.start(t); lfo.stop(end);
    } else g.connect(out);
    // A breath (melodica) or a key click (organ): a few ms of filtered
    // noise at the start, well under the note.
    if ((voice === "melodica" || voice === "organ") && noise) {
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
      // Silent from the start: a gain is 1 until its first event, and a
      // buffer started between samples let one sample of noise through at
      // full level (a 0.001 click measured at 0.11; 2026-12-21).
      ng.gain.value = 0;
      src.buffer = noise; bp.type = "bandpass";
      bp.frequency.value = voice === "organ" ? 3200 : Math.min(4000, f * 3); bp.Q.value = voice === "organ" ? 1.5 : 0.9;
      const d = voice === "organ" ? 0.012 : 0.09, np = peak * (voice === "organ" ? 0.35 : 0.3);
      ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(np, t + d * 0.3); ng.gain.exponentialRampToValueAtTime(0.0001, t + d);
      src.connect(bp); bp.connect(ng); ng.connect(out); src.start(t, Math.random() * 0.5); src.stop(t + d + 0.02);
    }
    const e = fxDepth > 0 ? fxEcho : echo;
    if (e && opt.echo !== 0) { const s = ctx.createGain(); s.gain.value = opt.echo || 0.35; g.connect(s); s.connect(e); }
  }
  // A short fixed phrase per instrument, in D at 84 bpm (a step 0.18 s):
  // the same calls and levels the band uses. Returns its length in seconds.
  function audition(name) {
    if (!ctx) return 0;
    const st = 60 / 84 / 4, L = 0.5;  // BAND
    if (name === "melodica") {
      [[0, 74, 4], [4, 76, 2], [6, 78, 2], [8, 81, 6], [16, 79, 2], [18, 78, 2], [20, 76, 4], [24, 74, 8]].forEach(function(n) {
        tone("square", hz(n[1]), 0.2 + n[0] * st, n[2] * st * 1.2, 0.022 * L, { voice: "melodica", bright: 1900, attack: 0.045, wobble: 11, detune: 5, echo: 0.5, pan: 0.3 });
      });
      return 0.2 + 34 * st;
    }
    if (name === "organ") {
      const chords = [[62, 66, 69], [62, 67, 71], [61, 64, 69], [62, 66, 69]];
      chords.forEach(function(c, b) {
        [2, 6, 10, 14].forEach(function(k) { c.forEach(function(m) {
          tone("square", hz(m), 0.2 + (b * 16 + k) * st, 0.14, 0.011 * L, { voice: "organ", bright: 1500, echo: 0.3, detune: 5, pan: -0.3 });
        }); });
      });
      chords.forEach(function(c, b) { c.forEach(function(m) {
        tone("sine", hz(m), 0.2 + (64 + b * 8) * st, 16 * st * 0.45 * 2, 0.012 * L, { voice: "organ", bright: 1800, attack: 0.08, wobble: 9, echo: 0.2, pan: -0.25 });
      }); });
      return 0.2 + 100 * st;
    }
    if (name === "bass") {
      const line = [[0, 38, 3], [3, 38, 1], [6, 45, 2], [8, 38, 3], [11, 50, 1], [14, 45, 2]];
      [0, 16, 32, 48].forEach(function(b, i) { line.forEach(function(n) {
        tone("sawtooth", hz(n[1] + (i === 2 ? 5 : 0)), 0.2 + (b + n[0]) * st, n[2] * st * 1.1, 0.07 * L, { voice: "bass", bright: 700, detune: 4, wobble: 2, echo: 0, attack: 0.01, pan: -0.05 });
      }); });
      return 0.2 + 66 * st;
    }
    return 0;
  }
  function kick(at, peak, dest) {
    const t = now() + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(dest || outBus()); o.start(t); o.stop(t + 0.25);
  }
  function hat(at, peak, dest) {
    const t = now() + at, n = Math.floor(ctx.sampleRate * 0.05), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; hp.type = "highpass"; hp.frequency.value = 7000;
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    s.connect(hp); hp.connect(g); g.connect(dest || outBus()); s.start(t);
  }
  // ---- A bus's doors ---------------------------------------------------------
  // The doors of a European city bus (owner, 2026-12-12: "drop the bus's
  // break sound and make the door sound European, like a Mercedes Citaro. A
  // separate sound for opening and closing"); synthesised, after the way
  // such pneumatic doors sound, no recording used.
  // The sounds follow a recording of a Citaro O530 G's doors (owner,
  // 2026-12-14: "Please improve the bus's doors still"; a YouTube video, so
  // measured, not used). Its first 14 s hold two full cycles, each an
  // opening and a closing (owner: "There's full opening, closing, opening
  // and closing before the 0:14 second of the video. After that they start
  // messing up with them too much"); the second repeats the first 7.21 s
  // later, and what both have (the lower of the two, per band, against the
  // bus's idle) is drawn here. It is air and knocks, broadband; no steady
  // tone repeats. Times from the valve's first sound:
  // - opening (2.5 s): the valve, a burst of air across the whole range
  //   (0.45 s, +12 dB) with a knock in it at 0.2 s (+22 dB, a 63 Hz body);
  //   a puff high up (4-11 kHz) at 0.6 s; a steady hiss there while the
  //   leaves swing (0.85-1.65 s, +12 dB); the knock at their stop (1.65 s,
  //   +17 dB) and two smaller ones after it (2.04, 2.19 s); and a last puff
  //   of air at 2.39 s;
  // - closing (2.2 s): a sharp click of the valve (+19 dB, 50 ms),
  //   a hiss of air (0.3 s), a thump at 250-600 Hz (0.45 s, +21 dB), a
  //   softer rush while the leaves start, a knock at 1.0 s and a high puff;
  //   then a loud rumble as they swing in (0.5 s, up to +28 dB, a 63 Hz
  //   body), and the seal, the loudest sound of the cycle (+33 dB, all of
  //   it up to 5 kHz and a heavy 63 Hz body), fading over 0.3 s.
  // The levels here halve the recording's differences in dB, so the quieter
  // parts still carry from a map's height.
  // In the game's style (owner, 2026-12-14: "shall we adjust them to fit
  // the game's style now?"), like every other sound here: warm and lo-fi,
  // and in the music. The air stops below 5 kHz (times the climate's
  // brightness, as the band's filters), not 11; each knock's body is a note
  // of the chord now sounding (the bass's register: the root under the stop
  // and the seal, the fifth and third under the smaller knocks), two voices
  // a few cents apart with the band's tape wobble; and the knocks send to
  // the tape echo, as the cues do.
  // No warning tone: the recording has none, and the owner asked for none
  // (2026-12-14: "The beep isn't needed").
  // - Opening as the bus serves a stop; closing once boarding is over
  //   (owner, 2026-12-14: "the closing sound should be played after the
  //   boarding finished, not at the moment when the bus starts moving").
  // When: the last passenger has boarded (the simulation's moves, one each
  // NORMAL_DWELL_PER_PAX), or DOOR_LEAD_MS before the bus may leave, whichever
  // is later, so at a timing point it waits with its doors open; and at least
  // DOOR_OPEN_MS after they opened. At an ordinary stop the bus leaves
  // NORMAL_DWELL_CONSTANT (2.1 s) after the last boarder, after the closing's
  // seal has faded (1.5 s). A bus that leaves before (a network change) closes
  // them as it goes.
  // Heard at the bus's place like the waiting crowds (owner, 2026-12-14:
  // "make the door sound 4x quieter and with the same range as waiting
  // passengers"): with the zoom and the crowds' narrower focus
  // (CROWD_FOCUS_WIDTH, and its boost), so a stop near the middle, zoomed
  // in, is clearest; DOOR_LEVEL a quarter of the levels below.
  const DOOR_AIR = 0.023, DOOR_KNOCK = 0.03, DOOR_TOP = 5000, DOOR_ECHO = 0.25, DOOR_LEVEL = 0.25;
  // The knocks' notes at half weight, so the seal's loudest 100 ms stayed as
  // it was before the notes (before DOOR_LEVEL).
  const DOOR_BODY = 0.5;
  function doorGain(where) {
    const on = option("onScreen"), width = Math.min(focusWidth(), CROWD_FOCUS_WIDTH), boost = on ? focusBoost(width) : 1;
    const spot = on ? spotOf(where, width).gain : 1, z = engineZoomGain() * spot * boost;
    lastStopGain = { gain: z, zoom: engineZoomGain(), spot: spot, width: width, boost: boost, level: DOOR_LEVEL };
    return z * DOOR_LEVEL;
  }
  // Air: noise through a filter (type at f, quality q), rising over `rise` s
  // to `peak`, held to `hold` of dur, gone after dur.
  function doorNoise(t, dur, type, f, q, peak, rise, out, hold) {
    if (!noise) return;
    // Silent until t (a gain is 1 until its first event: a click otherwise).
    const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noise; n.loop = true; bp.type = type; bp.Q.value = q; bp.frequency.value = f;
    g.gain.value = 0; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + rise);
    if (hold) g.gain.setValueAtTime(peak, t + dur * hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // Warm: nothing above DOOR_TOP (the climate's brightness).
    const warm = ctx.createBiquadFilter(); warm.type = "lowpass"; warm.Q.value = 0.5; warm.frequency.value = DOOR_TOP * climate.bright;
    n.connect(bp); bp.connect(warm); warm.connect(g); g.connect(out); n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.02);
  }
  // Air high up (4-11 kHz): a puff, or a steady hiss when held.
  function doorHiss(t, dur, peak, out, hold) { doorNoise(t, dur, "highpass", 2500, 0.7, peak, hold ? 0.08 : 0.01, out, hold); }
  // Air across the whole range (the valve, the leaves' rush).
  function doorRush(t, dur, peak, out, hold) { doorNoise(t, dur, "bandpass", 1500, 0.25, peak, 0.03, out, hold); }
  // A knock: noise under `top` Hz (at most DOOR_TOP, times the climate's
  // brightness), centred near 800 Hz, at its peak in 5 ms, a third of it
  // after 60 ms, then rattling away over `dur`; under it `weight` of the
  // peak as a note at `body` Hz, two voices 7 cents apart with the tape
  // wobble, falling a fourth; some of it to the tape echo.
  function doorKnock(t, dur, body, peak, out, top, weight) {
    const g = ctx.createGain(); g.gain.value = 1; g.connect(out);
    if (fxEcho) { const e = ctx.createGain(); e.gain.value = DOOR_ECHO; g.connect(e); e.connect(fxEcho); }
    if (noise) {
      const n = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), pk = ctx.createBiquadFilter(), ng = ctx.createGain();
      n.buffer = noise; n.loop = true; lp.type = "lowpass"; lp.frequency.value = Math.min(top || 2500, DOOR_TOP) * climate.bright; lp.Q.value = 0.7;
      pk.type = "peaking"; pk.frequency.value = 800; pk.Q.value = 0.8; pk.gain.value = 6;
      ng.gain.value = 0; ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(peak, t + 0.005);
      ng.gain.exponentialRampToValueAtTime(peak * 0.35, t + 0.06); ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(lp); lp.connect(pk); pk.connect(ng); ng.connect(g); n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.02);
    }
    const bd = Math.min(dur, 0.25), kg = ctx.createGain(), wob = ctx.createOscillator(), wd = ctx.createGain();
    wob.frequency.value = 5.2; wd.gain.value = 5; wob.connect(wd);
    kg.gain.value = 0; kg.gain.setValueAtTime(peak * (weight || 0.25) * DOOR_BODY / 2, t);  // two voices
    kg.gain.exponentialRampToValueAtTime(0.0001, t + bd);
    [-7, 7].forEach(function(c) {
      const k = ctx.createOscillator();
      k.type = "sine"; k.detune.value = c; wd.connect(k.detune);
      k.frequency.setValueAtTime(body, t); k.frequency.exponentialRampToValueAtTime(body * 0.75, t + bd);
      k.connect(kg); k.start(t); k.stop(t + bd + 0.02);
    });
    kg.connect(g); wob.start(t); wob.stop(t + bd + 0.02);
  }
  // A knock's body: a note of the chord now sounding, in the bass's register
  // ("R", "3", "5"), `up` octaves higher.
  function doorNote(sym, up) { return hz(bassMidi(sym) + 12 * (up || 0)); }
  // Shorter than the recording (owner, 2026-12-14: "Please shorten the door
  // sounds a little. Cut some sounds to make them shorter. Especially the
  // opening"): the opening keeps the valve, one puff, a shorter swing, the
  // stop and one rebound (1.4 s of 2.5: the second puff, the second small
  // knock and the last puff are cut); the closing keeps the valve's click,
  // the hiss, the thump, the rumble and the seal (1.5 s of 2.2: the softer
  // rush, the knock and the puff in the middle are cut).
  function doorsOpen(where) {
    const z = doorGain(where);
    if (!(z > 1e-3)) return;
    const t = now() + 0.02, out = panner(where.pan, true), A = DOOR_AIR * z, K = DOOR_KNOCK * z;
    doorRush(t, 0.45, A * 0.5, out, 0.7);
    doorKnock(t + 0.15, 0.25, doorNote("R"), K * 0.5, out, 3000, 0.4);
    doorHiss(t + 0.4, 0.55, A * 0.4, out, 0.7);
    doorKnock(t + 0.95, 0.3, doorNote("R"), K * 0.55, out, 6000, 0.4);
    doorKnock(t + 1.2, 0.2, doorNote("5"), K * 0.45, out, 3000);
  }
  function doorsClose(where) {
    const z = doorGain(where);
    if (!(z > 1e-3)) return;
    const t = now() + 0.02, out = panner(where.pan, true), A = DOOR_AIR * z, K = DOOR_KNOCK * z;
    doorKnock(t, 0.05, doorNote("3", 1), K * 0.45, out, 11000, 0.1);
    doorNoise(t + 0.03, 0.3, "highpass", 1200, 0.7, A * 0.5, 0.01, out, 0.7);
    doorKnock(t + 0.3, 0.25, doorNote("5"), K * 0.55, out, 700, 0.5);
    doorRush(t + 0.5, 0.65, A * 0.9, out, 0.6);
    doorKnock(t + 0.75, 0.35, doorNote("R"), K * 0.35, out, 2500, 1.2);
    doorKnock(t + 1.15, 0.35, doorNote("R"), K, out, 5000, 1.0);
  }
  // Each dwelling bus closes its doors once (scanned every frame).
  const DOOR_OPEN_MS = 900;
  let doorDwell = new WeakMap(), lastDoorClose = null;
  function doorCloseDue(bs) {
    const lead = NORMAL_DWELL_CONSTANT * PAD_SECONDS_PER_MIN * 1000, t = gameClockMs();
    const moves = (bs.vacateSeats ? bs.vacateSeats.length : 0) + (bs.boardSeats ? bs.boardSeats.length : 0);
    const boarded = Number.isFinite(bs.occDwellStart) ? bs.occDwellStart + moves * PASSENGER_MOVE_MS : t;
    const leave = bs.dwellIsPrimary ? bs.dwellDepartureAtMs : bs.dwellUntil;
    const at = Math.max(boarded, Number.isFinite(leave) ? leave - lead : -Infinity, (bs.dwellStartedAt || -Infinity) + DOOR_OPEN_MS);
    return !bs.seatAnimating && t >= at;
  }
  function doorWatch() {
    try {
      routes.forEach(function(r) {
        if (r.retiring) return;
        (r.busStates || []).forEach(function(bs) {
          if (bs.retiring || !Number.isFinite(bs.dist)) return;
          const st = doorDwell.get(bs), dwelling = !!bs.dwelling;
          if (dwelling && (!st || st.start !== bs.dwellStartedAt)) { doorDwell.set(bs, { start: bs.dwellStartedAt, closed: false }); return; }
          if (!st || st.closed) { if (!dwelling) doorDwell.delete(bs); return; }
          if (dwelling && !doorCloseDue(bs)) return;
          st.closed = true;
          let where = CENTRE; try { where = placeOfPointSoon(pointAtDistance(r.route.gridPath, bs.dist)); } catch (e) {}
          lastDoorClose = { dwelling: dwelling, waiting: dwelling ? Math.max(0, (bs.boardTravelers || []).length - (bs.boardRevealedCount || 0)) : 0,
            leaveInMs: dwelling ? (bs.dwellIsPrimary ? bs.dwellDepartureAtMs : bs.dwellUntil) - gameClockMs() : 0 };
          if (!heard(where)) return;
          note("doors-close");
          try { doorsClose(where); } catch (e) {}
        });
      });
    } catch (e) {}
  }
  // The chord's notes, lifted into the cues' register (from D5 up).
  function chordUp(n) {
    const pcs = chord.notes.map(function(m) { return m % 12; }), out = [];
    for (let m = 74; out.length < n; m++) if (pcs.indexOf(((m % 12) + 12) % 12) >= 0) out.push(m);
    return out;
  }

  // ---- Where things happen ------------------------------------------------
  // Where on screen, from a map tile ([col, row] or "col,row") or a map
  // point: pan (left -1 to right 1) and seen (inside the visible map). A
  // place that cannot be found counts as seen, in the middle.
  const CENTRE = { pan: 0, seen: true };
  // Engines place vehicles every few frames: reading the map's transform
  // can force a layout (0.3 ms measured), so they reuse it for 100 ms.
  let ctmCache = null, ctmAt = -1;
  function placeOfPointSoon(p) {
    try {
      const t = performance.now();
      if (!ctmCache || t - ctmAt > 100) { ctmCache = cachedScreenCTM(document.getElementById("map")); ctmAt = t; }
      const m = ctmCache;
      if (!m || !p) return CENTRE;
      return placeOfScreen(m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f);
    } catch (e) { return CENTRE; }
  }
  function placeOfPoint(p) {
    try {
      const svg = document.getElementById("map"), m = cachedScreenCTM(svg);
      if (!m || !p) return CENTRE;
      return placeOfScreen(m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f);
    } catch (e) { return CENTRE; }
  }
  // The map's box, read at most every 250 ms: reading it forces a layout,
  // which the engines' per-frame loop must not do every frame.
  let boxCache = null, boxAt = -1;
  function mapBox(svg) {
    const t = performance.now();
    if (!boxCache || t - boxAt > 250) { boxCache = (document.getElementById("mapWrap") || svg).getBoundingClientRect(); boxAt = t; }
    return boxCache;
  }
  function placeOfScreen(x, y) {
    try {
      const svg = document.getElementById("map"), w = window.innerWidth || 1;
      // The map layers slide inside #mapWrap (the detail camera), so the
      // visible map is the wrap's box, within the window.
      const box = mapBox(svg), vw = window.innerWidth || box.right, vh = window.innerHeight || box.bottom;
      const seen = x >= Math.max(0, box.left) && x <= Math.min(vw, box.right) && y >= Math.max(0, box.top) && y <= Math.min(vh, box.bottom);
      return { pan: Math.max(-1, Math.min(1, (x / w) * 2 - 1)) * 0.8, seen: seen, x: x, y: y,
        box: { left: box.left, top: box.top, vw: Math.min(vw, box.right), vh: Math.min(vh, box.bottom) } };
    } catch (e) { return CENTRE; }
  }
  function placeOfTile(tile) {
    try {
      const t = typeof tile === "string" ? tile.split(",").map(Number) : tile;
      return t ? placeOfPoint(cellCenter(t[0], t[1])) : CENTRE;
    } catch (e) { return CENTRE; }
  }
  // Off-screen events still count towards the mood, but play no cue of
  // their own (owner, 2026-12-09).
  function heard(at) { return at.seen || !option("onScreen"); }
  // A stop's tile, from a reverse index rebuilt when the map changes.
  let stopTiles = null, stopTilesOf = null;
  function tileOfStop(nid) {
    try {
      if (stopTilesOf !== STOP_TILE_TO_NAME) { stopTiles = {}; stopTilesOf = STOP_TILE_TO_NAME; for (const k in STOP_TILE_TO_NAME) stopTiles[STOP_TILE_TO_NAME[k]] = k; }
      return stopTiles[nid] || null;
    } catch (e) { return null; }
  }
  function stopPoint(nid) { const k = tileOfStop(nid); if (!k) return null; const t = k.split(",").map(Number); return cellCenter(t[0], t[1]); }

  // ---- Cues ---------------------------------------------------------------
  // A cue that answers a button press stands in for its tick.
  const SCORE_PHRASE = { "tier-pass": "the pass phrase, then home to the major chord", "tier-silver": "the silver phrase, then home to the major chord", "tier-gold": "the gold phrase with drums, then home to the major chord",
    "grade-silver": "the silver phrase, left hanging: a silver network, its passengers not happy yet", "grade-gold": "the gold phrase, left hanging: a gold network, its passengers not happy yet" };
  function cue(name, play, kind) {
    if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
    if (!ready() || !part(kind || "edits") || !((kind === "score" ? musicVolume() : effectsVolume()) > 0)) return;
    note(name);
    // The score phrases are music; the rest are effects.
    if (kind === "score") musicNews = { text: SCORE_PHRASE[name] || name, until: now() + 3 };
    try { if (kind === "score") play(); else fx(play); } catch (e) {}
  }
  function routeNumber(r) {
    try { const n = Number(routeNumberOf(r)); if (n > 0) return n; } catch (e) {}
    try { return Math.max(1, routes.indexOf(r) + 1); } catch (e) { return 1; }
  }
  let lastStop = {};
  // ---- What the music is doing (developer mode) -----------------------------
  // Owner, 2026-12-09: a line describing each sound under the status line,
  // in developer mode. Owner, 2026-12-15: "ignore effects, describe only
  // music state. Also write what mood is influencing the music at that
  // moment." Two lines, kept up to date in update(): what the band plays,
  // and the mood with what sets it.
  function devMode() { try { return typeof showDebugTimes !== "undefined" && !!showDebugTimes; } catch (e) { return false; } }
  function stopName(nid) { try { return typeof stopPlaceLabel === "function" ? stopPlaceLabel(nid) : nid; } catch (e) { return nid; } }
  let musicNews = null;  // the last score phrase: { text, until }
  const CHORD_MOOD = ["major", "minor", "dark"];
  function moodWord(t) { return t < 0.3 ? "calm" : t < 0.6 ? "uneasy" : "tense"; }
  function musicText() {
    if (!(musicVolume() > 0)) return "off (Music volume 0)";
    if (!section) return "not started";
    const bar = Math.min(section.len, (section.barIndex || 0) + 1) + " of " + section.len;
    if (musicNews && now() < musicNews.until) return musicNews.text;
    if (dj && !(musicNews && now() < musicNews.until)) return djText() + "; " + (section.name === "rag" && ragNow ? "the drop: the tune in full, bar " + bar : section.name + " section, bar " + bar) + (settled && section.name !== "drift" ? " (passed)" : "");
    if (section.name === "rag" && ragNow) return tuneName(ragNow) + ", at its own tempo, bar " + bar;
    if (section.name === "hush") return "a rest, bar " + bar + " (silence)";
    let text = (section.name === "arc" ? "the long arrangement" : section.name + " section") + (barLen === 12 ? " in 3/4" : "") + ", bar " + bar + (settled && section.name !== "drift" ? " (passed: the band stays)" : "");
    if (plan && plan.theme !== null && plan.theme !== undefined && theme)
      text += ", the map's theme " + tuneName(theme.rag) + (plan.fragment ? " unfinished (trouble)" : section.reveal ? " revealed in full" : section.home ? " coming home" : " slowed down") +
        (!plan.fragment && themeStage() < 2 ? (themeStage() === 0 ? ", its opening notes" : ", half of each phrase") + " (whole after " + Math.round(revealS() / 60) + " min of calm, " + Math.floor(calmS) + " s so far)" : "");
    else if (chord) text += ", chord " + chord.name + (CHORD_MOOD[chord.mood] ? " (" + CHORD_MOOD[chord.mood] + ")" : "");
    return text;
  }
  function moodText() {
    const t = level(), aim = moodTarget, word = moodWord(t);
    let worst = null;
    crowds.forEach(function(c, stop) { if (c.served && c.u > 1 && (!worst || c.u > worst.u)) worst = { stop: stop, u: c.u }; });
    const set = crowdOverdue > 0.005
      ? "waiting passengers are " + crowdOverdue.toFixed(1) + " headways past their buses in all" + (worst ? ", the longest " + worst.u.toFixed(1) + " headways at " + stopName(worst.stop) : "")
      : "no one waits longer than their bus's headway";
    const does = word === "calm" ? "major chords, in time; the map's tune can play"
      : themeOn() ? "the map's tune unfinished: its opening notes, its chords never resolving, a hesitant bass"
      : word === "uneasy" ? "towards minor chords, off the beat; no map's tune"
      : "minor and borrowed chords, loose, drum hits dropping";
    const way = Math.abs(aim - t) < 0.02 ? "" : aim > t ? ", getting worse" : ", easing";
    return word + " (" + t.toFixed(2) + way + "): " + set + ". So: " + does + ".";
  }
  function devShow() {
    let el = document.getElementById("soundStatus");
    if (!devMode()) { if (el) el.hidden = true; return; }
    const status = document.getElementById("statusLine");
    if (!el) {
      el = document.createElement("div"); el.id = "soundStatus"; el.setAttribute("aria-live", "off");
      el.style.cssText = "padding:6px 14px 9px;font:400 11px/1.45 var(--mono,monospace);color:var(--muted);border-top:1px solid var(--border-soft);text-align:left";
    }
    // Beside the status line, wherever the layout has put it.
    if (status && status.parentNode && el.previousElementSibling !== status) status.parentNode.insertBefore(el, status.nextSibling);
    el.hidden = false;
    el.textContent = "";
    const rows = [["Music", musicText()], ["Mood", moodText()]];
    const out = outputText();
    if (out) rows.push(["Output", out]);
    // This visit's runaway, or the last one saved (to see whether it fired).
    const inc = incident || savedIncident();
    if (inc) {
      const part = inc.part && inc.part !== "output" ? "the " + inc.part : "the output", rms = inc.part && inc.parts && inc.part !== "output" ? inc.parts[inc.part] : inc.rms;
      rows.push(["Guard", (incident ? (guardMuted ? "muted until a reload" : "muted for a moment") + ": " : "last time: ") + part + " ran away (" + (+rms).toFixed(3) + " RMS) at " + String(inc.at).slice(0, 19).replace("T", " ") + " UTC; saved as goodService.audioIncident"]);
    }
    const heal = healed || savedHeal();
    if (heal) rows.push(["Gains", (healed ? "" : "last time: ") + "the " + heal.gain + " stood at " + (+heal.value).toFixed(3) + " (most " + (+heal.most).toFixed(3) + "), put back at " + String(heal.at).slice(0, 19).replace("T", " ") + " UTC, " + Math.round(heal.time) + " s into the sound" + (heal.count > 1 ? ", " + heal.count + " times" : "") + "; saved as goodService.audioHeal"]);
    rows.forEach(function(l) {
      const row = document.createElement("div"), b = document.createElement("b");
      b.textContent = l[0] + ": "; b.style.color = "var(--text)"; b.style.fontWeight = "600";
      row.appendChild(b); row.appendChild(document.createTextNode(l[1])); el.appendChild(row);
    });
  }

  const api = {
    toggleSound: toggleSound,
    played: played,
    total: function() { return playedTotal; },
    since: function(n) { return played.slice(Math.max(0, played.length - (playedTotal - n))); },
    // A bus serves a stop: its doors open, at the stop's place.
    stop: function(r, stopNid) {
      if (!r || r.retiring || !ready() || document.visibilityState === "hidden") return;
      const t = now(), key = routeNumber(r) + "|" + stopNid;
      if (t - (lastStop[key] || -1e9) < 0.5) return;
      lastStop[key] = t;
      let where = CENTRE; try { where = stopNid ? placeOfPoint(stopPoint(stopNid)) : CENTRE; } catch (e) {}
      if (!heard(where) || !part("stops") || !(effectsVolume() > 0)) return;
      note("stop");
      try { doorsOpen(where); } catch (e) {}
    },
    draw: function() {
      lastDraw = now();
      cue("draw", function() { const u = chordUp(3); u.forEach(function(m, i) { tone("sawtooth", hz(m), i * 0.08, i === 2 ? 0.36 : 0.14, i === 2 ? 0.1 : 0.09, { bright: 2400 }); }); });
    },
    // The bus a closed loop gets at once is heard in the close's own cue.
    busAdd: function() { if (ctx && now() - lastDraw < 0.1) return; cue("busAdd", function() { const u = chordUp(3); tone("square", [hz(u[0]), hz(u[2])], 0, 0.12, 0.06, { bright: 1800, echo: 0.2 }); }); },
    busRemove: function() { cue("busRemove", function() { const u = chordUp(3); tone("square", [hz(u[2]), hz(u[1])], 0, 0.12, 0.05, { bright: 1500, echo: 0.2 }); }); },
    // A refusal can come both as a tap's mark and as the notice: one sound.
    refuse: function() {
      const ms = now(); if (ctx && ms - lastRefuse < 0.15) return; lastRefuse = ms;
      cue("refuse", function() { const u = chordUp(2); tone("triangle", hz(u[1] - 12), 0, 0.1, 0.11, { bright: 900, echo: 0 }); tone("triangle", hz(u[0] - 12), 0.09, 0.16, 0.1, { bright: 800, echo: 0 }); });
    },
    // A newly computed final score's tier (null below the pass line). A
    // better tier resolves the music home to the key's major chord.
    // A map opened (again): a new visit, so its first tier stings again.
    // Reopening a map hides its tune again, and a medal's rag still queued
    // for the map left behind is dropped, one playing ends at the next bar:
    // either would play the tune whole before its reveal (review of #486).
    visit: function() {
      tierKey = null; lastTier = null; lastGrade = null; settle(false); resetReveal();
      if (nextSection === "rag") nextSection = null;
      if (section && section.name === "rag") sectionBar = section.len;
    },
    tier: function(tier) {
      const key = mapKeyNow();
      if (key !== tierKey) { tierKey = key; lastTier = null; lastGrade = null; settle(false); }  // its own key: watch() reads the new map's theme on mapKey
      const better = (TIER_RANK[tier] || 0) > (TIER_RANK[lastTier] || 0);
      if (better) settle(true);  // passed: the band stays (SETTLED_NEXT)
      if (better) lastTier = tier;  // the highest this visit: silver, a pass, silver again is one sting (review of #456)
      if (!better) return;
      revealed = true; revealing = false;  // the medal plays the map's tune in full
      if (dj) { djSweep("open"); dj.loop = false; dj.outro = false; }  // free play: the sting clear of the filter, the drop next
      holdChord(CHORDS[0], 0.15);
      // The map's rag is the reward, right after the sting.
      if (themeOn() && part("rag")) { nextSection = "rag"; if (section) sectionBar = section.len; lastRagAt = now(); }
      else if (tier === "gold") nextSection = "ride";
      cue("tier-" + tier, function() {
        // STING, at the band's level (owner, 2026-12-23: "the pass sounds
        // are too loud compared to the rest of the game audio").
        // Gold, its notes overlapping four deep over a kick, at 0.6 of that.
        const L = STING * (tier === "gold" ? 0.6 : 1), D5 = 74, notes = tier === "gold" ? [D5, D5 + 4, D5 + 7, D5 + 12, D5 + 9, D5 + 14] : tier === "silver" ? [D5, D5 + 4, D5 + 7, D5 + 9] : [D5, D5 + 7, D5 + 9];
        const step = 0.12;
        notes.forEach(function(m, i) { tone("sawtooth", hz(m), i * step, 0.42, 0.075 * L, { bright: 2400 }); tone("sine", hz(m + 12), i * step, 0.18, 0.02 * L, { detune: 0, echo: 0 }); });
        if (tier === "gold") {
          for (let i = 0; i < notes.length; i++) { if (i % 2 === 0) kick(i * step, 0.22 * L); hat(i * step + step / 2, 0.05 * L); }
          const end = notes.length * step;
          [D5, D5 + 4, D5 + 7, D5 + 14].forEach(function(m) { tone("triangle", hz(m), end, 1.8, 0.05 * L, { attack: 0.04, bright: 3000, echo: 0.4 }); });
          kick(end, 0.25 * L);
        }
      }, "score");
    },
    // Free play's pass taken back (the planner ahead again,
    // maps/free-play-rival.js): the band is no longer settled, and the next
    // pass is a pass again.
    untier: function() { lastTier = null; lastGrade = null; settle(false); },
    // A silver or gold network whose passengers are not happy yet: the map
    // is not passed (maps/passenger-happiness.js), so no tier, but the
    // network earns its grade (owner, 2026-12-26: "There should be some
    // sounds for only pass, only silver network, only gold network, along
    // the pass + silver and pass + gold"). Its medal's phrase, left hanging
    // on the fourth instead of going home: no chord resolved, no tune
    // revealed, the band not settled. Once a visit per better grade, and
    // none at or below a tier already reached; the pass that follows plays
    // the tier's own sting, resolved.
    grade: function(tier) {
      const key = mapKeyNow();
      if (key !== tierKey) { tierKey = key; lastTier = null; lastGrade = null; settle(false); }
      if (tier !== "silver" && tier !== "gold") return;
      if (TIER_RANK[tier] <= Math.max(TIER_RANK[lastTier] || 0, TIER_RANK[lastGrade] || 0)) return;
      lastGrade = tier;
      cue("grade-" + tier, function() {
        const L = STING * (tier === "gold" ? 0.7 : 0.85), D5 = 74, step = 0.13;
        const notes = tier === "gold" ? [D5, D5 + 4, D5 + 7, D5 + 12] : [D5, D5 + 4, D5 + 7];
        notes.forEach(function(m, i) { tone("triangle", hz(m), i * step, 0.36, 0.09 * L, { bright: 2600 }); tone("sine", hz(m + 12), i * step, 0.16, 0.02 * L, { detune: 0, echo: 0 }); });
        const end = notes.length * step;
        // The fourth it hangs on, over the open fifth: Dsus4, not D.
        const hang = tier === "gold" ? [D5, D5 + 5, D5 + 7, D5 + 17] : [D5 + 5, D5 + 7];
        hang.forEach(function(m) { tone("triangle", hz(m), end, 1.4, 0.05 * L, { attack: 0.05, bright: 2400, echo: 0.45 }); });
        if (tier === "gold") for (let i = 0; i < notes.length; i++) hat(i * step + step / 2, 0.04 * L);
      }, "score");
    },
    // Free play's DJ set (for developer mode and the checks): its state, its
    // plan for a map (the first tracks of a fresh set, three minutes each),
    // a jump to a bar of the track, and to a time in the hour.
    dj: function() { return dj ? { map: dj.map, era: dj.st.era, eraS: dj.st.eraS, t: dj.st.t, n: dj.st.n, kind: dj.kind, ret: dj.ret, main: djMain(dj.map, climateId, dj.st.era), medium: djMediumFor(dj.map, climateId, dj.st.era), tune: dj.tune && dj.tune.id, key: dj.key, shift: djShift, bpm: dj.bpm, bpmTarget: dj.bpmTarget, bar: dj.bar,
      dropped: dj.dropped, loop: dj.loop, outro: dj.outro, played: dj.played, filter: djFilter ? djFilter.frequency.value : null, section: section && section.name, text: djText(),
      form: dj.form.name, total: dj.form.total, parts: dj.form.parts.map(function(p) { return p.k; }), part: dj.block ? dj.block.i : null, partKind: dj.block ? dj.block.k : null,
      partBars: section && section.dj ? section.dj.at : null, mod: djMod, major: djMajor } : null; },
    // For the checks and the listening tool: the current track (or the tune
    // tuneId) played in another form, from its start.
    // lean: how far towards jazz (0 to 1; omitted, the track's own chance).
    djForce: function(name, tuneId, lean) {
      if (!dj || !DJ_FORMS[name]) return false;
      const r = tuneId && rags().find(function(t) { return t.id === tuneId; });
      if (r) { dj.tune = r; dj.bpmBase = djBpm(r, -1); dj.bpmTarget = dj.bpmBase; djMod = 0; djMajor = false; readTheme(); }
      dj.form = djExpand(name, dj.tune, dj.bpmBase); djStyle = djStyleFor(dj.tune.id, name, lean); djEar = djEarNew(); djEarBass = djEarNew(); dj.bar = -1; dj.ahead = null; dj.block = null; if (section) sectionBar = section.len; return true; },
    djStyle: function() { return Object.assign({}, djStyle); },
    djForms: function() { return Object.keys(DJ_FORMS); },
    // For the checks: what each bar of the current form plays, worked out
    // without playing it (the part, the strain or null for the head, the
    // tune's bar, the melody's line and the bass's) and put back as it was.
    djScore: function() {
      if (!dj || !dj.form || !themeMain) return null;
      const keep = { bar: dj.bar, theme: theme, plan: plan, barLen: barLen, section: section, sec: section && Object.assign({}, section), verMute: dj.verMute, solo: djSolo, ear: djEar, earBass: djEarBass };
      if (!section) section = {};
      const out = [];
      djSolo = { prev: null, dir: 1 }; djEar = djEarNew(); djEarBass = djEarNew();
      barLen = themeMain.waltz ? 12 : 16;
      try {
        for (let bar = 0; bar < dj.form.total; bar++) {
          dj.bar = bar;
          const b = djBlockAt(bar), plays = ["band", "loop", "outro", "drop"].indexOf(b.k) < 0;
          theme = djStrainTheme(b) || themeMain;
          plan = { k: "", s: "", h: "", theme: null };
          const row = { bar: bar, k: b.k, part: b.i, sec: djSecAt(b), strain: theme === themeMain ? null : theme.strain, rest: djWrapRests(b), secs: b.secs / b.len };
          if (!plays) { out.push(row); continue; }
          const i = djThemeBar(b);
          plan.theme = i;
          djPlanBar(b);
          out.push(Object.assign(row, { i: i, cell: djThemeLine(i).map(function(n) { return [n[0], n[1]]; }),
            line: plan.dj.line.map(function(n) { return [n[0], n[1]]; }) }));
        }
      } finally {
        dj.bar = keep.bar; theme = keep.theme; plan = keep.plan; barLen = keep.barLen; dj.verMute = keep.verMute; djSolo = keep.solo; djEar = keep.ear; djEarBass = keep.earBass;
        if (keep.section && keep.sec) Object.assign(keep.section, keep.sec);
        section = keep.section;
      }
      return out;
    },
    djPieces: function() { return !!window.GOOD_SERVICE_RAG_PIECES; },
    // For the checks: the current form's piece alone, in seconds.
    djFormNeed: function() { return dj && dj.form ? dj.form.need : null; },
    // For the checks: a form's playing time for a tune at a tempo (ret: a
    // main theme's return, the edit's).
    djFormSecs: function(name, tuneId, bpm, ret, full) {
      const r = rags().find(function(t) { return t.id === tuneId; }); if (!r || !DJ_FORMS[name]) return null;
      const f = djExpand(name, r, bpm);
      return full ? { secs: f.secs, need: f.need } : f.secs;
    },
    // For the checks: the form chosen for a tune with this last form and
    // last main form (the rules' worst case).
    djFormChoice: function(id, kind, last, lastMain, clim, n) { return djFormFor({ era: 0, n: n || 0, form: last || null, mainForm: lastMain || null }, "5501", id, kind, clim || "temperate"); },
    djGenreForms: function(id) { return (DJ_GENRE_FORMS[DJ_GENRE[id]] || DJ_GENRE_FORMS.rag).map(function(x) { return x[0]; }); },
    djPartAt: function(i) { return dj && dj.form.parts[i] ? dj.form.parts[i].at : null; },
    // For the checks: the track chosen at the mix, to play next.
    djAhead: function() { return dj && dj.ahead ? { id: dj.ahead.pick.id, ret: dj.ahead.pick.ret, bpm: dj.bpmTarget } : null; },
    djPlan: function(mapId, tracks, clim) { return djPlan(mapId, tracks || 60, clim); },
    // now: the section ends at once (its next bar is barNo + 1).
    djJump: function(barNo, eraS, now) { if (dj) { dj.bar = Math.max(0, barNo | 0); if (Number.isFinite(eraS)) dj.st.eraS = eraS; if (now && section) sectionBar = section.len; } },
    // The next section is a rag (for listening and the browser check).
    rag: function() { if (rags().length) { nextSection = "rag"; sectionBar = section ? section.len : 0; } },
    rev: function(pan, metres) { if (ready()) rev(pan || 0, metres); },
    // The engine's force model, for checks: (pull px/s^2, speed px/s, mass against a bus, slowing down).
    // For checks: the last stop sound's gain; a lower car limit (null for the usual).
    stopGain: function() { return lastStopGain; },
    engineLimit: function(n) { engineLimit = n == null ? null : Math.max(0, n); },
    traction: function(a, speed, mass, braking) { let p = 15; try { p = ACCEL; } catch (e) {} return tractionForce(a, speed, mass, braking, p); },
    engines: function() {
      const out = [];
      engineVoices.forEach(function(v, obj) {
        let key = v.kind === "car" ? "car:" + obj.id : null, len = null;
        if (v.kind === "bus") try { routes.forEach(function(r) { const i = (r.busStates || []).indexOf(obj); if (i >= 0) { key = routeNumber(r) + ":" + i; len = roadVehicleLength(r.route.gridPath); } }); } catch (e) {}
        else try { len = roadVehicleLength(obj.path); } catch (e) {}
        let pull = 15; try { pull = ((v.kind === "car" ? obj.path : null) || {}).motion ? obj.path.motion.accel : ACCEL; } catch (e) {}
        out.push({ kind: v.kind, key: key, length: len, size: len ? sizeNote(len) : 0, share: (obj.accelRate || 0) / pull, mass: len ? Math.pow(len / busLength(), MASS_EXPONENT) : 1,
          force: v.force || 0, braking: !!v.lastBraking, pulseHz: v.synth ? (v.t ? v.t[4] : 0) : v.pulseLfo ? v.pulseLfo.frequency.value : 0, zoom: v.zoom, spot: v.spot, r: v.r, boost: v.boost, focus: v.width, level: v.level, synth: !!v.synth, throttle: obj.accelRate || 0, speed: obj.speed || 0, dwelling: !!obj.dwelling, gain: v.synth ? v.gain : v.g.gain.value, peak: v.peak, hz: v.synth ? (v.t ? v.t[0] : 0) : v.oscs[0].frequency.value, octave: engineOctave() });
      });
      return { voices: out, cost: Object.assign({}, engineCost), synth: !!synth, zoom: engineZoomGain(), squeeze: squeeze };
    },
    theme: function() { return theme ? { id: theme.rag.id, bar: themeBar, chords: theme.harmony.map(function(c) { return c.notes.join("."); }), variant: themeVariant } : null; },
    // The waiting crowd: what the mood follows, and each stop's crowd.
    mood: function() { return { target: moodTarget, overdue: crowdOverdue }; },
    crowdRecordingsFormat: function() { return crowdRecs[crowdStyle()] ? crowdRecFormat : crowdRecFailed[crowdStyle()] ? "failed" : "loading"; },
    crowdRecordings: function() { const st = crowdStyle(), set = crowdRecs[st]; return set ? st + " " + CROWD_MOODS.map(function(m) { return m + ":" + set[m].map(function(x) { return x.buf.duration.toFixed(3); }).join("/"); }).join(" ") : null; },
    crowdStatus: function() { return crowdStatusText(); },
    // For the passenger figures: a stop's crowd ({ n, u, each: each passenger's wait in headways }) and whether it has a voice.
    crowd: function(stop) { const c = crowds.get(String(stop)) || crowds.get(stop); return c ? { n: c.n, u: c.u, each: c.each, voiced: crowdVoices.has(stop) || crowdVoices.has(String(stop)) } : null; },
    crowdTalks: function() { return { heard: crowdHeard, talks: crowdTalks, voicesMade: crowdVoicesMade }; },
    crowds: function() {
      const out = [];
      crowds.forEach(function(c, stop) { const v = crowdVoices.get(stop); out.push({ stop: stop, n: c.n, longest: c.longest, u: c.u, served: c.served, voiced: !!v, source: v ? (v.rec ? "recorded" : "synth") : null, moodGains: v && v.recGains ? v.recGains.slice() : null, takes: v && v.rec ? v.rec.layers.map(function(L) { return L.take; }) : null, takeGains: v && v.rec ? v.rec.layers.map(function(L) { return L.k; }) : null, talk: v && v.recTalk ? v.recTalk.slice() : null, speaking: v && v.rec ? v.rec.layers.map(function(L) { return now() < L.onUntil; }) : null, phrases: v && v.rec ? v.rec.layers.map(function(L) { return L.count; }) : null, rate: v && v.rec ? v.rec.rate : null, style: v && v.rec ? v.rec.style : null, level: v ? v.level : 0, vn: v ? v.n : null, restless: v ? v.restless : null, spot: v ? v.spot : null, zoom: v ? v.zoom : null }); });
      return out;
    },
    tension: function() { return level(); },
    // The guard: the last runaway it muted (or the one kept from an earlier
    // visit), its output level now, and a test runaway for the check.
    incident: function() { return incident || savedIncident(); },
    guard: function() { return { rms: outputRms(), parts: partLevels(), checks: Object.assign({}, loudChecks), muted: guardMuted, gain: master ? master.gain.value : null, knee: CEILING_KNEE, max: CEILING_MAX,
      curve: ceiling ? [0.25, 0.5, 0.75, 1].map(function(x) { const c = ceiling.curve; return c[Math.round((x + 1) / 2 * (c.length - 1))]; }) : null }; },
    // kind: "left" (one channel only) or "opposite" (the channels in opposite phase); a mono one otherwise.
    // "pad": the pad's own level runs away (amp added to its bus's gain).
    // The last gain put back (healGains), and a test: the pad's bus set far
    // above its most, as in the owner's record of 2026-12-20.
    heal: function() { return healed || savedHeal(); },
    // The watchdog's ticks so far, and the sound's clock (for the check).
    ticks: function() { return watchTicks; },
    time: function() { return now(); },
    strayTest: function(v) { if (!padBus) return; padBus.gain.cancelScheduledValues(0); padBus.gain.setValueAtTime(v, now()); },
    runawayTest: function(amp, kind) {
      if (!ctx) return;
      if (kind === "pad") {
        const c = ctx.createConstantSource(), bus = padBus; c.offset.value = amp; c.connect(bus.gain); c.start();
        return function() { c.stop(); c.disconnect(); };
      }
      const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = amp; o.connect(g);
      let out = g;
      if (kind === "left" || kind === "opposite") {
        const m = ctx.createChannelMerger(2), inv = ctx.createGain(); inv.gain.value = -1;
        g.connect(m, 0, 0);
        if (kind === "opposite") { g.connect(inv); inv.connect(m, 0, 1); }
        out = m;
      }
      out.connect(master); o.start();
      return function() { o.stop(); out.disconnect(); };
    },
    chord: function() { return chord.name; },
    option: option,
    part: part,
    section: function() { return section ? section.name : null; },
    sectionBar: function() { return section ? sectionBar : 0; },  // for checks: bars played in the section
    // For checks: "bossa" or "swing" while the band plays a theme's groove, else "band".
    groove: function() { return plan && plan.style || "band"; },
    // For checks: bars that failed, and a long calm as if no rag had played
    // for a while (so the rag's due test runs at the next section's end).
    barErrors: function() { return barErrors; },
    stepErrors: function() { return { n: stepErrors, last: lastStepError }; },
    // For checks: the last door closing (still dwelling, boarders not yet on, ms before it may leave).
    doorClose: function() { return lastDoorClose; },
    longCalm: function() { lastRagAt = -1e9; lastTenseAt = -1e9; },
    // For the checks: hold the mood's target (null lets the crowd set it
    // again), and the developer line's music text.
    moodHold: function(v) { moodHold = v == null ? null : Math.max(0, Math.min(1, Number(v) || 0)); },
    music: function() { return musicText(); },
    // For checks: the theme's reveal; `calm` sets the calm seconds so far.
    reveal: function(calm) { if (calm != null) { calmS = Number(calm) || 0; if (calmS >= revealS()) revealing = true; } return { stage: themeStage(), calm: calmS, need: revealS(), revealed: revealed, revealing: revealing }; },
    // The tune credited for the map now open (even before the sound starts).
    themeTune: function() { const r = themeTune(); return r ? { id: r.id, title: r.title, composer: r.composer || null, year: r.year || null } : null; },
    // For listening rounds (tools/band-voices.cjs): a fixed phrase on one
    // instrument, played as the band plays it (the voice follows the
    // experiment's switch), and a stream of the whole output to record.
    audition: function(name) { return audition(name); },
    // For listening rounds and checks: play as if in this climate (null: the map's own again).
    // A new section starts at the next bar, so the arrangement is heard at once.
    climate: function(id) { if (id && CLIMATE[id]) { climate = CLIMATE[id]; climateId = id; retime(); } else readClimate(); if (section && section.name !== "rag") sectionBar = section.len; return climateId; },
    arrangement: function() { const a = arrangement(); return a ? climateId : null; },
    // One tap, after the soft ceiling: what the speakers get.
    tap: function() { if (!ctx || !ctx.createMediaStreamDestination) return null; if (!tapNode || tapNode.context !== ctx) { tapNode = ctx.createMediaStreamDestination(); ceiling.connect(tapNode); } return tapNode.stream; },
    update: update,
    enabled: enabled,
    state: function() { return ctx ? ctx.state : "none"; },
    // The output buffer and its running out (DECISIONS.md 2026-12-25).
    output: function() { const o = outputInfo(); if (o) o.line = outputText(); return o; },
    volume: function() { return { music: musicVolume(), effects: effectsVolume(), musicGain: musicBus ? musicBus.gain.value : null, effectsGain: fxBus ? fxBus.gain.value : null, lift: lift ? lift.gain.value : null }; },
    setVolume: function(which, v) { setVolume(which, v, true); },
    SETTING: SETTING
  };
  function mapKeyNow() { try { return String(currentMapId()) + "|" + currentLevelIndex; } catch (e) { return null; } }

  // ---- The waiting crowd --------------------------------------------------
  function gameMinutes() { return gameClockMs() / 1000 / PAD_SECONDS_PER_MIN; }
  // The route a waiting passenger is planned onto (its context), if any.
  function plannedContext(p, stop) {
    try {
      const res = lastFeasibleResult, pol = res && res.eventPolicies && res.eventPolicies[p.destPlace];
      const ev = pol && pol.events && p.targetEventId != null ? pol.events[p.targetEventId] : null;
      return ev && ev.stop === stop ? res.contexts[ev.ci] : null;
    } catch (e) { return null; }
  }
  // Each stop's crowd: how many wait, the longest wait (timed from reaching
  // the stop, so a transfer's first ride does not count) and u, the longest
  // wait over the headway of the route that passenger is planned onto (the
  // stop's best headway without a plan; UNSERVED_WAIT_MIN at a stop no bus
  // serves). And the mood: every waiting passenger's wait beyond that
  // headway, in headways, summed over the map (a stop no bus serves adds
  // nothing, so the empty map before the first route is calm).
  // A wait runs on the passenger's trip clock, as the happiness share counts
  // it (maps/passenger-happiness.js clockMinutes; owner, 2026-12-27: slow,
  // 1 / (spare buses + 1), until they hear of a timetable that gets them
  // there, full speed after). With no bus out nobody has waited, and while
  // buses are still to place a share of the waiting go on hoping and have
  // waited no time (owner, 2026-12-26). On a map the share cannot judge (no
  // yardsticks) a wait counts from when the first bus went out
  // (passengerServiceStartMs).
  const UNSERVED_WAIT_MIN = 10;
  function serviceStartMinutes() {
    let ms; try { ms = passengerServiceStartMs(); } catch (e) { return -Infinity; }
    return ms === null ? Infinity : ms / 1000 / PAD_SECONDS_PER_MIN;
  }
  function watch() {
    const key = mapKeyNow();
    if (key !== mapKey) { mapKey = key; firstSeen = new Map(); resetReveal(); readClimate(); djStart(); readTheme(); if (tierKey !== key) settle(false); }
    let nowMin, live;
    try { nowMin = gameMinutes(); live = routes.filter(function(r) { return r.buses > 0 && !r.retiring; }); } catch (e) { return; }
    const headway = {};
    live.forEach(function(r) {
      let f = null; try { f = fMax(r.route, r.buses); } catch (e) {}
      if (!(f > 0)) return;
      stopsOn(r.route).forEach(function(s) { headway[s] = Math.min(headway[s] || Infinity, 60 / f); });
    });
    const nextSeen = new Map(), next = new Map(), startMin = serviceStartMinutes();
    // While buses are spare, a passenger who still hopes one will come their
    // way has not waited yet (maps/passenger-happiness.js hopeFor; owner,
    // 2026-12-26), as the happiness share and the stop cue count them.
    let hope = null;
    try { hope = window.GoodServiceHappiness && GoodServiceHappiness.hopeFor ? GoodServiceHappiness.hopeFor() : null; } catch (e) {}
    let clock = null; const msPerMin = PAD_SECONDS_PER_MIN * 1000;
    try { if (window.GoodServiceHappiness && GoodServiceHappiness.clockMinutes && GoodServiceHappiness.available()) clock = GoodServiceHappiness.clockMinutes; } catch (e) {}
    let overdue = 0;
    try {
      for (const stop in WAITING_TRAVELERS) {
        const list = WAITING_TRAVELERS[stop];
        if (!list || !list.length) continue;
        let longest = 0, worst = 0, served = false; const each = {};
        for (const p of list) {
          const k = p.id + "@" + stop;
          let since = firstSeen.get(k);
          if (since === undefined) since = nowMin;
          nextSeen.set(k, since);
          const w = hope && hope(p.id, stop) || startMin === Infinity ? 0
            : clock ? clock(p.id, since * msPerMin, nowMin * msPerMin) : Math.max(0, nowMin - Math.max(since, startMin)), rc = plannedContext(p, stop), h = rc && rc.frequency > 0 ? 60 / rc.frequency : headway[stop];
          if (w > longest) longest = w;
          if (h > 0) { served = true; const x = w / h; each[p.id] = x; if (x > worst) worst = x; if (x > 1) overdue += x - 1; }
          else each[p.id] = w / UNSERVED_WAIT_MIN;
        }
        next.set(stop, { n: list.length, longest: longest, u: served ? worst : longest / UNSERVED_WAIT_MIN, served: served, each: each });
      }
    } catch (e) {}
    firstSeen = nextSeen; crowds = next; crowdOverdue = overdue;
    moodTarget = moodHold !== null ? moodHold : 1 - Math.exp(-overdue / OVERDUE_SCALE);
  }

  // ---- The volumes ------------------------------------------------------------
  // Two sliders, Music and Effects, in place of the Sound switch and its
  // Volume (owner, 2026-12-15: "two separate volumes and no switches"); 0
  // is off. Each is 0-100%, saved as `audioMusicVolume` and
  // `audioEffectsVolume`. Until one is set it starts from the old Volume
  // (`audioVolume`, also main's maps/audio.js's), or 0 if the old Sound
  // switch was off. The loudness goes as the square of the slider;
  // DEFAULT_VOLUME (80%) is the level the owner tuned everything at, 100% is
  // 4 dB above it.
  const VOLUMES = { music: "audioMusicVolume", effects: "audioEffectsVolume" }, OLD_VOLUME = "audioVolume", DEFAULT_VOLUME = 0.8;
  const preview = { music: null, effects: null };  // while a slider is dragged, before it is saved
  function savedVolume(key) {
    let v; try { v = window.GoodServiceProgress && GoodServiceProgress.setting(key); } catch (e) {}
    return typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(1, v)) : null;
  }
  function volumeOf(which) {
    if (preview[which] !== null) return preview[which];
    const v = savedVolume(VOLUMES[which]);
    if (v !== null) return v;
    if (oldOff()) return 0;
    const old = savedVolume(OLD_VOLUME);
    return old !== null ? old : DEFAULT_VOLUME;
  }
  function musicVolume() { return volumeOf("music"); }
  function effectsVolume() { return volumeOf("effects"); }
  function gainOf(v) { const r = v / DEFAULT_VOLUME; return r * r; }
  function applyVolume() {
    [[musicBus, musicVolume()], [fxBus, effectsVolume()]].forEach(function(b) {
      if (!b[0]) return;
      try { b[0].gain.setTargetAtTime(gainOf(b[1]), ctx.currentTime, 0.02); } catch (e) { b[0].gain.value = gainOf(b[1]); }
    });
  }
  function setVolume(which, v, save) {
    v = Math.max(0, Math.min(1, Number(v)));
    if (!isFinite(v) || !VOLUMES[which]) return;
    if (save === false) preview[which] = v;
    else { preview[which] = null; if (window.GoodServiceProgress) GoodServiceProgress.saveSetting(VOLUMES[which], v); }
    applyVolume();
    apply();
  }
  // The M key (maps/shortcuts.js): both volumes to 0, and back to what they
  // were. Kept with the settings, so M brings them back after a reload too.
  // Returns whether the sound is on now.
  const BEFORE_OFF = "audioBeforeOff";
  function toggleSound() {
    const P = window.GoodServiceProgress;
    let to = { music: 0, effects: 0 };
    if (enabled()) { if (P) P.saveSetting(BEFORE_OFF, { music: musicVolume(), effects: effectsVolume() }); }
    else {
      const was = P && P.setting(BEFORE_OFF);
      to = was && (was.music > 0 || was.effects > 0) ? was : { music: DEFAULT_VOLUME, effects: DEFAULT_VOLUME };
    }
    setVolume("music", to.music, true); setVolume("effects", to.effects, true);
    // apply() leaves a slider in use alone; this is not the slider's doing.
    const range = document.activeElement;
    if (range && range.id === "audioMusicVolumeInput") range.value = String(Math.round(musicVolume() * 100));
    if (range && range.id === "audioEffectsVolumeInput") range.value = String(Math.round(effectsVolume() * 100));
    return enabled();
  }
  function volumeRow(which, name, desc) {
    const row = document.createElement("div"), text = document.createElement("div"), label = document.createElement("label"), about = document.createElement("span"), range = document.createElement("input");
    const id = which === "music" ? "audioMusicVolumeInput" : "audioEffectsVolumeInput";
    row.className = "setting-row"; text.className = "setting-text";
    label.className = "setting-name"; label.htmlFor = id; label.textContent = name;
    about.className = "setting-desc"; about.textContent = desc;
    text.appendChild(label); text.appendChild(about);
    range.type = "range"; range.id = id; range.className = "setting-range";
    range.min = "0"; range.max = "100"; range.step = "5";
    range.oninput = function() { setVolume(which, Number(range.value) / 100, false); };
    range.onchange = function() { setVolume(which, Number(range.value) / 100, true); };
    row.appendChild(text); row.appendChild(range);
    if (!document.getElementById("audioSettingsStyle")) {
      const st = document.createElement("style");
      st.id = "audioSettingsStyle";
      // Square thumb on a thin track, like the switches' square knob.
      st.textContent =
        "#settingsPanel .setting-range{flex:0 0 120px;width:120px;height:44px;margin:0;background:transparent;-webkit-appearance:none;appearance:none;cursor:pointer}" +
        "#settingsPanel .setting-range::-webkit-slider-runnable-track{height:2px;background:var(--border)}" +
        "#settingsPanel .setting-range::-moz-range-track{height:2px;background:var(--border)}" +
        "#settingsPanel .setting-range::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-5px;border:0;border-radius:0;background:var(--accent)}" +
        "#settingsPanel .setting-range::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:0;background:var(--accent)}" +
        "#settingsPanel .setting-range:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}";
      document.head.appendChild(st);
    }
    return row;
  }

  // ---- The sliders in Settings ---------------------------------------------------
  function apply() {
    [["audioMusicVolumeInput", musicVolume()], ["audioEffectsVolumeInput", effectsVolume()]].forEach(function(r) {
      const range = document.getElementById(r[0]);
      if (range && document.activeElement !== range) range.value = String(Math.round(r[1] * 100));
    });
    if (!enabled()) suspend(); else if (gestured) start();
  }
  function addSwitch() {
    const tips = document.getElementById("tutorialRestartBtn"), row = tips && tips.closest(".setting-row");
    if (!row || document.getElementById("audioMusicVolumeInput")) return;
    addExperiments();
    const music = volumeRow("music", "Music", "A small band that turns uneasy as passengers wait longer than their buses' headways. 0 is off.");
    // The map's tune, kept up to date while the panel is open (a new map, a theme switch).
    const credit = document.createElement("span");
    credit.className = "setting-desc"; credit.id = "audioMusicCredit";
    // Written only when it changes (a selection in it survives), and not while Settings is closed.
    const showCredit = function() {
      if (!credit.isConnected && credit.dataset.shown) { clearInterval(creditTimer); return; }
      if (credit.dataset.shown && !music.offsetParent) return;
      credit.dataset.shown = "1";
      const t = creditText();
      if (credit.textContent !== t) credit.textContent = t;
      if (credit.hidden !== !t) credit.hidden = !t;
    };
    const creditTimer = setInterval(showCredit, 1000);
    music.querySelector(".setting-text").appendChild(credit); showCredit();
    const effects = volumeRow("effects", "Effects", "The traffic, the crowds waiting at the stops, the buses' doors and the sounds of your edits. 0 is off.");
    row.parentNode.insertBefore(music, row.nextSibling);
    row.parentNode.insertBefore(effects, music.nextSibling);
    apply();
  }

  // Developer mode: switches for the owner to try the options, and one for
  // each part of the sound.
  // What the crowds play now, and which build of this file is running
  // (owner, 2026-12-13: reports that did not match the code turned out to
  // be an old copy or the murmur): shown live under the sound settings.
  function crowdStatusText() {
    const st = crowdStyle(), voiced = []; crowdVoices.forEach(function(v) { voiced.push(v); });
    const src = crowdRecs[st] ? { wall: "through-the-wall", hum: "hummed" }[st] + " recordings (" + crowdRecFormat + ")"
      : crowdRecFailed[st] ? "nothing: the recordings failed to load" : "nothing yet: the recordings are loading";
    return "Sound build " + AUDIO_BUILD + ". Crowds: " + src + "; " + voiced.length + " stop" + (voiced.length === 1 ? "" : "s") + " talking, of " + crowds.size + " with travellers.";
  }
  function crowdStatusLine() {
    const p = document.createElement("p");
    p.className = "hint"; p.id = "soundCrowdStatus"; p.style.margin = "10px 0 6px";
    const show = function() { if (!p.isConnected && p.dataset.shown) { clearInterval(timer); return; } p.dataset.shown = "1"; p.textContent = crowdStatusText(); };
    const timer = setInterval(show, 1000); show();
    return p;
  }
  function switchGroup(box, title, names, read, key, idPrefix) {
    const head = document.createElement("p");
    head.className = "hint"; head.style.margin = "10px 0 6px";
    head.textContent = title;
    box.appendChild(head);
    Object.keys(names).forEach(function(k) {
      const b = document.createElement("button");
      b.type = "button"; b.id = idPrefix + k;
      const show = function() { const on = read(k); b.classList.toggle("active", on); b.setAttribute("aria-pressed", on ? "true" : "false"); b.textContent = on ? "On" : "Off"; };
      b.onclick = function() { const patch = {}; patch[k] = !read(k); if (window.GoodServiceProgress) GoodServiceProgress.mergeSetting(key, patch); show(); if (ctx) levels(); };
      box.appendChild(window.settingsSwitchRow(b, names[k][0], names[k][1]));
      show();
    });
  }
  // A developer stepper: a lower and a higher button around a value.
  function stepperRow(o) {
    const row = document.createElement("div"), text = document.createElement("div"), name = document.createElement("span"), desc = document.createElement("span");
    row.className = "setting-row"; text.className = "setting-text";
    name.className = "setting-name"; name.id = o.id + "Name"; name.textContent = o.name;
    desc.className = "setting-desc"; desc.textContent = o.desc;
    text.appendChild(name); text.appendChild(desc);
    const ctl = document.createElement("div"), value = document.createElement("span");
    ctl.setAttribute("role", "group"); ctl.setAttribute("aria-labelledby", name.id);
    ctl.style.cssText = "display:flex;align-items:center;flex:0 0 auto";
    value.id = o.id; value.setAttribute("aria-live", "polite");
    value.style.cssText = "min-width:40px;text-align:center;font:500 13px/1 var(--sans);color:var(--text)";
    const step = function(label, d, id, aria) {
      const b = document.createElement("button");
      b.type = "button"; b.id = id; b.textContent = label; b.setAttribute("aria-label", aria);
      b.style.cssText = "width:32px;height:32px;padding:0;margin:0;border:1px solid var(--border);border-radius:0;background:transparent;color:var(--text);font:600 15px/1 var(--sans);cursor:pointer";
      b.onclick = function() { const v = o.read() + d; if (window.GoodServiceProgress) GoodServiceProgress.saveSetting(o.setting, o.save ? o.save(v) : v); show(); if (o.after) o.after(o.read()); };
      return b;
    };
    const down = step("\u2212", -1, o.id + "Down", o.lower), up = step("+", 1, o.id + "Up", o.higher);
    const show = function() {
      const v = o.read();
      value.textContent = o.label(v);
      if (o.describe) desc.textContent = o.describe(v);
      down.disabled = v <= o.min; up.disabled = v >= o.max;
      down.style.opacity = down.disabled ? "0.35" : ""; up.style.opacity = up.disabled ? "0.35" : "";
    };
    ctl.appendChild(down); ctl.appendChild(value); ctl.appendChild(up);
    row.appendChild(text); row.appendChild(ctl);
    show();
    return row;
  }
  function octaveRow() {
    return stepperRow({ id: "soundEngineOctave", setting: OCTAVE_SETTING, name: "Engine octave", desc: "Every bus and car engine, an octave or two lower or higher.",
      read: engineOctave, min: -OCTAVE_RANGE, max: OCTAVE_RANGE, lower: "Engine octave lower", higher: "Engine octave higher",
      label: function(v) { return v > 0 ? "+" + v : v < 0 ? "\u2212" + -v : "0"; } });
  }
  // The theme tune: the map's own, or any of them, played at once.
  function themeRow() {
    return stepperRow({ id: "soundThemeTune", setting: THEME_SETTING, name: "Theme tune",
      read: themePick, save: function(v) { return v > 0 && rags()[v - 1] ? rags()[v - 1].id : 0; },
      min: 0, max: rags().length, lower: "Previous theme tune", higher: "Next theme tune",
      label: function(v) { return v ? String(v) : "Map"; },
      describe: function(v) { return v ? tuneName(rags()[v - 1]) + ". Plays now; the band follows it." : "Each map's own tune. A higher number tries another on every map."; },
      after: function() { readTheme(); if (ctx && section && themeOn() && part("rag")) { nextSection = "rag"; sectionBar = section.len; lastRagAt = now(); } } });
  }
  // The crowds' voice: through a wall or hummed.
  function crowdVoiceRow() {
    const desc = { wall: "Through a wall: the talk itself, muffled like neighbours.", hum: "Hummed: a soft tone following the talk's pitch and loudness. The default." };
    return stepperRow({ id: "soundCrowdVoice", setting: CROWD_VOICE_SETTING, name: "Crowd voice",
      read: crowdStyleIndex, min: 0, max: CROWD_STYLES.length - 1, lower: "Crowd voice: more like talk", higher: "Crowd voice: more like a hum",
      label: function(v) { return { wall: "Wall", hum: "Hum" }[CROWD_STYLES[v]]; },
      describe: function(v) { return desc[CROWD_STYLES[v]]; },
      after: function() { if (ctx) recordings(); } });
  }
  function addExperiments() {
    const dev = document.getElementById("settingsDeveloper");
    if (!dev || document.getElementById("soundExperiments")) return;
    const box = document.createElement("div");
    box.id = "soundExperiments";
    box.appendChild(crowdStatusLine());
    switchGroup(box, "Sound experiments.", OPTION_NAMES, option, OPTIONS, "soundOpt-");
    box.appendChild(crowdVoiceRow());
    box.appendChild(octaveRow());
    box.appendChild(themeRow());
    switchGroup(box, "Sound parts: each on or off.", PART_NAMES, part, PARTS_SETTING, "soundPart-");
    dev.appendChild(box);
  }

  window.GoodServiceAudio = api;
  if (typeof window.addEventListener === "function") {
    const gesture = function() { gestured = true; start(); };
    window.addEventListener("pointerdown", gesture, true);
    window.addEventListener("keydown", gesture, true);
    window.addEventListener("click", function(ev) {
      const b = ev.target && ev.target.closest && ev.target.closest("button");
      if (!b || b.disabled || !ready() || !part("edits")) return;
      if (tickTimer) clearTimeout(tickTimer);
      tickTimer = setTimeout(function() {
        tickTimer = null;
        if (!ready()) return;
        note("tick");
        // Owner, 2026-12-26: "The button clicks are now loud compared to
        // other sounds": the +6 dB lift (LIFT 3.6, for the city and the
        // music) raised the tick too; its own level halved (-6 dB, 0.08 to
        // 0.04), as loud as before the lift.
        try { const u = chordUp(1); fx(function() { tone("square", hz(u[0] + 12), 0, 0.03, 0.04, { bright: 2500, detune: 0, wobble: 0, echo: 0 }); }); } catch (e) {}
      }, 0);
    }, true);
    // The tutorial's marks pulse every 1.6 s (maps/tutorial.js, tip-ping on
    // a map ring, tip-outline on a control): a soft note on each pulse, from
    // the animation's own start and iteration events, so it stays in step.
    let lastPulse = -1e9;
    const pulse = function(ev) {
      if (ev.animationName !== "tip-ping" && ev.animationName !== "tip-outline") return;
      if (!ready() || !part("tutorial") || document.visibilityState === "hidden") return;
      const t = now();
      if (t - lastPulse < 1.2) return;  // several marks share one pulse
      lastPulse = t;
      note("tutorial-pulse");
      let pan = 0;
      try { const r = ev.target.getBoundingClientRect(), w = window.innerWidth || 1; pan = Math.max(-1, Math.min(1, ((r.left + r.width / 2) / w) * 2 - 1)) * 0.6; } catch (e) {}
      try { const u = chordUp(2); fx(function() { tone("sine", hz(u[0] + 12), 0, 0.55, 0.03, { bright: 3200, echo: 0.4, detune: 0, wobble: 0, attack: 0.01, pan: pan }); }); } catch (e) {}
    };
    document.addEventListener("animationstart", pulse, true);
    document.addEventListener("animationiteration", pulse, true);
    document.addEventListener("visibilitychange", function() { if (document.visibilityState === "hidden") suspend(); else resume(); });
    window.addEventListener("load", function() { addSwitch(); setInterval(update, 250); });
  }
})();
