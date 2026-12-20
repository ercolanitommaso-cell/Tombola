// Trasforma le parole lette dall'OCR in cartelle 3x9.
// words: [{text, x0, y0, x1, y1}]  ->  [ [[9],[9],[9]], ... ]
(function (root) {
  const colOf = n => (n === 90 ? 8 : Math.floor(n / 10));
  const median = a => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

  // words: [{symbols:[{text,x0,y0,x1,y1}]}] — l'OCR spesso unisce numeri di caselle vicine ("2630"),
  // quindi si riparte dalle singole cifre e si separano dove c'è spazio.
  function tokens(words) {
    const out = [];
    const push = g => {
      const t = g.map(s => s.text).join('');
      const n = parseInt(t, 10);
      if (!(t.length <= 2 && n >= 1 && n <= 90)) return;
      const x0 = Math.min(...g.map(s => s.x0)), x1 = Math.max(...g.map(s => s.x1));
      const y0 = Math.min(...g.map(s => s.y0)), y1 = Math.max(...g.map(s => s.y1));
      out.push({ n, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, h: y1 - y0, w: x1 - x0 });
    };
    for (const w of words) {
      const syms = (w.symbols || []).filter(s => /^[0-9]$/.test(s.text)).sort((a, b) => a.x0 - b.x0);
      if (!syms.length) continue;
      const sh = median(syms.map(s => s.y1 - s.y0));
      let g = [];
      for (const s of syms) {
        if (g.length && (s.x0 - g[g.length - 1].x1 > sh * 0.4 || g.length === 2)) { push(g); g = []; }
        g.push(s);
      }
      if (g.length) push(g);
    }
    // tieni solo le cifre di altezza simile (via scritte piccole e linee della griglia)
    const h = median(out.filter(o => o.n > 9).map(o => o.h)) || median(out.map(o => o.h));
    return { list: out.filter(o => o.h > h * 0.6 && o.h < h * 1.6 && o.w < h * 2.2), h };
  }

  function rowsAt(list, ang, h) {
    const s = Math.sin(ang), c = Math.cos(ang);
    const pts = list.map(o => ({ ...o, y: -o.cx * s + o.cy * c, x: o.cx * c + o.cy * s })).sort((a, b) => a.y - b.y);
    const rows = []; let cur = [];
    for (const p of pts) {
      if (cur.length && p.y - cur[cur.length - 1].y > h * 0.55) { rows.push(cur); cur = []; }
      cur.push(p);
    }
    if (cur.length) rows.push(cur);
    // quanto sono "concentrate" le righe: istogramma delle altezze, più alto se allineate
    const bin = new Map();
    for (const p of pts) { const k = Math.floor(p.y / (h * 0.5)); bin.set(k, (bin.get(k) || 0) + 1); }
    let sq = 0; for (const v of bin.values()) sq += v * v;
    return { rows, score: -sq + Math.abs(ang) * 1e-3 };
  }

  function parse(words) {
    const { list, h } = tokens(words);
    if (list.length < 3) return [];
    let best = null;
    for (let d = -12; d <= 12; d += 0.5) {
      const r = rowsAt(list, d * Math.PI / 180, h);
      if (!best || r.score < best.score) best = r;
    }
    // ogni riga: da sinistra a destra i numeri crescono; se calano inizia un'altra cartella affiancata
    const lines = best.rows.map(row => {
      row.sort((a, b) => a.x - b.x);
      const parts = []; let cur = [];
      for (const p of row) {
        if (cur.length && colOf(p.n) <= colOf(cur[cur.length - 1].n)) { parts.push(cur); cur = []; }
        cur.push(p);
      }
      if (cur.length) parts.push(cur);
      return parts;
    }).filter(parts => parts.some(p => p.length >= 2));
    // raggruppa le righe a tre a tre, per ciascuna colonna di cartelle affiancate
    const cards = [];
    for (let i = 0; i < lines.length; i += 3) {
      const block = lines.slice(i, i + 3);
      const across = Math.max(...block.map(l => l.length));
      for (let k = 0; k < across; k++) {
        const g = [0, 1, 2].map(() => Array(9).fill(0));
        block.forEach((l, r) => (l[k] || []).forEach(p => { const c = colOf(p.n); if (!g[r][c]) g[r][c] = p.n; }));
        if (g.flat().filter(Boolean).length >= 4) cards.push(g);
      }
    }
    return cards;
  }

  // Pulisce la foto: inchiostro nero su bianco, tolte griglia, ombre e sporco.
  // rgba: Uint8ClampedArray (W*H*4). Ritorna Uint8ClampedArray rgba pronta per l'OCR.
  function clean(rgba, W, H) {
    const N = W * H, g = new Uint8Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) g[i] = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]); // inchiostri colorati diventano scuri
    // soglia adattiva con immagine integrale
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { s += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
    const r = Math.max(8, Math.round(Math.max(W, H) / 40));
    const dark = new Uint8Array(N);
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
        const m = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        dark[y * W + x] = g[y * W + x] < m * 0.78 && g[y * W + x] < 200 ? 1 : 0;
      }
    }
    // componenti connesse
    const lab = new Int32Array(N), comps = [], st = [];
    for (let p = 0; p < N; p++) {
      if (!dark[p] || lab[p]) continue;
      const id = comps.length + 1; let x0 = W, y0 = H, x1 = 0, y1 = 0, a = 0, sx = 0, sy = 0;
      st.push(p); lab[p] = id;
      while (st.length) {
        const q = st.pop(), x = q % W, y = (q - x) / W; a++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && dark[q - 1] && !lab[q - 1]) { lab[q - 1] = id; st.push(q - 1); }
        if (x < W - 1 && dark[q + 1] && !lab[q + 1]) { lab[q + 1] = id; st.push(q + 1); }
        if (y > 0 && dark[q - W] && !lab[q - W]) { lab[q - W] = id; st.push(q - W); }
        if (y < H - 1 && dark[q + W] && !lab[q + W]) { lab[q + W] = id; st.push(q + W); }
      }
      comps.push({ w: x1 - x0 + 1, h: y1 - y0 + 1, a, cx: sx / a, cy: sy / a });
    }
    const cand = comps.filter(c => c.h >= 8 && c.h < H / 3 && c.w < c.h * 1.3 && c.w > c.h * 0.12 && c.a > c.w * c.h * 0.12 && c.a < c.w * c.h * 0.85);
    const mh = median(cand.map(c => c.h));
    const keep = new Uint8Array(comps.length + 1);
    comps.forEach((c, i) => { keep[i + 1] = c.h > mh * 0.6 && c.h < mh * 1.5 && c.w < mh * 1.3 && c.w > mh * 0.08 && c.a > c.w * c.h * 0.12 && c.a < c.w * c.h * 0.9 ? 1 : 0; });
    // raddrizza (stima l'inclinazione delle righe) e ingrandisce: cifre alte ~44px
    const kept = comps.filter((c, i) => keep[i + 1]);
    let ang = 0;
    if (kept.length >= 3) {
      let best = null;
      for (let d = -15; d <= 15; d += 0.5) {
        const r = rowsAt(kept.map(c => ({ cx: c.cx, cy: c.cy })), d * Math.PI / 180, mh);
        if (!best || r.score < best.score) best = { ...r, d };
      }
      ang = best.d * Math.PI / 180;
    }
    const sc = Math.min(3, Math.max(0.5, 44 / (mh || 44)));
    const pad = Math.round(20 * sc);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const OW = Math.ceil((Math.abs(W * ca) + Math.abs(H * sa)) * sc) + 2 * pad;
    const OH = Math.ceil((Math.abs(W * sa) + Math.abs(H * ca)) * sc) + 2 * pad;
    if (OW * OH > 16e6) return { data: null };
    const out = new Uint8ClampedArray(OW * OH * 4).fill(255);
    for (let Y = 0; Y < OH; Y++) for (let X = 0; X < OW; X++) {
      const u = (X - OW / 2) / sc, v = (Y - OH / 2) / sc;
      const fx = u * ca - v * sa + W / 2 - 0.5, fy = u * sa + v * ca + H / 2 - 0.5;
      const x = Math.floor(fx), y = Math.floor(fy);
      if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) continue;
      const k = q => (lab[q] && keep[lab[q]] ? 1 : 0), p = y * W + x, ax = fx - x, ay = fy - y;
      const ink = (k(p) * (1 - ax) + k(p + 1) * ax) * (1 - ay) + (k(p + W) * (1 - ax) + k(p + W + 1) * ax) * ay;
      if (ink) { const j = (Y * OW + X) * 4; out[j] = out[j + 1] = out[j + 2] = Math.round(255 * (1 - ink)); }
    }
    const boxes = kept.map(c => {
      const u = c.cx - W / 2, v = c.cy - H / 2;
      const X = (u * ca + v * sa) * sc + OW / 2, Y = (-u * sa + v * ca) * sc + OH / 2;
      return { cx: X, cy: Y, w: c.w * sc, h: c.h * sc };
    });
    return { data: out, width: OW, height: OH, boxes, mh: mh * sc };
  }

  // cifre pulite che l'OCR non ha letto (capita alle cifre isolate): raggruppate per numero
  function missed(boxes, symbols, mh) {
    const left = boxes.filter(b => !symbols.some(s => b.cx >= s.x0 - 3 && b.cx <= s.x1 + 3 && b.cy >= s.y0 - 3 && b.cy <= s.y1 + 3))
      .sort((a, b) => a.cx - b.cx);
    const groups = [];
    for (const b of left) {
      const g = groups.find(g => g.length === 1 && Math.abs(g[0].cy - b.cy) < mh * 0.4 && b.cx - g[0].cx < mh * 1.1 && b.cx > g[0].cx);
      if (g) g.push(b); else groups.push([b]);
    }
    return groups.map(g => {
      const x0 = Math.min(...g.map(b => b.cx - b.w / 2)), x1 = Math.max(...g.map(b => b.cx + b.w / 2));
      const y0 = Math.min(...g.map(b => b.cy - b.h / 2)), y1 = Math.max(...g.map(b => b.cy + b.h / 2));
      return { x0, y0, x1, y1 };
    });
  }
  function crop(img, b) {
    const m = Math.round((b.y1 - b.y0) * 0.6);
    const x0 = Math.max(0, Math.floor(b.x0) - m), y0 = Math.max(0, Math.floor(b.y0) - m);
    const x1 = Math.min(img.width, Math.ceil(b.x1) + m), y1 = Math.min(img.height, Math.ceil(b.y1) + m);
    const w = x1 - x0, h = y1 - y0, d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) d.set(img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x1) * 4), y * w * 4);
    return { data: d, width: w, height: h, x0, y0 };
  }
  const api = { parse, clean, missed, crop, colOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TombolaParse = api;
})(typeof self !== 'undefined' ? self : this);
