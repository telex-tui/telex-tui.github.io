// Shared renderer for the Iterator Stacks pictures (draft64).
//
// A picture is a model:
//   source: { name, type, state, cells: [cell] }       state: free | borrowed | mut | moved
//   stages: [{ label, hint, cells: [cell | null] }]     one stack per step; rows line up with the source
//   result: { name, type, cells: [cell] }               a collection (cells packed from the top)
//        or { name, type, value: cell }                 a single value
//   desc:   text for screen readers
// A cell is { v, t, k }: value, type hint, kind.
//   kinds: own | borrow | mut              plain values (filled)
//          box-own | box-borrow | none | err   boxes (outlined)
//          gap (ran, produced nothing) | never (never ran) | moved (moved out of the source)
(function () {
  const MIN_SCALE = 0.85;
  const TOP = 30, HEAD = 52, CELL = 44, GY = 8, PAD = 8;
  const NAMES = {
    own: 'owned', borrow: 'borrowed', mut: 'mutably borrowed',
    'box-own': 'box (Some / Ok)', 'box-borrow': 'box holding a borrow', none: 'empty box (None)',
    err: 'Err, with its reason', gap: 'filtered out', never: 'never ran', moved: 'moved out'
  };
  const STATE = { free: 'free', borrowed: 'borrowed', mut: 'mutably borrowed', moved: 'moved' };

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function cell(c, x, y, w) {
    if (!c) return '';
    const k = c.k || 'own';
    if (k === 'label') return `<text class="s-hint" x="${x + 4}" y="${y + CELL / 2 + 5}">${esc(c.v)}</text>`;
    let s = `<rect class="k-${k}" x="${x}" y="${y}" width="${w}" height="${CELL}" rx="6"/>`;
    if (k === 'gap') return s;
    if (k === 'never') return s + `<text class="s-hint" x="${x + w / 2}" y="${y + CELL / 2 + 5}" text-anchor="middle">·</text>`;
    const v = String(c.v), fs = Math.min(13, (w - 12) / (0.62 * Math.max(v.length, 1)));
    const fade = k === 'moved' ? ' faded' : '';
    if (c.t) {
      s += `<text class="s-val${fade}" style="font-size:${fs.toFixed(1)}px" x="${x + w / 2}" y="${y + 19}" text-anchor="middle">${esc(v)}</text>`;
      const tfs = Math.min(11.5, (w - 12) / (0.62 * c.t.length));
      s += `<text class="s-hint${fade}" style="font-size:${tfs.toFixed(1)}px" x="${x + w / 2}" y="${y + 35}" text-anchor="middle">${esc(c.t)}</text>`;
    } else {
      s += `<text class="s-val${fade}" style="font-size:${fs.toFixed(1)}px" x="${x + w / 2}" y="${y + CELL / 2 + 5}" text-anchor="middle">${esc(v)}</text>`;
    }
    return s;
  }

  function render(svg, m) {
    const cols = [{ role: 'source', ...m.source }, ...m.stages.map(s => ({ role: 'stage', ...s }))];
    if (m.result) cols.push({ role: 'result', ...m.result });
    const W = m.W || 680;
    const n = cols.length, g = m.gap || (n >= 5 ? 34 : 44);
    const rw = m.result && m.resultW ? m.resultW : 0;
    const cw = m.colW || (rw ? (W - (n - 1) * g - rw) / (n - 1) : (W - (n - 1) * g) / n);
    const widths = m.colWs || cols.map((c, i) => (rw && i === n - 1) ? rw : cw);
    const xs = []; { let acc = 0; widths.forEach(w => { xs.push(acc); acc += w + g; }); }
    const x0 = (W - (widths.reduce((a, b) => a + b, 0) + (n - 1) * g)) / 2;
    const rows = m.rows || m.source.cells.length;
    const rowY = i => TOP + HEAD + i * (CELL + GY);
    const contH = HEAD + rows * (CELL + GY) - GY + PAD;
    const midY = rowY(0) + (rows * (CELL + GY) - GY) / 2;
    const kinds = new Set();
    let s = `<defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`;

    cols.forEach((c, ci) => {
      const cw = widths[ci], x = x0 + xs[ci], cx = x + cw / 2;
      if (c.role === 'stage') {
        // The last column has no gap on its right, so a long label leans left into the gap instead.
        const last = ci === n - 1, lean = last && 13 * 0.62 * c.label.length > cw - 6;
        const avail = cw + (last && !lean ? 0 : g) - 6;
        const lx = lean ? x + cw : cx, anchor = lean ? 'end' : 'middle';
        s += `<text class="s-label" x="${lx}" y="${TOP + 20}" text-anchor="${anchor}" style="font-size:${Math.min(13, avail / (0.62 * c.label.length)).toFixed(1)}px">${esc(c.label)}</text>`;
        if (c.hint) s += `<text class="s-hint" x="${cx}" y="${TOP + 38}" text-anchor="middle" style="font-size:${Math.min(11.5, avail / (0.62 * c.hint.length)).toFixed(1)}px">${esc(c.hint)}</text>`;
        c.cells.forEach((cl, i) => { if (cl) { kinds.add(cl.k || 'own'); s += cell(cl, x + PAD, rowY(i), cw - 2 * PAD); } });
      } else {
        const moved = c.state === 'moved';
        s += `<rect class="s-src${moved ? ' moved' : ''}" x="${x}" y="${TOP}" width="${cw}" height="${contH}" rx="10"/>`;
        s += `<text class="s-title${moved ? ' faded' : ''}" x="${cx}" y="${TOP + 22}" text-anchor="middle">${esc(c.name)}</text>`;
        if (c.type) s += `<text class="s-hint${moved ? ' faded' : ''}" x="${cx}" y="${TOP + 40}" text-anchor="middle" style="font-size:${Math.min(11.5, (cw - 10) / (0.62 * c.type.length)).toFixed(1)}px">${esc(c.type)}</text>`;
        if (c.value) {
          kinds.add(c.value.k || 'own');
          s += cell(c.value, x + PAD, rowY(Math.floor((rows - 1) / 2)) + (rows % 2 ? 0 : (CELL + GY) / 2), cw - 2 * PAD);
        } else {
          (c.cells || []).forEach((cl, i) => { if (cl) { if (cl.k !== 'label') kinds.add(cl.k || 'own'); s += cell(cl, x + PAD, rowY(i), cw - 2 * PAD); } });
        }
        if (c.role === 'source' && c.state) {
          const label = STATE[c.state], pw = label.length * 7.2 + 28, py = TOP + contH + 12;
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

    // spans: labelled brackets under groups of columns
    let ly = TOP + contH + 64;
    if (m.spans && m.spans.length) {
      const sy = TOP + contH + 54;
      m.spans.forEach(sp => {
        const a = x0 + xs[sp.from], b = x0 + xs[sp.to] + widths[sp.to];
        s += `<path class="span${sp.cls ? ' span-' + sp.cls : ''}" d="M${a} ${sy - 6}V${sy}H${b}V${sy - 6}" fill="none"/>`;
        s += `<text class="s-small" x="${(a + b) / 2}" y="${sy + 18}" text-anchor="middle">${esc(sp.text)}</text>`;
      });
      ly = sy + 52;
    }

    // legend
    let lx = x0;
    const order = ['own', 'borrow', 'mut', 'box-own', 'box-borrow', 'none', 'err', 'gap', 'never', 'moved'];
    const items = order.filter(k => kinds.has(k));
    items.forEach(k => {
      const w = 22 + NAMES[k].length * 6.8 + 18;
      if (lx + w > W) { lx = x0; ly += 22; }
      s += `<rect class="k-${k}" x="${lx + 1}" y="${ly - 11}" width="14" height="14" rx="3"/>`;
      s += `<text class="s-small" x="${lx + 22}" y="${ly}">${NAMES[k]}</text>`;
      lx += w;
    });
    const H = ly + 12;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.maxWidth = W + 'px';
    // On narrow screens, keep the text readable and let the picture scroll sideways, like the code.
    svg.style.minWidth = Math.round(W * MIN_SCALE) + 'px';
    if (!svg.parentNode.classList.contains('svg-scroll')) {
      const box = document.createElement('div');
      box.className = 'svg-scroll';
      svg.parentNode.insertBefore(box, svg);
      box.appendChild(svg);
    }
    svg.setAttribute('role', 'img');
    if (m.desc) svg.setAttribute('aria-label', m.desc);
    svg.innerHTML = s;
    report();
  }

  function chips(el, label, options, initial, onChange) {
    el.innerHTML = (label ? `<span>${esc(label)}</span>` : '') +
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

  // Code with hint comments lined up: lines are [html, comment?]. The comment is plain text.
  function code(lines, col) {
    const vis = h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.length; };
    return lines.map(([h, cm]) => cm ? h + ' '.repeat(Math.max(1, col - vis(h))) + `<span class="cm">// ${esc(cm)}</span>` : h).join('\n');
  }

  window.Stacks = { render, chips, report, esc, code };
})();
