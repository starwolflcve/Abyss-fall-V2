'use strict';
// Terminal virtuel dessiné sur un canvas : chaque caractère occupe une case de la
// grille, les blocs (█▀▄▌▐░▒▓…) et les traits de cadre sont dessinés en formes pour
// que les décors et les cadres se raccordent parfaitement, comme dans un vrai terminal.

const Term = (() => {
  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');
  let cw = 8, ch = 16, cols = 100, rows = 30, dpr = 1;
  let lines = [];
  let overlays = []; // textes posés par-dessus les lignes (animations)
  let painter = null;
  let large = false; // grand format : carte et combat
  let fit = null;     // format normal ajusté pour qu'au moins fit.cols × fit.rows cases tiennent

  const PALETTE = {
    30: '#000000', 31: '#cd3131', 32: '#3fbf4f', 33: '#c9a227', 34: '#3b6fe0',
    35: '#bc4fd0', 36: '#2fb6c0', 37: '#c8c8c8',
    90: '#6b6b6b', 91: '#ff5c5c', 92: '#6dff80', 93: '#ffe45c', 94: '#6f8dff',
    95: '#ff72ff', 96: '#80f4ff', 97: '#ffffff',
  };
  const DEFAULT_FG = '#c8c8c8';
  const FONT = '"SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';

  // ---------- Taille de la grille ----------
  function layout() {
    const controls = document.getElementById('controls');
    const cs = controls ? getComputedStyle(controls) : null;
    const reserved = cs && cs.display !== 'none' && cs.position !== 'fixed' ? controls.offsetHeight : 0;
    const W = window.innerWidth;
    const H = Math.max(200, window.innerHeight - reserved);
    // cases deux fois plus hautes que larges. Format normal (menus) : ~110 × 36,
    // cases de 12 px au plus. Grand format (carte, combat) : ~96 × 32 et les cases
    // grossissent avec la fenêtre pour occuper tout l'écran.
    cw = large
      ? Math.max(5, Math.min(28, Math.floor(Math.min(W / 96, H / 64))))
      : Math.max(fit ? 3 : 5, Math.min(12, Math.floor(Math.min(W / Math.max(110, fit ? fit.cols : 0), H / (2 * Math.max(36, fit ? fit.rows : 0))))));
    ch = cw * 2;
    cols = Math.max(40, Math.floor(W / cw));
    rows = Math.max(15, Math.floor(H / ch));
    dpr = window.devicePixelRatio || 1;
    canvas.style.width = cols * cw + 'px';
    canvas.style.height = rows * ch + 'px';
    canvas.width = Math.round(cols * cw * dpr);
    canvas.height = Math.round(rows * ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- Couleurs ANSI ----------
  function applySgr(state, params) {
    const codes = params === '' ? [0] : params.split(';').map(Number);
    for (const code of codes) {
      if (code === 0) { state.fg = null; state.dim = false; state.bold = false; }
      else if (code === 1) state.bold = true;
      else if (code === 2) state.dim = true;
      else if (code === 22) { state.bold = false; state.dim = false; }
      else if (code === 39) state.fg = null;
      else if (PALETTE[code]) state.fg = code;
    }
  }

  // ---------- Formes ----------
  const QUADS = { // haut-gauche, haut-droite, bas-gauche, bas-droite
    '▘': [1, 0, 0, 0], '▝': [0, 1, 0, 0], '▖': [0, 0, 1, 0], '▗': [0, 0, 0, 1],
    '▀': [1, 1, 0, 0], '▄': [0, 0, 1, 1], '▌': [1, 0, 1, 0], '▐': [0, 1, 0, 1],
    '▚': [1, 0, 0, 1], '▞': [0, 1, 1, 0], '▙': [1, 0, 1, 1], '▛': [1, 1, 1, 0],
    '▜': [1, 1, 0, 1], '▟': [0, 1, 1, 1], '█': [1, 1, 1, 1],
  };
  const SHADES = { '░': 0.28, '▒': 0.5, '▓': 0.75 };
  const TRIANGLES = { // sommets en fractions de la case
    '◢': [[1, 0], [1, 1], [0, 1]], '◣': [[0, 0], [1, 1], [0, 1]],
    '◥': [[0, 0], [1, 0], [1, 1]], '◤': [[0, 0], [1, 0], [0, 1]],
    '▲': [[0.5, 0.2], [0.95, 0.8], [0.05, 0.8]],
  };
  // traits : [haut, droite, bas, gauche] ; 1 = simple, 2 = double
  const BOX = {
    '─': [0, 1, 0, 1], '│': [1, 0, 1, 0], '┌': [0, 1, 1, 0], '┐': [0, 0, 1, 1],
    '└': [1, 1, 0, 0], '┘': [1, 0, 0, 1], '┬': [0, 1, 1, 1], '┴': [1, 1, 0, 1],
    '├': [1, 1, 1, 0], '┤': [1, 0, 1, 1], '┼': [1, 1, 1, 1],
    '═': [0, 2, 0, 2], '║': [2, 0, 2, 0], '╔': [0, 2, 2, 0], '╗': [0, 0, 2, 2],
    '╚': [2, 2, 0, 0], '╝': [2, 0, 0, 2], '╠': [2, 2, 2, 0], '╣': [2, 0, 2, 2],
    '╟': [2, 1, 2, 0], '╢': [2, 0, 2, 1], '╧': [1, 2, 0, 2], '╤': [0, 2, 1, 2],
  };

  function drawBox(x, y, segs) {
    const [up, right, down, left] = segs;
    const t = Math.max(1, Math.round(cw / 7));
    const d = Math.max(t + 1, Math.round(cw / 4));
    const cx = Math.round(x + cw / 2 - t / 2), cy = Math.round(y + ch / 2 - t / 2);
    const x1 = x + cw, y1 = y + ch;
    const hline = (xa, xb, yy) => ctx.fillRect(Math.min(xa, xb), yy, Math.abs(xb - xa) + t, t);
    const vline = (ya, yb, xx) => ctx.fillRect(xx, Math.min(ya, yb), t, Math.abs(yb - ya) + t);
    const vDouble = up === 2 || down === 2, hDouble = left === 2 || right === 2;
    // horizontal
    for (const [w, dir] of [[right, 1], [left, -1]]) {
      if (!w) continue;
      const edge = dir > 0 ? x1 : x - t;
      if (w === 1) { hline(vDouble ? cx + dir * d : cx, edge, cy); continue; }
      for (const s of [-1, 1]) {
        const side = (s < 0 ? up : down) === 2; // un trait double coupe cette ligne
        hline(side ? cx + dir * d : cx - dir * d, edge, cy + s * d);
      }
    }
    // vertical
    for (const [w, dir] of [[down, 1], [up, -1]]) {
      if (!w) continue;
      const edge = dir > 0 ? y1 : y - t;
      if (w === 1) { vline(hDouble ? cy + dir * d : cy, edge, cx); continue; }
      for (const s of [-1, 1]) {
        const side = (s < 0 ? left : right) === 2;
        vline(side ? cy + dir * d : cy - dir * d, edge, cx + s * d);
      }
    }
  }

  function drawCell(c, x, y, color, bold) {
    if (c === ' ') return;
    ctx.fillStyle = color;
    const q = QUADS[c];
    if (q) {
      const hw = cw / 2, hh = ch / 2;
      if (q[0] && q[1] && q[2] && q[3]) { ctx.fillRect(x, y, cw, ch); return; }
      if (q[0]) ctx.fillRect(x, y, hw, hh);
      if (q[1]) ctx.fillRect(x + hw, y, cw - hw, hh);
      if (q[2]) ctx.fillRect(x, y + hh, hw, ch - hh);
      if (q[3]) ctx.fillRect(x + hw, y + hh, cw - hw, ch - hh);
      return;
    }
    if (SHADES[c] !== undefined) {
      ctx.globalAlpha *= SHADES[c];
      ctx.fillRect(x, y, cw, ch);
      return;
    }
    const tri = TRIANGLES[c];
    if (tri) {
      ctx.beginPath();
      tri.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x + px * cw, y + py * ch));
      ctx.closePath();
      ctx.fill();
      return;
    }
    const box = BOX[c];
    if (box) { drawBox(x, y, box); return; }
    // texte : centré dans la case, compressé s'il déborde
    ctx.font = (bold ? 'bold ' : '') + Math.round(ch * 0.78) + 'px ' + FONT;
    const w = ctx.measureText(c).width;
    ctx.save();
    ctx.translate(x + cw / 2, y + ch * 0.54);
    if (w > cw) ctx.scale(cw / w, 1);
    ctx.fillText(c, 0, 0);
    ctx.restore();
  }

  // drawLine dessine une ligne (avec codes ANSI) à partir de la colonne col0 ;
  // bg remplit le fond de chaque case (étiquettes posées par-dessus l'écran).
  const sgrRe = /\x1b\[([0-9;]*)m/y;
  function drawLine(line, row, col0, state, bg) {
    let col = col0, i = 0;
    while (i < line.length) {
      if (line.charCodeAt(i) === 27) {
        sgrRe.lastIndex = i;
        const m = sgrRe.exec(line);
        if (m) { applySgr(state, m[1]); i = sgrRe.lastIndex; continue; }
      }
      const c = String.fromCodePoint(line.codePointAt(i));
      i += c.length;
      if (row >= 0 && row < rows && col >= 0 && col < cols) {
        if (bg) { ctx.globalAlpha = 1; ctx.fillStyle = bg; ctx.fillRect(col * cw, row * ch, cw, ch); }
        ctx.globalAlpha = state.dim ? 0.5 : 1;
        drawCell(c, col * cw, row * ch, state.fg ? PALETTE[state.fg] : DEFAULT_FG, state.bold);
      }
      col++;
    }
  }

  function draw() {
    ctx.globalAlpha = 1;
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg').trim() || '#05070a';
    ctx.fillRect(0, 0, cols * cw, rows * ch);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const state = { fg: null, dim: false, bold: false };
    for (let row = 0; row < lines.length; row++) drawLine(lines[row], row, 0, state, null);
    for (const o of overlays) drawLine(o.text, o.row, o.col, { fg: null, dim: false, bold: false }, o.bg);
    ctx.globalAlpha = 1;
  }

  // mode : true (grand format), false (normal) ou { cols, rows } (normal, cases
  // réduites si besoin pour que cette grille tienne dans la fenêtre)
  function setLarge(mode) {
    const big = mode === true;
    const f = mode && typeof mode === 'object' ? mode : null;
    if (large === big && JSON.stringify(fit) === JSON.stringify(f)) return;
    large = big;
    fit = f;
    layout();
  }

  function resize() {
    layout();
    if (painter) { lines = []; overlays = []; painter(); }
    draw();
  }
  window.addEventListener('resize', resize);
  layout();

  return {
    get cols() { return cols; },
    get rows() { return rows; },
    println(s = '') { for (const part of String(s).split('\n')) lines.push(part); },
    // show remplace l'écran par ce que dessine fn (rappelé si la fenêtre change de taille)
    // big = true : grand format (carte, combat) ; { cols, rows } : normal ajusté ; sinon normal
    show(fn, big = false) { setLarge(big); painter = fn; lines = []; overlays = []; fn(); draw(); },
    setLarge,
    // overlay pose un texte à une position fixe, par-dessus l'écran (à appeler dans show)
    overlay(row, col, text, bg = null) { overlays.push({ row: Math.round(row), col: Math.round(col), text, bg }); },
    get bgColor() { return getComputedStyle(document.body).getPropertyValue('--bg').trim() || '#05070a'; },
    resize,
  };
})();

// ---------- Clavier ----------
const Input = (() => {
  const queue = [];
  let waiter = null;
  let textMode = false;

  function push(k) {
    if (waiter) { const w = waiter; waiter = null; w(k); return; }
    if (queue.length < 4) queue.push(k);
  }
  const KEYMAP = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    Enter: 'enter', Escape: 'esc', Backspace: 'backspace',
  };
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && e.target.id === 'textin') return; // géré par l'événement input
    if (KEYMAP[e.key]) { e.preventDefault(); push({ key: KEYMAP[e.key], ch: '' }); return; }
    // barre d'espace : reconnue par sa touche physique, quel que soit le clavier
    if (e.code === 'Space' || e.key === 'Spacebar') { e.preventDefault(); push({ key: '', ch: ' ' }); return; }
    if (e.key.length === 1) { e.preventDefault(); push({ key: '', ch: e.key }); }
  });

  // champ caché : clavier virtuel des mobiles pour saisir le pseudo
  const textin = document.getElementById('textin');
  textin.addEventListener('input', () => {
    for (const c of textin.value) push({ key: '', ch: c });
    textin.value = '';
  });
  textin.addEventListener('keydown', (e) => {
    if (KEYMAP[e.key]) { e.preventDefault(); push({ key: KEYMAP[e.key], ch: '' }); }
  });
  document.getElementById('screen').addEventListener('click', () => { if (textMode) textin.focus(); });

  // boutons tactiles
  document.querySelectorAll('[data-key]').forEach((btn) => {
    const fire = (e) => {
      e.preventDefault();
      const v = btn.dataset.key;
      if (v === 'kbd') { textin.focus(); return; }
      push(v.length === 1 ? { key: '', ch: v } : { key: v, ch: '' });
    };
    btn.addEventListener('pointerdown', fire);
  });

  return {
    getKey() {
      if (queue.length) return Promise.resolve(queue.shift());
      return new Promise((resolve) => { waiter = resolve; });
    },
    flush() { queue.length = 0; },
    setTextMode(on) {
      textMode = on;
      document.body.classList.toggle('text-mode', on);
      if (on) textin.focus(); else textin.blur();
    },
  };
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
