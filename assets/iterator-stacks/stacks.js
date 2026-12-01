// Shared renderer for the Iterator Stacks pictures (draft64).
//
// A picture is a model:
//   source: { name, type, state, cells, box? }      state: free | borrowed | mut | moved
//                                                   box: some | none | ok | err when the source itself is an Option or Result
//   stages: [{ label, hint, arrow?, cells }]        one stack per step; rows line up with the source
//   result: { name, type, cells, box? }             a collection: a panel, cells packed from the top
//        or { name, value: cell }                   a single value: no panel, its type is the cell's hint
//        or { panels: [{ name, type, cells }] }     several collections stacked in the last column
//   spans:  [{ from, to, text, cls }]               labelled brackets under groups of columns
//   desc:   text for screen readers
// A cell is { v, t, k, skip? }: value, type hint, kind. skip marks a box whose inner closure was not called.
//   filled:   own | borrow | mut
//   boxes:    box-own (Some / Ok) | none | err      colour follows the outermost wrapper
//   no value: gap (this step dropped it) | blank (an earlier step dropped it)
//             never (never pulled) | pending (not pulled yet) | moved (moved out of the source)
(function () {
  const MIN_SCALE = 0.85;          // narrowest the picture gets before it scrolls sideways
  const MIN_FS = 10.5;             // no text smaller than this
  const CHAR = 0.62;               // monospace character width, as a fraction of the font size
  const TOP = 30, SUBHEAD = 44, GY = 8, PAD = 8, PANEL_GAP = 12;
  let HEAD = 52, CELL = 44;       // set per picture: taller when long types wrap onto two lines
  const NAMES = {
    own: 'owned', borrow: 'borrowed', mut: 'mutably borrowed',
    'box-own': 'full box (Some / Ok)', none: 'empty box (None)', err: 'Err, with its reason',
    gap: 'dropped by this step', blank: 'nothing reached here', never: 'never pulled',
    pending: 'not pulled yet', moved: 'moved out', skip: 'inner closure not called'
  };
  const ORDER = ['own', 'borrow', 'mut', 'box-own', 'none', 'err', 'skip', 'gap', 'blank', 'never', 'pending', 'moved'];
  const STATE = { free: 'free', borrowed: 'borrowed', mut: 'mutably borrowed', moved: 'moved' };

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Font size that fits text into a width, never below MIN_FS (and say so if it doesn't fit).
  function fit(text, avail, max) {
    const fs = Math.min(max, avail / (CHAR * Math.max(String(text).length, 1)));
    if (fs < MIN_FS) { console.warn('stacks: text does not fit:', text); return MIN_FS; }
    return fs;
  }

  // A long type that will not fit at MIN_FS is split at its last top-level ", " into two lines.
  function wrapType(t, avail) {
    if (avail / (CHAR * t.length) >= MIN_FS) return [t];
    let depth = 0, cut = -1;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '<') depth++; else if (t[i] === '>') depth--;
      else if (t[i] === ',' && t[i + 1] === ' ' && depth > 0) cut = i;
    }
    return cut < 0 ? [t] : [t.slice(0, cut + 1), t.slice(cut + 2)];
  }
  const hintLines = (t, x, y, avail, anchor, cls) => wrapType(t, avail).map((l, i, a) =>
    `<text class="s-hint${cls || ''}" x="${x}" y="${y + i * 13}" text-anchor="${anchor}" style="font-size:${fit(l, avail, 11.5).toFixed(1)}px">${esc(l)}</text>`).join('');

  function cell(c, x, y, w, kinds) {
    if (!c) return '';
    const k = c.k || 'own';
    kinds.add(k);
    if (k === 'blank') return '';
    let s = `<rect class="k-${k}" x="${x}" y="${y}" width="${w}" height="${CELL}" rx="6"/>`;
    if (k === 'gap') return s;
    if (k === 'never' || k === 'pending') return s + `<text class="s-dot" x="${x + w / 2}" y="${y + CELL / 2 + 6}" text-anchor="middle">·</text>`;
    const v = String(c.v), fade = k === 'moved' ? ' faded' : '';
    const fs = fit(v, w - 12, 13);
    if (c.t) {
      const two = wrapType(c.t, w - 12).length > 1, top = y + (CELL - (two ? 44 : 31)) / 2;
      s += `<text class="s-val${fade}" style="font-size:${fs.toFixed(1)}px" x="${x + w / 2}" y="${top + 13}" text-anchor="middle">${esc(v)}</text>`;
      s += hintLines(c.t, x + w / 2, top + 29, w - 12, 'middle', fade);
    } else {
      s += `<text class="s-val${fade}" style="font-size:${fs.toFixed(1)}px" x="${x + w / 2}" y="${y + CELL / 2 + 5}" text-anchor="middle">${esc(v)}</text>`;
    }
    if (c.skip) {
      kinds.add('skip');
      s += `<circle class="k-skip" cx="${x + w - 9}" cy="${y + 9}" r="4.5"/>`;
    }
    return s;
  }

  function swatch(k, x, y) {
    if (k === 'skip') return `<circle class="k-skip" cx="${x + 8}" cy="${y - 4}" r="5"/>`;
    if (k === 'blank') return `<text class="s-small" x="${x + 2}" y="${y}">–</text>`;
    return `<rect class="k-${k}" x="${x + 1}" y="${y - 11}" width="14" height="14" rx="3"/>`;
  }

  const panelH = n => SUBHEAD + Math.max(n, 1) * (CELL + GY) - GY + PAD;

  function render(svg, m) {
    CELL = m.cell || 44; HEAD = m.head || 52;
    const cols = [{ role: 'source', ...m.source }, ...m.stages.map(s => ({ role: 'stage', ...s }))];
    if (m.result) cols.push({ role: 'result', ...m.result });
    const W = m.W || 680;
    const n = cols.length, g = m.gap || (n >= 5 ? 34 : 44);
    const rw = m.result && m.resultW ? m.resultW : 0;
    const cw = m.colW || (rw ? (W - (n - 1) * g - rw) / (n - 1) : (W - (n - 1) * g) / n);
    const widths = m.colWs || cols.map((c, i) => (rw && i === n - 1) ? rw : cw);
    const xs = []; { let acc = 0; widths.forEach(w => { xs.push(acc); acc += w + g; }); }
    const x0 = (W - (widths.reduce((a, b) => a + b, 0) + (n - 1) * g)) / 2;
    const rows = m.rows || Math.max(m.source.cells.length, 1);
    const rowY = i => TOP + HEAD + i * (CELL + GY);
    let bodyH = HEAD + rows * (CELL + GY) - GY + PAD;
    if (m.result && m.result.panels) {
      const ph = m.result.panels.reduce((a, p) => a + panelH(p.cells.length), 0) + PANEL_GAP * (m.result.panels.length - 1);
      bodyH = Math.max(bodyH, ph);
    }
    const midY = rowY(0) + (rows * (CELL + GY) - GY) / 2;
    const kinds = new Set();
    let s = `<defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`;

    const header = (c, x, cw, y, moved) => {
      let h = `<text class="s-title${moved ? ' faded' : ''}" x="${x + cw / 2}" y="${y + 22}" text-anchor="middle">${esc(c.name)}</text>`;
      if (c.type) h += hintLines(c.type, x + cw / 2, y + 40, cw - 10, 'middle', moved ? ' faded' : '');
      return h;
    };

    cols.forEach((c, ci) => {
      const cw = widths[ci], x = x0 + xs[ci], cx = x + cw / 2;
      if (c.role === 'stage') {
        // The last column has no gap on its right, so a long label leans left into the gap instead.
        const last = ci === n - 1, lean = last && 13 * CHAR * c.label.length > cw - 6;
        const avail = cw + (last && !lean ? 0 : g) - 6;
        const lx = lean ? x + cw : cx, anchor = lean ? 'end' : 'middle';
        s += `<text class="s-label" x="${lx}" y="${TOP + 20}" text-anchor="${anchor}" style="font-size:${fit(c.label, avail, 13).toFixed(1)}px">${esc(c.label)}</text>`;
        if (c.hint) s += hintLines(c.hint, lx, TOP + 38, avail, anchor);
        c.cells.forEach((cl, i) => { s += cell(cl, x + PAD, rowY(i), cw - 2 * PAD, kinds); });
      } else if (c.value) {
        // A single value: no panel, just its name over the cell. Its type is the cell's own hint.
        s += `<text class="s-title" x="${cx}" y="${TOP + 22}" text-anchor="middle">${esc(c.name)}</text>`;
        s += cell(c.value, x + PAD, midY - CELL / 2, cw - 2 * PAD, kinds);
      } else if (c.panels) {
        let y = TOP;
        c.panels.forEach(p => {
          const h = panelH(p.cells.length);
          s += `<rect class="s-src" x="${x}" y="${y}" width="${cw}" height="${h}" rx="10"/>`;
          s += `<text class="s-title" x="${cx}" y="${y + 20}" text-anchor="middle">${esc(p.name)}</text>`;
          s += hintLines(p.type, cx, y + 36, cw - 10, 'middle');
          p.cells.forEach((cl, i) => { s += cell(cl, x + PAD, y + SUBHEAD + i * (CELL + GY), cw - 2 * PAD, kinds); });
          y += h + PANEL_GAP;
        });
      } else {
        const moved = c.state === 'moved';
        const box = c.box ? ` s-box-${c.box}` : '';
        if (c.box) kinds.add({ some: 'box-own', ok: 'box-own', none: 'none', err: 'err' }[c.box]);
        s += `<rect class="s-src${moved ? ' moved' : ''}${box}" x="${x}" y="${TOP}" width="${cw}" height="${bodyH}" rx="10"/>`;
        s += header(c, x, cw, TOP, moved);
        (c.cells || []).forEach((cl, i) => { s += cell(cl, x + PAD, rowY(i), cw - 2 * PAD, kinds); });
        if (c.role === 'source' && c.state) {
          const label = STATE[c.state], pw = label.length * 7.2 + 28, py = TOP + bodyH + 12;
          const pc = { borrowed: ' pill-borrowed', mut: ' pill-mut', moved: ' pill-moved' }[c.state] || '';
          const tc = { borrowed: 'pill-text-borrowed', mut: 'pill-text-mut' }[c.state] || '';
          s += `<rect class="pill${pc}" x="${cx - pw / 2}" y="${py}" width="${pw}" height="24" rx="12"/>`;
          s += `<text class="s-small ${tc}" x="${cx}" y="${py + 16.5}" text-anchor="middle">${label}</text>`;
        }
      }
      if (ci < n - 1) {
        const first = ci === 0 && m.stages.length && m.stages[0].arrow;
        const cls = first ? `arr arr-${m.stages[0].arrow}` : 'arr';
        s += `<line class="${cls}" x1="${x + cw + 3}" y1="${midY}" x2="${x + cw + g - 5}" y2="${midY}" marker-end="url(#ah)"/>`;
      }
    });

    let ly = TOP + bodyH + 64;
    if (m.spans && m.spans.length) {
      const sy = TOP + bodyH + 54;
      m.spans.forEach(sp => {
        const a = x0 + xs[sp.from], b = x0 + xs[sp.to] + widths[sp.to];
        s += `<path class="span${sp.cls ? ' span-' + sp.cls : ''}" d="M${a} ${sy - 6}V${sy}H${b}V${sy - 6}" fill="none"/>`;
        s += `<text class="s-small" x="${(a + b) / 2}" y="${sy + 18}" text-anchor="middle">${esc(sp.text)}</text>`;
      });
      ly = sy + 52;
    }

    let lx = x0;
    ORDER.filter(k => kinds.has(k)).forEach(k => {
      const w = 22 + NAMES[k].length * 6.8 + 18;
      if (lx + w > W) { lx = x0; ly += 22; }
      s += swatch(k, lx, ly) + `<text class="s-small" x="${lx + 22}" y="${ly}">${NAMES[k]}</text>`;
      lx += w;
    });
    const H = ly + 12;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.maxWidth = W + 'px';
    // On narrow screens, keep the text readable and let the picture scroll sideways, like the code.
    svg.style.minWidth = Math.round(W * MIN_SCALE) + 'px';
    if (!svg.parentNode.classList.contains('svg-scroll')) {
      const sc = document.createElement('div');
      sc.className = 'svg-scroll';
      svg.parentNode.insertBefore(sc, svg);
      sc.appendChild(svg);
      sc.addEventListener('scroll', () => cue(sc));
      new ResizeObserver(() => cue(sc)).observe(sc);
    }
    svg.setAttribute('role', 'img');
    if (m.desc) svg.setAttribute('aria-label', m.desc);
    svg.innerHTML = s;
    cue(svg.parentNode);
    report();
  }

  // Fade the right edge while there is more to scroll to.
  function cue(el) {
    const more = el.scrollWidth > el.clientWidth + 2 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    el.classList.toggle('more', more);
  }

  function chips(el, label, options, initial, onChange) {
    el.innerHTML = `<span>${esc(label)}</span>` +
      options.map((o, i) => `<button type="button" data-i="${i}">${esc(o)}</button>`).join('');
    const buttons = [...el.querySelectorAll('button')];
    const set = i => { buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); onChange(i); };
    buttons.forEach((b, i) => b.addEventListener('click', () => set(i)));
    set(initial);
  }

  function report() {
    const wrap = document.querySelector('.wrap');
    if (!wrap) return;
    try { parent.postMessage({ iteratorStacksEmbed: document.title,
      height: Math.ceil(wrap.getBoundingClientRect().height) + 2 }, '*'); } catch (e) {}
  }

  window.addEventListener('load', () => {
    const wrap = document.querySelector('.wrap');
    if (wrap) new ResizeObserver(report).observe(wrap);
    report();
  });

  // The code panel. lines are [html, comment?]; comments are types only, in one column.
  // When the comments would run off a narrow screen, each one moves onto its own line above its code.
  const visLen = h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.length; };
  function paintCode(el) {
    const { lines, col } = el._code;
    const charW = 13.5 * 0.6;
    const widest = Math.max(0, ...lines.filter(l => l[1]).map(([h, cm]) => Math.max(col, visLen(h) + 2) + 3 + cm.length));
    const stacked = el.clientWidth > 0 && el.clientWidth - 28 < widest * charW;
    const html = lines.map(([h, cm]) => {
      if (!cm) return h;
      const c = `<span class="cm">// ${esc(cm)}</span>`;
      if (stacked) { const indent = (h.match(/^ */) || [''])[0]; return indent + c + '\n' + h; }
      return h + ' '.repeat(Math.max(2, col - visLen(h))) + c;
    }).join('\n');
    if (el.innerHTML !== html) el.innerHTML = html;
    cue(el);
  }
  function code(el, lines, col) {
    el._code = { lines, col };
    paintCode(el);
    if (!el._ro) {
      el._ro = new ResizeObserver(() => paintCode(el));
      el._ro.observe(el);
      el.addEventListener('scroll', () => cue(el));
    }
  }

  const C = (v, t, k, extra) => ({ v, t, k, ...(extra || {}) });

  window.Stacks = { render, chips, report, esc, code, C };
})();
