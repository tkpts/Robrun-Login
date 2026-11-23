/* ROB RUN inventory screenshot scanner — runs fully in the browser, offline. */
window.RRScan = (function () {
  const S = 40; const W_ = {K:40,H:15,A:30};                       // px per cell for matching
  const SCALES = [0.9, 1.0, 1.12];    // around the icon's native size (thumbnails are pre-scaled at 128 px per cell)
  let ITEMS = {}, refs = null, refsPromise = null;
  const MATCH_CACHE_LIMIT = 256, matchCache = new Map();

  /* ---------- image helpers ---------- */
  let idCanvas = null, idCtx = null;   // one reusable canvas: allocating a full-size canvas per frame is costly in a live loop
  function imageData(src) {
    const sw = src.width || src.videoWidth, sh = src.height || src.videoHeight;
    if (!idCanvas) { idCanvas = document.createElement('canvas'); idCtx = idCanvas.getContext('2d', { willReadFrequently: true }); }
    if (idCanvas.width !== sw || idCanvas.height !== sh) { idCanvas.width = sw; idCanvas.height = sh; }
    idCtx.clearRect(0, 0, sw, sh);
    idCtx.drawImage(src, 0, 0);
    return idCtx.getImageData(0, 0, sw, sh);
  }
  function grayOf(d) {
    const g = new Float32Array(d.width * d.height), p = d.data;
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2];
    return g;
  }

  /* ---------- grid line detection ---------- */
  // pixel is part of a gap line if it differs from both neighbours k px away (lighter or darker)
  function lineMasks(g, W, H) {
    const mv = new Uint8Array(W * H), mh = new Uint8Array(W * H);
    for (const k of [4, 7]) {
      for (let y = k; y < H - k; y++) for (let x = k; x < W - k; x++) {
        const i = y * W + x, v = g[i];
        const l = g[i - k], r = g[i + k], u = g[i - k * W], dn = g[i + k * W];
        if (v - Math.max(l, r) > 6 || Math.min(l, r) - v > 9) mv[i] = 1;
        if (v - Math.max(u, dn) > 6 || Math.min(u, dn) - v > 9) mh[i] = 1;
      }
    }
    return { mv, mh };
  }
  function runProfile(m, W, H, vertical, x0, x1, y0, y1, minRun) {
    const out = new Float32Array(vertical ? W : H);
    if (vertical) {
      for (let x = x0; x < x1; x++) { let run = 0, s = 0;
        for (let y = y0; y <= y1; y++) { const on = y < y1 && m[y * W + x];
          if (on) run++; else { if (run >= minRun) s += run; run = 0; } }
        out[x] = s; }
    } else {
      for (let y = y0; y < y1; y++) { let run = 0, s = 0;
        for (let x = x0; x <= x1; x++) { const on = x < x1 && m[y * W + x];
          if (on) run++; else { if (run >= minRun) s += run; run = 0; } }
        out[y] = s; }
    }
    // merge thin double lines: smooth with 3px window
    const sm = new Float32Array(out.length);
    for (let i = 1; i < out.length - 1; i++) sm[i] = Math.max(out[i - 1], out[i], out[i + 1]);
    return sm;
  }
  function peaks(a, minFrac) {
    let mx = 0; for (const v of a) mx = Math.max(mx, v);
    const res = [];
    for (let i = 2; i < a.length - 2; i++) {
      if (a[i] < mx * minFrac || a[i] < 40) continue;
      if (a[i] >= a[i - 1] && a[i] >= a[i + 1] && a[i] >= a[i - 2] && a[i] >= a[i + 2]) {
        if (res.length && i - res[res.length - 1].i < 6) { if (a[i] > res[res.length - 1].v) res[res.length - 1] = { i, v: a[i] }; }
        else res.push({ i, v: a[i] });
      }
    }
    return res;
  }
  function pitchOf(ps) {
    const hist = new Float32Array(400);
    for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
      const d = ps[b].i - ps[a].i; if (d >= 35 && d < 380) hist[d] += Math.min(ps[a].v, ps[b].v);
    }
    let best = 0, bi = 0;
    for (let d = 35; d < 380; d++) { const s = hist[d - 1] + hist[d] + hist[d + 1]; if (s > best) { best = s; bi = d; } }
    // prefer fundamental: if half also strong use it
    const half = Math.round(bi / 2);
    if (half >= 35 && hist[half - 1] + hist[half] + hist[half + 1] > best * 0.5) bi = half;
    let sw = 0, sx = 0;
    for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
      const d = ps[b].i - ps[a].i; if (Math.abs(d - bi) <= 3) { sw += 1; sx += d; }
    }
    return sw ? sx / sw : bi;
  }
  function chains(ps, P) {
    const tol = Math.max(3, P * 0.04), used = new Set(), out = [];
    const sorted = ps.slice().sort((a, b) => a.i - b.i);
    for (const s of sorted) {
      if (used.has(s.i)) continue;
      const ch = [s.i]; used.add(s.i);
      let last = s.i, miss = 0;
      while (miss < 2) {
        const exp = last + P * (miss + 1);
        const n = sorted.find(p => !used.has(p.i) && Math.abs(p.i - exp) <= tol);
        if (n) { // fill skipped line positions
          for (let k = 1; k <= miss; k++) ch.push(Math.round(last + P * k));
          ch.push(n.i); used.add(n.i); last = n.i; miss = 0;
        } else miss++;
      }
      if (ch.length >= 2) out.push(ch);
    }
    return out;
  }

  /* ---------- panels & cells ---------- */
  function detectPanels(d) {
    const W = d.width, H = d.height, g = grayOf(d), { mv, mh } = lineMasks(g, W, H);
    const minRun = 22;
    const px = peaks(runProfile(mv, W, H, true, 0, W, 0, H, minRun), 0.25);
    const py = peaks(runProfile(mh, W, H, false, 0, W, 0, H, minRun), 0.25);
    const P = pitchOf(px.concat(py).sort((a, b) => a.i - b.i).length > 3 ? px : py);
    const panels = [];
    for (const cx of chains(px, P)) {
      const x0 = Math.max(0, Math.round(cx[0] - P)), x1 = Math.min(W, Math.round(cx[cx.length - 1] + P));
      // vertical extent: where the interior vertical lines are present (they cross every row, even packed ones)
      const vp = new Float32Array(H);
      for (let y = 0; y < H; y++) { let n = 0;
        for (const x of cx) { for (let dx = -2; dx <= 2; dx++) if (mv[y * W + x + dx]) { n++; break; } }
        vp[y] = n / cx.length; }
      const win = Math.round(P * 0.7), sm = new Float32Array(H);
      for (let y = 0; y < H; y++) { let m = 0; for (let t = Math.max(0, y - win); t <= Math.min(H - 1, y + win); t++) m = Math.max(m, vp[t]); sm[y] = m; }
      let best = [0, 0], st = -1;
      for (let y = 0; y <= H; y++) { const on = y < H && sm[y] >= 0.5;
        if (on && st < 0) st = y; if (!on && st >= 0) { if (y - st > best[1] - best[0]) best = [st, y]; st = -1; } }
      const ya = best[0] + win, yb = best[1] - win;   // undo the dilation
      if (yb - ya < P * 1.5) continue;
      // phase from horizontal lines inside the panel, if any
      const yp = peaks(runProfile(mh, W, H, false, x0, x1, 0, H, Math.min(minRun, (x1 - x0) / 4)), 0.15)
        .filter(p => p.i > ya - P * 0.5 && p.i < yb + P * 0.5);
      let y0 = ya;
      if (yp.length) { let bestS = -1, ph = ya;
        for (const cand of yp) { let s = 0; for (const p of yp) { const k = (p.i - cand.i) / P; if (Math.abs(k - Math.round(k)) * P < 4) s += p.v; } if (s > bestS) { bestS = s; ph = cand.i; } }
        y0 = ph - Math.round((ph - ya) / P) * P; }
      const rows = Math.max(1, Math.round((yb - y0) / P)), cols = Math.round((x1 - x0) / P);
      const ys = []; for (let k = 0; k <= rows; k++) { let v = y0 + k * P; const n = yp.find(p => Math.abs(p.i - v) < 4); ys.push(Math.round(n ? n.i : v)); }
      ys[0] = Math.max(0, ys[0]); ys[rows] = Math.min(H - 1, ys[rows]);
      if (cols >= 3 && rows >= 2) panels.push({ x0, y0: ys[0], cols, rows, P, xs: [x0, ...cx, x1], ys });
    }
    return { panels, g, mv, mh, W, H, P, d };
  }
  function cellRect(pn, c, r, w = 1, h = 1) {
    const x0 = pn.xs[c], y0 = pn.ys[r];
    const x1 = pn.xs[c + w] ?? (x0 + pn.P * w), y1 = pn.ys[r + h] ?? (y0 + pn.P * h);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function stats(d, rc, inset) {
    const p = d.data, W = d.width;
    const ix = Math.round(rc.x + rc.w * inset), iy = Math.round(rc.y + rc.h * inset);
    const iw = Math.round(rc.w * (1 - 2 * inset)), ih = Math.round(rc.h * (1 - 2 * inset));
    let n = 0, sg = 0, sg2 = 0, ss = 0;
    for (let y = iy; y < iy + ih; y += 2) for (let x = ix; x < ix + iw; x += 2) {
      const j = (y * W + x) * 4, r = p[j], gg = p[j + 1], b = p[j + 2];
      const v = 0.299 * r + 0.587 * gg + 0.114 * b, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      n++; sg += v; sg2 += v * v; ss += mx ? (mx - mn) / mx : 0;
    }
    const m = sg / n; return { mean: m, std: Math.sqrt(Math.max(0, sg2 / n - m * m)), sat: ss / n };
  }
  // is there a tile separation on the boundary? returns {sep, valid}
  // separate tiles: thin gap line (lighter/darker 2-3px) or a brightness step (each tile has its own gradient)
  // same tile: background continues smoothly across the boundary
  function boundary(det, pn, c, r, horiz) {
    const { g, W, d } = det, p = d.data;
    const at = (x, y) => g[y * W + x];
    const cdist = (x1, y1, x2, y2) => { const a = (y1 * W + x1) * 4, b = (y2 * W + x2) * 4;
      return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]); };
    const k = Math.max(5, Math.round(pn.P * 0.05)), k2 = k + Math.max(3, Math.round(pn.P * 0.03));
    let sep = 0, same = 0, n = 0, steps = 0; const devs = [];
    const test = (A1, A2, B1, B2, line, step) => {
      // A1,A2 = two samples on side A (near, far); B1,B2 on side B; line = max deviation inside gap; step = colour distance A↔B
      if (Math.abs(A1 - A2) > 5 || Math.abs(B1 - B2) > 5) return;   // not plain background (icon)
      const dev = Math.abs(line - (A1 + B1) / 2);
      n++; devs.push(dev); if (step > 16) steps++;
      if (dev > 5 || step > 16) sep++; else same++;
    };
    if (horiz) { // vertical boundary line at x between (c,r) and (c+1,r)
      const x = pn.xs[c + 1], y0 = pn.ys[r], y1 = pn.ys[r + 1];
      for (let y = Math.round(y0 + (y1 - y0) * .08); y < y0 + (y1 - y0) * .92; y += 2) {
        let line = at(x, y); for (let dx = -3; dx <= 3; dx++) { const v = at(x + dx, y); if (Math.abs(v - (at(x - k, y) + at(x + k, y)) / 2) > Math.abs(line - (at(x - k, y) + at(x + k, y)) / 2)) line = v; }
        test(at(x - k, y), at(x - k2, y), at(x + k, y), at(x + k2, y), line, cdist(x - k, y, x + k, y));
      }
    } else {
      const y = pn.ys[r + 1], x0 = pn.xs[c], x1 = pn.xs[c + 1];
      for (let x = Math.round(x0 + (x1 - x0) * .08); x < x0 + (x1 - x0) * .92; x += 2) {
        let line = at(x, y); for (let dy = -3; dy <= 3; dy++) { const v = at(x, y + dy); if (Math.abs(v - (at(x, y - k) + at(x, y + k)) / 2) > Math.abs(line - (at(x, y - k) + at(x, y + k)) / 2)) line = v; }
        test(at(x, y - k), at(x, y - k2), at(x, y + k), at(x, y + k2), line, cdist(x, y - k, x, y + k));
      }
    }
    devs.sort((a, b) => a - b);
    return { sep, same, n, dev: n ? devs[n >> 1] : 0, steps };
  }
  const isSep = b => b.n < 3 ? false : (b.sep / b.n > 0.4 || b.dev > 3 || b.steps / b.n > 0.3);
  // An empty slot is a plain (often semi-transparent) tile with only a faint X: almost no fine detail outside the X lines.
  // Any real item, even the flat inside of a big one, has far more edge energy, whatever the scene behind the panel looks like.
  function plainSlot(d, rc) {
    const N = 24, p = d.data, W = d.width, inset = 0.14;
    const ix = rc.x + rc.w * inset, iy = rc.y + rc.h * inset, iw = rc.w * (1 - 2 * inset), ih = rc.h * (1 - 2 * inset);
    if (iw < N || ih < N) return false;
    const L = new Float32Array(N * N);
    for (let by = 0; by < N; by++) for (let bx = 0; bx < N; bx++) {
      const x0 = Math.floor(ix + iw * bx / N), x1 = Math.max(x0 + 1, Math.floor(ix + iw * (bx + 1) / N));
      const y0 = Math.floor(iy + ih * by / N), y1 = Math.max(y0 + 1, Math.floor(iy + ih * (by + 1) / N));
      let sum = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * W + x) * 4; sum += 0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2]; n++; }
      L[by * N + bx] = sum / n;
    }
    let sum = 0, n = 0;
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      if (Math.abs(x - y) <= 3 || Math.abs(x + y - (N - 1)) <= 3) continue;   // the faint X
      if (x < 9 && y < 8) continue;                                           // badge / label corner
      const i = y * N + x; sum += Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - N] - L[i + N]); n++;
    }
    return sum / n < 2.5;
  }
  function itemsOf(d, det, pn) {
    const occ = [];
    for (let r = 0; r < pn.rows; r++) { occ.push([]); for (let c = 0; c < pn.cols; c++) {
      const rc = cellRect(pn, c, r), st = stats(d, rc, 0.14);
      let full = st.std > 13 || st.sat > 0.22;
      if (full && plainSlot(d, rc)) full = false;
      if (full) { // ignore cursor / tooltip specks on an empty grey slot
        const bg = bgColor(d, rc), mx = Math.max(...bg), mn = Math.min(...bg);
        const greySlot = mx < 85 && (mx - mn) < 14;
        if (greySlot && fgFrac(d, rc, bg) < 0.07) full = false;
      }
      occ[r][c] = { st, full };
    } }
    const id = (c, r) => r * pn.cols + c, par = [...Array(pn.cols * pn.rows).keys()];
    const find = a => par[a] === a ? a : (par[a] = find(par[a]));
    const join = (a, b) => { par[find(a)] = find(b); };
    for (let r = 0; r < pn.rows; r++) for (let c = 0; c < pn.cols; c++) {
      if (!occ[r][c].full) continue;
      if (c + 1 < pn.cols && occ[r][c + 1].full && !isSep(boundary(det, pn, c, r, true))) join(id(c, r), id(c + 1, r));
      if (r + 1 < pn.rows && occ[r + 1][c].full && !isSep(boundary(det, pn, c, r, false))) join(id(c, r), id(c, r + 1));
    }
    const groups = new Map();
    for (let r = 0; r < pn.rows; r++) for (let c = 0; c < pn.cols; c++) if (occ[r][c].full) {
      const k = find(id(c, r)); (groups.get(k) || groups.set(k, []).get(k)).push([c, r]); }
    const items = [];
    for (const cells of groups.values()) {
      const cs = cells.map(a => a[0]), rs = cells.map(a => a[1]);
      const c0 = Math.min(...cs), r0 = Math.min(...rs), w = Math.max(...cs) - c0 + 1, h = Math.max(...rs) - r0 + 1;
      if (w * h === cells.length && w <= 3 && h <= 3) items.push({ c: c0, r: r0, w, h });
      else cells.forEach(([c, r]) => items.push({ c, r, w: 1, h: 1 }));
    }
    return items;
  }

  // fraction of foreground pixels; with white=true only counts foreground that is NOT near-white (cursor is white)
  function fgFrac(d, rc, bg, white = false) {
    const p = d.data, W = d.width; let n = 0, f = 0;
    for (let y = Math.round(rc.y + rc.h * .12); y < rc.y + rc.h * .88; y += 2)
      for (let x = Math.round(rc.x + rc.w * .12); x < rc.x + rc.w * .88; x += 2) {
        const j = (y * W + x) * 4; n++;
        if (Math.abs(p[j] - bg[0]) + Math.abs(p[j + 1] - bg[1]) + Math.abs(p[j + 2] - bg[2]) <= 40) continue;
        if (white && p[j] > 170 && p[j + 1] > 170 && p[j + 2] > 170) continue;
        if (white && p[j] < 30 && p[j + 1] < 30 && p[j + 2] < 30) continue;   // cursor outline
        f++; }
    return n ? f / n : 0;
  }

  /* ---------- rarity from tile background ---------- */
  function bgColor(d, rc) {
    const p = d.data, W = d.width, cols = [];
    const strips = [[0.05, 0.10, 0.15, 0.85], [0.90, 0.95, 0.15, 0.6], [0.2, 0.8, 0.05, 0.09]];
    for (const [ax, bx, ay, by] of strips)
      for (let y = Math.round(rc.y + rc.h * ay); y < rc.y + rc.h * by; y += 2)
        for (let x = Math.round(rc.x + rc.w * ax); x < rc.x + rc.w * bx; x += 2) { const j = (y * W + x) * 4; cols.push([p[j], p[j + 1], p[j + 2]]); }
    const med = k => { const a = cols.map(c => c[k]).sort((u, v) => u - v); return a[a.length >> 1]; };
    return [med(0), med(1), med(2)];
  }
  function rarityOf(rgb) {
    const [r, g, b] = rgb.map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx ? (mx - mn) / mx : 0;
    if (s < 0.16) return 1;
    let h; const dd = mx - mn;
    if (mx === r) h = 60 * (((g - b) / dd) % 6); else if (mx === g) h = 60 * ((b - r) / dd + 2); else h = 60 * ((r - g) / dd + 4);
    if (h < 0) h += 360;
    if (h >= 75 && h < 165) return 2; if (h >= 165 && h < 235) return 3; if (h >= 235 && h < 335) return 4;
    if (h >= 30 && h < 75) return 5; return 6;
  }

  /* ---------- references ---------- */
  async function loadRefs(items) {
    if (ITEMS !== items) matchCache.clear();
    ITEMS = items;
    if (refs) return refs;
    if (!refsPromise) refsPromise = buildRefs(items).catch(e => { refsPromise = null; throw e; });
    return refsPromise;
  }
  async function buildRefs(items) {
    const loaded = [];
    const icons = window.SCAN_ICONS || {};
    const load = src => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    for (const [id, src] of Object.entries(icons)) {
      const it = items[id]; if (!it) continue;
      const im = await load(src); if (!im) continue;
      const [w, h] = it.c || [1, 1], TW = w * S, TH = h * S;
      const variants = SCALES.map(sc => {
        c.width = TW; c.height = TH; x.clearRect(0, 0, TW, TH);
        const k = Math.min(sc, TW / im.width, TH / im.height);
        const dw = im.width * k, dh = im.height * k;
        x.drawImage(im, (TW - dw) / 2, (TH - dh) / 2, dw, dh);
        return x.getImageData(0, 0, TW, TH).data;
      });
      loaded.push({ id, w, h, r: it.r || 1, v: variants, im });
    }
    // Concurrent scans must await the complete set, never a partially decoded array.
    refs = loaded;
    return refs;
  }
  function crop(src, rc, TW, TH) {
    const c = document.createElement('canvas'); c.width = TW; c.height = TH;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, rc.x, rc.y, rc.w, rc.h, 0, 0, TW, TH);
    return x.getImageData(0, 0, TW, TH).data;
  }
  function bgRows(q, TW, TH) { // per-row background estimate from left/right edge strips
    const rows = new Float32Array(TH * 3);
    for (let y = 0; y < TH; y++) { let s = [0, 0, 0], n = 0;
      for (const x of [1, 2, 3, TW - 4, TW - 3]) { const j = (y * TW + x) * 4; s[0] += q[j]; s[1] += q[j + 1]; s[2] += q[j + 2]; n++; }
      rows[y * 3] = s[0] / n; rows[y * 3 + 1] = s[1] / n; rows[y * 3 + 2] = s[2] / n; }
    return rows;
  }
  function fgMask(q, bg, TW, TH) {
    const m = new Uint8Array(TW * TH);
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const j = (y * TW + x) * 4;
      if (Math.abs(q[j] - bg[y * 3]) + Math.abs(q[j + 1] - bg[y * 3 + 1]) + Math.abs(q[j + 2] - bg[y * 3 + 2]) > 30) m[y * TW + x] = 1; }
    return m;
  }
  // compare only where the query or the reference has icon pixels (plain background would dominate small icons)
  function score(q, bg, fg, ref, TW, TH) {
    let sum = 0, n = 0, fa = 0, ra = 0, ix = 0;
    for (let y = 0; y < TH; y++) {
      // Same excluded corners, calculated once per row rather than for every pixel.
      const first = y / TH > 0.75 ? Math.ceil(TW * 0.25) : 0;
      const end = y / TH > 0.7 ? Math.floor(TW * 0.5) + 1 : TW;
      for (let x = first; x < end; x++) {
        const i = y * TW + x, j = i * 4, a = ref[j + 3] / 255;
        if (fg[i]) fa++; if (a > 0.5) ra++; if (fg[i] && a > 0.5) ix++;
        if (a < 0.25 && !fg[i]) continue;
        for (let k = 0; k < 3; k++) sum += Math.abs(ref[j + k] * a + bg[y * 3 + k] * (1 - a) - q[j + k]);
        n += 3;
      }
    }
    // colour error over icon pixels + penalty when icon footprint sizes disagree (+ shape overlap)
    return sum / Math.max(n, TW * TH * 0.45) + W_.A * Math.abs(fa - ra) / (TW * TH) + W_.K * (1 - ix / Math.max(1, fa + ra - ix));
  }
  // colour histogram of icon pixels: 12 hue bins + 4 grey levels
  function hist(px, mask, TW, TH, useAlpha) {
    const h = new Float32Array(16); let n = 0;
    for (let i = 0; i < TW * TH; i++) {
      const j = i * 4; if (useAlpha ? px[j + 3] < 128 : !mask[i]) continue;
      const r = px[j] / 255, g = px[j + 1] / 255, b = px[j + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx ? (mx - mn) / mx : 0;
      if (s < 0.22 || mx < 0.12) h[12 + Math.min(3, Math.floor(mx * 4))]++;
      else { let hu; const dd = mx - mn; if (mx === r) hu = ((g - b) / dd + 6) % 6; else if (mx === g) hu = (b - r) / dd + 2; else hu = (r - g) / dd + 4; h[Math.floor(hu * 2) % 12]++; }
      n++;
    }
    if (n) for (let k = 0; k < 16; k++) h[k] /= n;
    return h;
  }
  const hdist = (a, b) => { let s = 0; for (let k = 0; k < 16; k++) s += Math.abs(a[k] - b[k]); return s; };
  const blur2 = (px, TW, TH) => { // 2x2 box average → tolerant to 1-2 px misalignment
    const o = new Float32Array((TW >> 1) * (TH >> 1) * 4);
    for (let y = 0; y < TH >> 1; y++) for (let x = 0; x < TW >> 1; x++) for (let k = 0; k < 4; k++) {
      const a = ((2 * y) * TW + 2 * x) * 4 + k; o[(y * (TW >> 1) + x) * 4 + k] = (px[a] + px[a + 4] + px[a + TW * 4] + px[a + TW * 4 + 4]) / 4; }
    return o; };
  let stage2Canvas;
  function prepareRefine(q, bg, fg, TW, TH) {
    const qb = blur2(q, TW, TH), bw = TW >> 1, bh = TH >> 1;
    const bgb = new Float32Array(bh * 3); for (let y = 0; y < bh; y++) for (let k = 0; k < 3; k++) bgb[y * 3 + k] = (bg[(2 * y) * 3 + k] + bg[(2 * y + 1) * 3 + k]) / 2;
    const fgb = new Uint8Array(bw * bh); for (let y = 0; y < bh; y++) for (let xx = 0; xx < bw; xx++) fgb[y * bw + xx] = fg[(2 * y) * TW + 2 * xx] | fg[(2 * y) * TW + 2 * xx + 1] | fg[(2 * y + 1) * TW + 2 * xx] | fg[(2 * y + 1) * TW + 2 * xx + 1];
    return { qb, bw, bh, bgb, fgb };
  }
  function refine(prepared, rf, TW, TH, qh) {
    const { qb, bw, bh, bgb, fgb } = prepared;
    let best = 1e9, bestPx = null;
    const cache = rf.jit || (rf.jit = new Map());
    for (const sc of [0.85, 0.95, 1.05, 1.15]) {
      for (const dx of [-3, 0, 3]) for (const dy of [-3, 0, 3]) {
        const key = sc + '|' + dx + '|' + dy;
        let ent = cache.get(key);
        if (!ent) {   // render once per reference, reuse for every later cell (lazy, 8-bit to keep memory small)
          const c = stage2Canvas || (stage2Canvas = document.createElement('canvas')), x = c.getContext('2d', { willReadFrequently: true });
          if (c.width !== TW) c.width = TW; if (c.height !== TH) c.height = TH;
          const k = Math.min(sc, TW / rf.im.width, TH / rf.im.height), dw = rf.im.width * k, dh = rf.im.height * k;
          x.clearRect(0, 0, TW, TH); x.drawImage(rf.im, (TW - dw) / 2 + dx, (TH - dh) / 2 + dy, dw, dh);
          const px = x.getImageData(0, 0, TW, TH).data, rb = blur2(px, TW, TH), r8 = new Uint8ClampedArray(rb.length);
          for (let i = 0; i < rb.length; i++) r8[i] = rb[i];
          ent = { px: Uint8ClampedArray.from(px), rb: r8 }; cache.set(key, ent);
        }
        const rb = ent.rb, px = ent.px;
        let sum = 0, n = 0, fa = 0, ra = 0, ix = 0;
        for (let y = 0; y < bh; y++) {
          const first = y / bh > 0.75 ? Math.ceil(bw * 0.25) : 0;
          const end = y / bh > 0.7 ? Math.floor(bw * 0.5) + 1 : bw;
          for (let xx = first; xx < end; xx++) {
          const i = y * bw + xx, j = i * 4, a = rb[j + 3] / 255; if (fgb[i]) fa++; if (a > 0.5) ra++; if (fgb[i] && a > 0.5) ix++;
          if (a < 0.25 && !fgb[i]) continue;
          for (let ch = 0; ch < 3; ch++) sum += Math.abs(rb[j + ch] + bgb[y * 3 + ch] * (1 - a) - qb[j + ch]);
          n += 3;
          }
        }
        const s = sum / Math.max(n, bw * bh * 0.45) + W_.A * Math.abs(fa - ra) / (bw * bh) + W_.K * (1 - ix / Math.max(1, fa + ra - ix));
        if (s < best) { best = s; bestPx = px; }
      }
    }
    return best + W_.H * hdist(qh, hist(bestPx, null, TW, TH, true));
  }
  function matchItem(src, rc, w, h, rar) {
    const TW = w * S, TH = h * S;
    const q = crop(src, rc, TW, TH);
    let hash = 2166136261;
    for (let i = 0; i < q.length; i++) hash = Math.imul(hash ^ q[i], 16777619);
    const key = w + 'x' + h + '|' + rar + '|' + (hash >>> 0), cached = matchCache.get(key);
    if (cached && cached.q.length === q.length) {
      let same = true;
      for (let i = 0; i < q.length; i++) if (cached.q[i] !== q[i]) { same = false; break; }
      if (same) {
        // A hash is only an index: every byte must agree before reusing a result.
        matchCache.delete(key); matchCache.set(key, cached);
        return cached.top;
      }
    }
    const bg = bgRows(q, TW, TH), fg = fgMask(q, bg, TW, TH);
    const rarPen = rf => rf.r === rar ? 0 : (rar === 1 || rf.r === 1 ? 6 : 10);
    const res = [];
    for (const rf of refs) {
      if (rf.w !== w || rf.h !== h) continue;
      let best = 1e9; for (const v of rf.v) best = Math.min(best, score(q, bg, fg, v, TW, TH));
      res.push({ rf, s: best + rarPen(rf) });
    }
    res.sort((a, b) => a.s - b.s);
    // stage 2: re-check the best candidates with position/scale jitter + colour histogram
    const qh = hist(q, fg, TW, TH, false), prepared = prepareRefine(q, bg, fg, TW, TH);
    const clear = res.length > 1 && res[1].s - res[0].s > 12, top = res.slice(0, clear ? 6 : 25).map(c => ({ id: c.rf.id, s: (refine(prepared, c.rf, TW, TH, qh) + rarPen(c.rf) + c.s) / 2, s1: c.s }));
    top.sort((a, b) => a.s - b.s);
    const result = top.slice(0, 5);
    matchCache.set(key, { q, top: result });
    if (matchCache.size > MATCH_CACHE_LIMIT) matchCache.delete(matchCache.keys().next().value);
    return result;
  }

  /* ---------- main ---------- */
  function occupancy(d, pn) {
    const occ = [];
    for (let r = 0; r < pn.rows; r++) { occ.push([]); for (let c = 0; c < pn.cols; c++) {
      const rc = cellRect(pn, c, r), st = stats(d, rc, 0.14);
      let full = st.std > 13 || st.sat > 0.15;
      if (full && plainSlot(d, rc)) full = false;   // empty slot over a bright / colourful scene
      if (full) { const bg = bgColor(d, rc), mx = Math.max(...bg), mn = Math.min(...bg);
        // empty grey slot with only a white mouse cursor on it
        if (mx < 85 && (mx - mn) < 14 && fgFrac(d, rc, bg, true) < 0.015 && fgFrac(d, rc, bg) < 0.12) full = false; }
      occ[r][c] = full;
    } }
    return occ;
  }
  function evalFoot(src, d, pn, c, r, w, h) {
    const rc = cellRect(pn, c, r, w, h), pad = Math.round(pn.P * 0.03);
    const inner = { x: rc.x + pad, y: rc.y + pad, w: rc.w - 2 * pad, h: rc.h - 2 * pad };
    const rar = rarityOf(bgColor(d, inner));
    const top = matchItem(src, inner, w, h, rar);
    if (!top.length) return null;
    const best = top[0], second = top.find(t => ITEMS[t.id]?.n !== ITEMS[best.id]?.n);
    return { c, r, w, h, rect: rc, rarity: rar, id: best.id, score: best.s, margin: second ? second.s - best.s : 99, alts: top.map(t => t.id) };
  }
  // opts.layout : { W, H, P, panels } returned by an earlier analyze() of the same-size frame → skips the (slow) grid detection
  // opts.only   : array of panel indexes to analyze (others are skipped) → used by the live scanner for changed panels only
  async function analyze(src, items, opts = {}) {
    await loadRefs(items);
    const d = imageData(src);
    const lay = opts.layout;
    const det = (lay && lay.W === d.width && lay.H === d.height && lay.panels && lay.panels.length)
      ? { panels: lay.panels, g: grayOf(d), mv: null, mh: null, W: d.width, H: d.height, P: lay.P, d }   // boundary() only needs g, W, d
      : detectPanels(d);
    const only = opts.only ? new Set(opts.only) : null;
    const sizes = [...new Set(refs.map(r => r.w + 'x' + r.h))].map(s => s.split('x').map(Number)).filter(([w, h]) => w <= 3 && h <= 3);
    const out = [];
    det.panels.forEach((pn, pi) => {
      if (only && !only.has(pi)) return;
      const occ = occupancy(d, pn);
      // strong evidence of a tile edge between two cells → never inside one item
      const hard = new Map();
      const hardSep = (c, r, horiz) => { const k = `${c},${r},${horiz}`; if (!hard.has(k)) { const b = boundary(det, pn, c, r, horiz);
        hard.set(k, b.n >= 6 && (b.sep / b.n > 0.85 || b.steps / b.n > 0.75)); } return hard.get(k); };
      const cands = [];
      for (let r = 0; r < pn.rows; r++) for (let c = 0; c < pn.cols; c++) {
        if (!occ[r][c]) continue;
        for (const [w, h] of sizes) {
          if (c + w > pn.cols || r + h > pn.rows) continue;
          let ok = true;
          for (let y = r; y < r + h && ok; y++) for (let x = c; x < c + w && ok; x++) {
            if (!occ[y][x]) ok = false;
            else if (x + 1 < c + w && hardSep(x, y, true)) ok = false;
            else if (y + 1 < r + h && hardSep(x, y, false)) ok = false;
          }
          if (!ok) continue;
          const m = evalFoot(src, d, pn, c, r, w, h); if (m) cands.push(m);
        }
      }
      // greedy: best-matching footprint first, cells used once
      // cost per cell with a fixed per-item cost, so one good big match beats several mediocre fragments
      const LAMBDA = 15, cost = m => m.score + LAMBDA / (m.w * m.h);
      cands.sort((a, b) => cost(a) - cost(b));
      const used = new Set();
      for (const m of cands) {
        let free = true;
        for (let y = m.r; y < m.r + m.h && free; y++) for (let x = m.c; x < m.c + m.w; x++) if (used.has(x + ',' + y)) { free = false; break; }
        if (!free) continue;
        for (let y = m.r; y < m.r + m.h; y++) for (let x = m.c; x < m.c + m.w; x++) used.add(x + ',' + y);
        out.push({ panel: pi, ...m });
      }
    });
    return { W: d.width, H: d.height, P: det.P, panels: det.panels, items: out,
             layout: { W: d.width, H: d.height, P: det.P, panels: det.panels } };
  }
  async function debugCell(src, items, c, r, w = 1, h = 1, pi = 0, ids = []) {
    await loadRefs(items);
    const d = imageData(src), det = detectPanels(d), pn = det.panels[pi];
    const rc = cellRect(pn, c, r, w, h), pad = Math.round(pn.P * 0.03);
    const inner = { x: rc.x + pad, y: rc.y + pad, w: rc.w - 2 * pad, h: rc.h - 2 * pad };
    const TW = w * S, TH = h * S, q = crop(src, inner, TW, TH), bg = bgRows(q, TW, TH), fg = fgMask(q, bg, TW, TH);
    let fgn = 0; for (const v of fg) fgn += v;
    const all = refs.filter(rf => rf.w === w && rf.h === h).map(rf => {
      const per = rf.v.map(v => score(q, bg, fg, v, TW, TH).toFixed(1));
      let ra = 0; for (let i = 3; i < rf.v[1].length; i += 4) if (rf.v[1][i] > 127) ra++;
      return { id: rf.id, per, min: Math.min(...per.map(Number)), ra };
    }).sort((a, b) => a.min - b.min);
    return { fgFrac: (fgn / (TW * TH)).toFixed(2), rar: rarityOf(bgColor(d, inner)), top: all.slice(0, 5), want: all.filter(a => ids.includes(a.id)) };
  }
  return { analyze, detectPanels: d => detectPanels(d), imageData, debugCell };
})();
