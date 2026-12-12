/* Minimal audio (RELEASE_PLAN.md M2, M0 #7; DECISIONS.md 2026-12-12
   "Minimal audio"). Feedback only: nothing here is read by scoring, the
   simulation, passengers' plans or saved certified data. It watches the
   game and plays short tones synthesised in Web Audio (oscillators, a
   noise burst, envelopes), so there are no sound files and no licences.

   Sounds, each from a game event (no looped track):
   - arrive: a bus stops at a stop (a bus's `dwelling` turns on). A soft
     sine-and-triangle note, pitched by the route's place in the route list
     on a pentatonic scale, so a network plays a loose chord, not a beep.
   - board: a passenger's dot appears in a dwelling bus (its shown seats
     rise). A very short, quiet filtered-noise tick.
   - route: a drawn loop becomes a route (`commitDrawnRoute`). Two rising
     notes a fifth apart. Restore and Explore Networks stay silent.
   - tier: the shown goal tier rises on this map (`setScoreTier`): one note
     for a pass, two for silver, three for gold.

   Rate limits keep a busy map (Level 5, many buses) quiet: each kind has a
   shortest gap and a most-per-second, and at most MAX_VOICES tones sound at
   once (route and tier, which follow the player's own action, always play).

   The AudioContext is made only inside a user input (pointerdown, keydown,
   touchend), as browsers' autoplay rules and the Tauri web views require;
   until then nothing plays. A hidden tab plays nothing. Settings (Game):
   a Sound switch and a Volume slider, saved through maps/progress.js as
   `audioMuted` and `audioVolume`. */
(function() {
  "use strict";
  const MUTE_KEY = "audioMuted", VOLUME_KEY = "audioVolume";
  const DEFAULT_VOLUME = 0.5;
  const MAX_VOICES = 4;
  // Shortest gap (ms) and most per rolling second, per kind.
  const LIMITS = {
    arrive: { gap: 220, perSecond: 3 },
    board: { gap: 70, perSecond: 6 },
    route: { gap: 150, perSecond: 4 },
    tier: { gap: 400, perSecond: 2 },
  };
  const PRIORITY = { route: true, tier: true };
  // A minor pentatonic around A4: one note per route position.
  const ROUTE_NOTES = [440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
  const TIER_RANK = { pass: 1, silver: 2, gold: 3 };

  let clock = function() {
    try { return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now(); } catch (e) { return Date.now(); }
  };
  let ctx = null, master = null, noise = null;
  let inputSeen = false;
  const recent = {};        // kind -> timestamps (ms) of recent plays
  let voicesUntil = [];     // audio-clock end times of sounding tones
  const played = [];        // test log: { kind, at, note }

  function progress() { try { return window.GoodServiceProgress || null; } catch (e) { return null; } }
  function muted() {
    const p = progress();
    try { return !!(p && p.setting(MUTE_KEY)); } catch (e) { return false; }
  }
  let previewVolume = null;  // while the slider is dragged, before it is saved
  function volume() {
    if (previewVolume !== null) return previewVolume;
    const p = progress();
    let v;
    try { v = p ? p.setting(VOLUME_KEY) : undefined; } catch (e) { v = undefined; }
    return typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULT_VOLUME;
  }
  // Perceived loudness is roughly the square of the slider; the extra 0.6
  // leaves headroom so the loudest stack never clips.
  function masterGain() { return muted() ? 0 : volume() * volume() * 0.6; }

  function AudioCtor() {
    try { return window.AudioContext || window.webkitAudioContext || null; } catch (e) { return null; }
  }
  // Only called from an input handler (or a settings change, which is one).
  function ensureContext() {
    if (muted() || volume() <= 0) return null;
    if (!ctx) {
      const C = AudioCtor();
      if (!C) return null;
      try { ctx = new C(); } catch (e) { ctx = null; return null; }
      master = ctx.createGain();
      master.gain.value = masterGain();
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended" && typeof ctx.resume === "function") { try { ctx.resume(); } catch (e) {} }
    return ctx;
  }
  function onInput() {
    inputSeen = true;
    ensureContext();
    startWatching();
  }
  function applyGain() {
    if (!master) return;
    const g = masterGain();
    try {
      if (typeof master.gain.setTargetAtTime === "function") master.gain.setTargetAtTime(g, ctx.currentTime, 0.02);
      else master.gain.value = g;
    } catch (e) { master.gain.value = g; }
  }

  function hidden() { try { return !!(typeof document !== "undefined" && document.hidden); } catch (e) { return false; } }
  // True when this kind may play now; records the play.
  function admit(kind) {
    const lim = LIMITS[kind];
    if (!lim) return false;
    const now = clock();
    const list = (recent[kind] || (recent[kind] = [])).filter(function(t) { return now - t < 1000; });
    recent[kind] = list;
    if (list.length && now - list[list.length - 1] < lim.gap) return false;
    if (list.length >= lim.perSecond) return false;
    if (!PRIORITY[kind]) {
      const t = ctx.currentTime;
      voicesUntil = voicesUntil.filter(function(end) { return end > t; });
      if (voicesUntil.length >= MAX_VOICES) return false;
    }
    list.push(now);
    return true;
  }

  // One enveloped oscillator: a 6 ms attack, then an exponential fall.
  function tone(freq, start, dur, peak, type) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g); g.connect(master);
    osc.start(start); osc.stop(start + dur + 0.02);
    voicesUntil.push(start + dur);
  }
  function noiseBuffer() {
    if (noise) return noise;
    const n = Math.max(1, Math.floor(ctx.sampleRate * 0.04));
    noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 12345;  // fixed, so every tick sounds the same
    for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) >>> 0; data[i] = (seed / 4294967296) * 2 - 1; }
    return noise;
  }
  function tick(start) {
    const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuffer();
    bp.type = "bandpass"; bp.frequency.setValueAtTime(2600, start); bp.Q.setValueAtTime(1.4, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.10, start + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.035);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(start); src.stop(start + 0.045);
    voicesUntil.push(start + 0.035);
  }

  const VOICES = {
    arrive: function(t, note) {
      const f = ROUTE_NOTES[((note | 0) % ROUTE_NOTES.length + ROUTE_NOTES.length) % ROUTE_NOTES.length];
      tone(f, t, 0.32, 0.12, "sine");
      tone(f * 2, t, 0.12, 0.025, "triangle");
    },
    board: function(t) { tick(t); },
    route: function(t) {
      tone(523.25, t, 0.35, 0.14, "triangle");
      tone(783.99, t + 0.09, 0.45, 0.14, "triangle");
    },
    tier: function(t, rank) {
      const notes = [659.25, 783.99, 1046.5].slice(0, Math.max(1, Math.min(3, rank | 0)));
      notes.forEach(function(f, i) {
        tone(f, t + i * 0.11, 0.7, 0.13, "sine");
        tone(f * 2, t + i * 0.11, 0.25, 0.02, "triangle");
      });
    },
  };

  // Plays one sound if nothing forbids it. Returns whether it played.
  function cue(kind, note) {
    if (!inputSeen || !ctx || ctx.state === "closed" || muted() || volume() <= 0 || hidden()) return false;
    if (!VOICES[kind] || !admit(kind)) return false;
    try { VOICES[kind](ctx.currentTime + 0.005, note); } catch (e) { return false; }
    played.push({ kind: kind, at: clock(), note: note });
    if (played.length > 200) played.shift();
    return true;
  }

  // The volume slider's sample: one arrival note, outside the rate limits,
  // since it answers the player's own input.
  function sample() {
    if (!ctx || ctx.state === "closed" || muted() || volume() <= 0) return false;
    try { VOICES.arrive(ctx.currentTime + 0.005, 0); } catch (e) { return false; }
    return true;
  }

  // ---- watching the game ---------------------------------------------------
  // Reads the buses each frame; writes nothing. A bus seen for the first time
  // only records its state, so a level load or a new bus is silent.
  const seen = typeof WeakMap === "function" ? new WeakMap() : null;
  function liveRoutes() { try { return typeof routes !== "undefined" && Array.isArray(routes) ? routes : []; } catch (e) { return []; } }
  function shownSeats(bs) {
    const s = bs.seatDisplay;
    if (!s || typeof s.length !== "number") return 0;
    let n = 0;
    for (let i = 0; i < s.length; i++) if (s[i]) n++;
    return n;
  }
  function poll() {
    if (!seen) return;
    const list = liveRoutes();
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || !Array.isArray(r.busStates)) continue;
      const audible = r.visible !== false;
      for (let j = 0; j < r.busStates.length; j++) {
        const bs = r.busStates[j];
        if (!bs || typeof bs !== "object") continue;
        const dwell = !!bs.dwelling, seats = shownSeats(bs);
        const prev = seen.get(bs);
        seen.set(bs, { dwell: dwell, seats: seats });
        if (!prev || !audible) continue;
        if (dwell && !prev.dwell) cue("arrive", i);
        else if (dwell && seats > prev.seats) cue("board");
      }
    }
  }
  let watching = false;
  function frame() {
    if (!watching) return;
    if (ctx && !muted() && !hidden()) poll();
    requestAnimationFrame(frame);
  }
  function startWatching() {
    if (watching || typeof requestAnimationFrame !== "function") return;
    watching = true;
    requestAnimationFrame(frame);
  }

  // Wraps the two game functions whose calls are the events, as
  // maps/action-feedback.js wraps renderControls and changeBuses.
  let lastTierMap = null, lastTierRank = 0;
  // renderControls() clears the score first (setScoreTier(null, null, false))
  // and then shows it again; that clear is ignored, or every redraw of a
  // silver or gold score would replay its chime (review of #421). A real map
  // change starts over; a hidden score changes nothing.
  function tierShown(mapId, tier, shown) {
    if (mapId === null || mapId === undefined) return;
    if (mapId !== lastTierMap) { lastTierMap = mapId; lastTierRank = 0; }
    if (shown === false) return;
    const rank = TIER_RANK[tier] || 0;
    if (rank > lastTierRank) cue("tier", rank);
    lastTierRank = rank;
  }
  let installed = false;
  function install() {
    if (installed) return;
    installed = true;
    if (typeof commitDrawnRoute === "function") {
      const original = commitDrawnRoute;
      commitDrawnRoute = function() {
        const out = original.apply(this, arguments);
        cue("route");
        return out;
      };
    }
    if (typeof setScoreTier === "function") {
      const original = setScoreTier;
      setScoreTier = function(mapId, tier, shown) {
        const out = original.apply(this, arguments);
        try { tierShown(mapId, tier, shown); } catch (e) {}
        return out;
      };
    }
  }

  // ---- settings ------------------------------------------------------------
  function setMuted(on) {
    const p = progress();
    if (p) p.saveSetting(MUTE_KEY, !!on);
    if (!on) ensureContext();
    applyGain();
    syncControls();
  }
  function setVolume(v, save) {
    v = Math.max(0, Math.min(1, Number(v)));
    if (!isFinite(v)) return;
    const p = progress();
    if (save === false) previewVolume = v;
    else { previewVolume = null; if (p) p.saveSetting(VOLUME_KEY, v); }
    if (v > 0) ensureContext();
    applyGain();
  }
  function syncControls() {
    if (typeof document === "undefined" || !document.getElementById) return;
    const btn = document.getElementById("audioSoundBtn");
    if (btn) {
      btn.setAttribute("aria-pressed", muted() ? "false" : "true");
      btn.textContent = muted() ? "Sound: off" : "Sound: on";
    }
    const range = document.getElementById("audioVolumeInput");
    if (range) {
      range.value = String(Math.round(volume() * 100));
      range.disabled = muted();
    }
  }
  function addControls() {
    const tips = document.getElementById("tutorialRestartBtn");
    const after = tips && tips.closest ? tips.closest(".setting-row") : null;
    if (!after || document.getElementById("audioSoundBtn") || typeof window.settingsSwitchRow !== "function") return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "audioSoundBtn";
    btn.onclick = function() { setMuted(!muted()); sample(); };
    const soundRow = window.settingsSwitchRow(btn, "Sound", "Soft tones when a bus stops, passengers board, a route is drawn and a goal is reached.");

    const volRow = document.createElement("div");
    volRow.className = "setting-row";
    const text = document.createElement("div");
    text.className = "setting-text";
    const label = document.createElement("label");
    label.className = "setting-name";
    label.htmlFor = "audioVolumeInput";
    label.textContent = "Volume";
    text.appendChild(label);
    const range = document.createElement("input");
    range.type = "range";
    range.id = "audioVolumeInput";
    range.className = "setting-range";
    range.min = "0"; range.max = "100"; range.step = "5";
    range.oninput = function() { setVolume(Number(range.value) / 100, false); };
    // Saved once the slider is let go, with a sample tone at the new level.
    range.onchange = function() {
      setVolume(Number(range.value) / 100, true);
      sample();
    };
    volRow.appendChild(text);
    volRow.appendChild(range);

    after.parentNode.insertBefore(volRow, after.nextSibling);
    after.parentNode.insertBefore(soundRow, volRow);
    syncControls();
  }
  function addStyle() {
    if (document.getElementById("audioSettingsStyle")) return;
    const st = document.createElement("style");
    st.id = "audioSettingsStyle";
    // Square thumb on a thin track, like the switches' square knob.
    st.textContent =
      "#settingsPanel .setting-range{flex:0 0 120px;width:120px;height:44px;margin:0;background:transparent;-webkit-appearance:none;appearance:none;cursor:pointer}" +
      "#settingsPanel .setting-range:disabled{opacity:.4;cursor:default}" +
      "#settingsPanel .setting-range::-webkit-slider-runnable-track{height:2px;background:var(--border)}" +
      "#settingsPanel .setting-range::-moz-range-track{height:2px;background:var(--border)}" +
      "#settingsPanel .setting-range::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-5px;border:0;border-radius:0;background:var(--accent)}" +
      "#settingsPanel .setting-range::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:0;background:var(--accent)}" +
      "#settingsPanel .setting-range:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}";
    document.head.appendChild(st);
  }

  if (typeof window.addEventListener === "function") {
    ["pointerdown", "keydown", "touchend"].forEach(function(type) {
      window.addEventListener(type, onInput, { capture: true, passive: true });
    });
    window.addEventListener("load", function() {
      setTimeout(function() { install(); addStyle(); addControls(); }, 0);
    });
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    // Another tab may change the setting; the switch follows on return.
    document.addEventListener("visibilitychange", function() {
      if (!ctx) return;
      try { if (document.hidden) ctx.suspend(); else if (!muted()) ctx.resume(); } catch (e) {}
      syncControls(); applyGain();
    });
  }

  window.GoodServiceAudio = {
    cue: cue, poll: poll, install: install, setMuted: setMuted, setVolume: setVolume,
    muted: muted, volume: volume, LIMITS: LIMITS, MAX_VOICES: MAX_VOICES,
    _test: {
      input: onInput,
      context: function() { return ctx; },
      played: played,
      setClock: function(fn) { clock = fn; },
      tierShown: tierShown,
      addControls: addControls,
    },
  };
})();
