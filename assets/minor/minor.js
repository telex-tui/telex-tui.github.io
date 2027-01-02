// Shared by the "How Major and Minor Keys Are Related" embeds (draft69). Needs ../learn-daw/daw.js first.
// One meaning per colour in all four: pink is the tonic, orange is a note lowered from C major,
// green is a raised sixth or seventh, the same note as in C major, and blue is a half step.
window.MINOR = (function () {
  'use strict';
  const M = {};
  M.DARK = '#1d2021';
  M.SOUND = { wave: 'triangle', cutoff: 2600, res: 0.7, envAmt: 0.5, a: 0.008, d: 0.35, s: 0.45, r: 0.12, vol: 1 };
  M.SOFT = { ...M.SOUND, vol: 0.5 };
  M.BASS = { ...M.SOUND, vol: 0.7 };
  M.label = function (parent, x, y, text, a) {
    const el = DAW.svg('text', { x, y, 'text-anchor': 'middle', 'font-size': 13, fill: 'var(--text)', ...a }, parent);
    el.textContent = text;
    return el;
  };
  M.size = (svg, W, H) => { svg.innerHTML = ''; svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.style.height = H + 'px'; };

  // Slide a set of numbers to new values, so that only what differs moves.
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  M.Glide = function (put) {
    let now = null, frame = 0;
    return function (to, glide) {
      cancelAnimationFrame(frame);
      if (!glide || !now || still.matches) { now = to; put(now); return; }
      const from = now, t0 = performance.now();
      const tick = time => {
        const t = Math.max(0, Math.min(1, (time - t0) / 500)), e = t * t * (3 - 2 * t);
        now = to.map((v, i) => from[i] + (v - from[i]) * e); put(now);
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      tick(t0);
    };
  };

  // A button that plays a fixed number of sixteenth-note steps once, then stops by itself.
  // onStep(step, time, seconds per step, at) where at(time, fn) runs fn only if still playing.
  const all = [];
  M.Player = function (btn, o) {
    const idle = btn.innerHTML;
    let run = 0;
    const at = (t, fn) => { const r = run; DAW.at(t, () => { if (r === run) fn(); }); };
    const clock = DAW.Clock({ bpm: o.bpm, steps: 1e6, onStep(step, t) {
      const len = o.length();
      if (step < len) o.onStep(step, t, clock.stepDur(), at);
      else if (step === len) at(t, stop);
    } });
    function stop() {
      if (!clock.running) return;
      clock.stop(); run++; o.onStop();
      btn.innerHTML = idle; btn.setAttribute('aria-pressed', 'false');
    }
    all.push(stop);
    btn.addEventListener('click', () => {
      const was = clock.running;
      all.forEach(s => s());
      if (was) return;
      btn.style.minWidth = btn.offsetWidth + 'px';   // so that nothing beside it moves
      btn.innerHTML = '&#9632; Stop'; btn.setAttribute('aria-pressed', 'true');
      clock.start();
    });
  };
  M.onWidth = function (el, fn) {
    let W = 0;
    new ResizeObserver(() => { const w = Math.floor(el.clientWidth); if (w && w !== W) { W = w; fn(w); } }).observe(el);
  };
  return M;
})();
