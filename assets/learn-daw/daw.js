// Shared audio engine for the Learning to Make Music embeds (draft66).
// Plain Web Audio, no libraries. Every embed loads this file and uses window.DAW.
(function () {
  'use strict';
  const DAW = {};
  let ctx = null, master = null, noiseBuf = null;

  // ── Audio context ─────────────────────────────────────────────
  // Browsers only start audio after a click or key press, so call this from one.
  DAW.ctx = function () {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.8;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 4;
      DAW.analyser = ctx.createAnalyser();
      DAW.analyser.fftSize = 2048;
      master.connect(comp);
      comp.connect(ctx.destination);
      comp.connect(DAW.analyser);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  DAW.out = function () { DAW.ctx(); return master; };
  DAW.now = function () { return ctx ? ctx.currentTime : 0; };
  // How late the sound reaches the speakers, in seconds.
  DAW.latency = function () { return ctx ? (ctx.outputLatency || 0) + (ctx.baseLatency || 0) : 0; };
  // ctx.currentTime is the audio being *prepared*, which runs ahead of what's coming out of the
  // speakers by an amount that varies. getOutputTimestamp says which audio-clock time was playing
  // at which performance.now() moment, so it maps between "heard" and "on screen" exactly.
  function stamp() {
    if (!ctx || !ctx.getOutputTimestamp) return null;
    const ts = ctx.getOutputTimestamp();
    return ts && ts.performanceTime > 0 ? ts : null; // 0 until the speakers have started
  }
  // The audio-clock time the listener was hearing at a moment on the performance clock,
  // such as an event's timeStamp.
  DAW.heardAt = function (perfTime) {
    const ts = stamp();
    if (ts) return ts.contextTime + (perfTime - ts.performanceTime) / 1000;
    return DAW.now() - DAW.latency() - (performance.now() - perfTime) / 1000;
  };
  // Run fn when the sound scheduled at audio-clock time t is heard (for lights and playheads).
  DAW.at = function (t, fn) {
    const ts = stamp();
    const ms = ts ? (t - ts.contextTime) * 1000 - (performance.now() - ts.performanceTime)
                  : (t - DAW.now() + DAW.latency()) * 1000;
    setTimeout(fn, Math.max(0, ms));
  };

  // ── Notes ─────────────────────────────────────────────────────
  const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  DAW.hz = function (midi) { return 440 * Math.pow(2, (midi - 69) / 12); };
  DAW.name = function (midi) { return NAMES[midi % 12] + (Math.floor(midi / 12) - 1); };
  DAW.isBlack = function (midi) { return [1, 3, 6, 8, 10].includes(midi % 12); };
  DAW.C_MINOR = [0, 2, 3, 5, 7, 8, 10];
  DAW.inScale = function (midi, scale) { return scale.includes(midi % 12); };

  // ── Drums, all synthesised ────────────────────────────────────
  function noise() {
    if (!noiseBuf) {
      const c = DAW.ctx();
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }
  function decay(g, t, peak, len) {
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
  }
  function noiseHit(t, type, freq, q, peak, len) {
    const c = DAW.ctx(), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noise();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    decay(g, t, peak, len);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.5); src.stop(t + len + 0.05);
    return g;
  }
  function toneHit(t, type, f0, f1, peak, len) {
    const c = DAW.ctx(), o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + len * 0.35);
    decay(g, t, peak, len);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + len + 0.05);
  }
  DAW.drum = function (name, t, vel) {
    DAW.ctx();
    const v = vel == null ? 1 : vel;
    if (name === 'kick') toneHit(t, 'sine', 150, 45, 1.0 * v, 0.35);
    else if (name === 'snare') { noiseHit(t, 'highpass', 1200, 0.7, 0.6 * v, 0.18); toneHit(t, 'triangle', 190, 170, 0.4 * v, 0.1); }
    // Hi-hat: bright noise. It needs to be loud: all its energy is high up, where small speakers are weakest.
    else if (name === 'hat') noiseHit(t, 'highpass', 5000, 0.7, 1.0 * v, 0.09);
    else if (name === 'clap') {
      const g = noiseHit(t, 'bandpass', 1500, 1.2, 0.8 * v, 0.22);
      // three quick bursts, like several hands
      g.gain.cancelScheduledValues(t);
      [0, 0.012, 0.024].forEach(function (d) {
        g.gain.setValueAtTime(0.8 * v, t + d);
        g.gain.exponentialRampToValueAtTime(0.1 * v, t + d + 0.01);
      });
      g.gain.setValueAtTime(0.6 * v, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    }
    else if (name === 'click') toneHit(t, 'sine', 1000, 1000, 0.5 * v, 0.04);
    else if (name === 'accent') toneHit(t, 'sine', 1600, 1600, 0.6 * v, 0.05);
  };
  DAW.DRUMS = [
    { id: 'kick', label: 'Kick', color: 'var(--kick)' },
    { id: 'snare', label: 'Snare', color: 'var(--snare)' },
    { id: 'hat', label: 'Hi-hat', color: 'var(--hat)' },
    { id: 'clap', label: 'Clap', color: 'var(--clap)' }
  ];

  // ── Synth: oscillator → low-pass filter → amplifier, each shaped by one envelope ──
  // patch: wave, cutoff (Hz), res (Q), envAmt (octaves the envelope opens the filter),
  //        a, d, s, r (attack s, decay s, sustain 0–1, release s), oct (octave shift)
  DAW.PRESETS = {
    Pluck: { wave: 'sawtooth', cutoff: 300, res: 6, envAmt: 3.5, a: 0.003, d: 0.18, s: 0.1, r: 0.08 },
    Sub:   { wave: 'sine', cutoff: 400, res: 0.7, envAmt: 0, a: 0.005, d: 0.3, s: 0.8, r: 0.08 },
    Acid:  { wave: 'sawtooth', cutoff: 220, res: 16, envAmt: 4, a: 0.003, d: 0.2, s: 0.15, r: 0.05 },
    Warm:  { wave: 'triangle', cutoff: 900, res: 1, envAmt: 1, a: 0.02, d: 0.4, s: 0.6, r: 0.15 }
  };
  DAW.note = function (p, midi, t, dur) {
    const c = DAW.ctx();
    const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = p.wave;
    o.frequency.value = DAW.hz(midi + 12 * (p.oct || 0));
    f.type = 'lowpass';
    f.Q.value = p.res;
    const a = Math.max(0.002, p.a), d = Math.max(0.01, p.d), r = Math.max(0.01, p.r);
    const lo = p.cutoff, hi = Math.min(18000, lo * Math.pow(2, p.envAmt));
    const end = t + Math.max(dur, a);
    const lvl = 0.35 * (p.vol == null ? 1 : p.vol);
    f.frequency.setValueAtTime(lo, t);
    f.frequency.linearRampToValueAtTime(hi, t + a);
    f.frequency.setTargetAtTime(lo + (hi - lo) * p.s, t + a, d / 3);
    f.frequency.setTargetAtTime(lo, end, r / 3);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lvl, t + a);
    g.gain.setTargetAtTime(lvl * p.s, t + a, d / 3);
    g.gain.setTargetAtTime(0, end, r / 3);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); o.stop(end + r * 2 + 0.05);
  };

  // ── Clock: schedules steps a little ahead of time, so timing never wobbles ──
  // 16 steps per bar, 4 steps per beat. onStep(step, time) is called ~100 ms early.
  DAW.Clock = function (opts) {
    const self = { bpm: opts.bpm || 100, steps: opts.steps || 16, running: false };
    let timer = null, next = 0, step = 0;
    self.stepDur = function () { return 60 / self.bpm / 4; };
    function tick() {
      const now = ctx.currentTime;
      if (next < now - 0.05) next = now + 0.02; // tab was asleep: skip, don't burst
      while (next < now + 0.12) {
        opts.onStep(step, next);
        next += self.stepDur();
        step = (step + 1) % self.steps;
      }
    }
    self.start = function () {
      if (self.running) return;
      DAW.ctx();
      self.running = true; step = 0; next = ctx.currentTime + 0.06;
      tick(); timer = setInterval(tick, 25);
    };
    self.stop = function () { self.running = false; clearInterval(timer); };
    return self;
  };

  // ── The learner's song, shared by every lesson through browser storage ──
  const KEY = 'learn-daw-song-v1';
  DAW.blankSong = function () {
    const row = function () { return Array(16).fill(false); };
    return { bpm: 100, drums: { kick: row(), snare: row(), hat: row(), clap: row() },
             bass: [], patch: Object.assign({}, DAW.PRESETS.Pluck) };
  };
  DAW.song = {
    load: function () {
      try {
        const s = JSON.parse(localStorage.getItem(KEY));
        if (s && s.drums) return Object.assign(DAW.blankSong(), s);
      } catch (e) { /* storage blocked or bad data: start fresh */ }
      return DAW.blankSong();
    },
    save: function (s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* not saved */ } },
    // Other lessons on the same page change the song too; follow along.
    onChange: function (fn) {
      window.addEventListener('storage', function (e) { if (e.key === KEY) fn(DAW.song.load()); });
    }
  };
  // Does the song have anything in it yet?
  DAW.hasDrums = function (s) { return DAW.DRUMS.some(function (d) { return s.drums[d.id].some(Boolean); }); };

  // ── Fit the page's iframe to this embed's height ──
  DAW.fit = function () {
    // Measure the body, not the page: the page is never shorter than the frame, so it could only grow.
    const post = function () { parent.postMessage({ height: Math.ceil(document.body.getBoundingClientRect().height) + 2 }, '*'); };
    if (window.ResizeObserver) new ResizeObserver(post).observe(document.body);
    window.addEventListener('load', post);
    post();
  };

  // ── Small helpers ──
  DAW.$ = function (id) { return document.getElementById(id); };
  DAW.svg = function (tag, attrs, parent) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  };
  DAW.chips = function (container, onPick) {
    const btns = container.querySelectorAll('.chip');
    btns.forEach(function (b) {
      b.addEventListener('click', function () {
        btns.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        onPick(b.dataset.v, b);
      });
    });
  };
  DAW.goal = function (el, done) { el.classList.toggle('done', !!done); el.querySelector('.mark').textContent = done ? '✓' : '○'; };

  window.DAW = DAW;
})();
