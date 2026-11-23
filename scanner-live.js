/* ROB RUN live scanner — captures a window/screen, scans it continuously and shows the result in a popup window.
 * Needs scanner.js (RRScan) and window.SCAN_ICONS to be loaded first.
 *
 *   button.onclick = () => RRLive.start(ITEMS, { fps: 5, onResult: r => console.log(r.items) });
 *   RRLive.stop();
 *
 * start() must be called from a click handler (popup + screen capture both need a user gesture).
 */
window.RRLive = (function () {
  const SG = 48;                                   // panel signature size (SG x SG gray samples)
  const OPT = {
    fps: 5,             // max loop rate
    layoutMs: 1500,     // how often the grid is re-checked (cheap vs. a full scan); 700 ms while no panel is found
    changeThresh: 3,    // mean gray diff (0-255) of a panel vs. its last scan → "something changed"
    bigThresh: 22,      // diff this large → popup probably moved/opened/closed → re-detect the grid now
    maxW: 1920,         // frames wider than this are scaled down before scanning
    maxWait: 1500,      // a panel that keeps animating is still re-scanned after this many ms
    lowMargin: 5,       // best-vs-second candidate gap below this is flagged "?" (tune for your data)
    popup: { width: 460, height: 760 },
    selection: null,    // optional preset [{cx,cy,w,h}] (fractions of the frame) of the only panels to scan; null → use the saved choice
    storageKey: 'rr-live-sel',
    onResult: null, onStatus: null, onStop: null,
  };
  const RAR = { 1: '#b0b0b0', 2: '#4cd964', 3: '#4aa3ff', 4: '#b36bff', 5: '#ffd23f', 6: '#ff7a45' };
  let st = null;

  const sigCv = document.createElement('canvas'); sigCv.width = sigCv.height = SG;
  const sigCx = sigCv.getContext('2d', { willReadFrequently: true }); sigCx.imageSmoothingQuality = 'high';

  /* ---------- change detection ---------- */
  function panelSig(cv, pn) {
    const x = pn.xs[0], y = pn.ys[0], w = pn.xs[pn.xs.length - 1] - x, h = pn.ys[pn.rows] - y;
    sigCx.clearRect(0, 0, SG, SG);
    sigCx.drawImage(cv, x, y, Math.max(1, w), Math.max(1, h), 0, 0, SG, SG);   // the browser averages the area for us (robust to video noise)
    const p = sigCx.getImageData(0, 0, SG, SG).data, g = new Float32Array(SG * SG);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2];
    return g;
  }
  function sigDiff(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }
  const sameGeo = (a, b) => a.cols === b.cols && a.rows === b.rows && Math.abs(a.xs[0] - b.xs[0]) <= 3 &&
    Math.abs(a.ys[0] - b.ys[0]) <= 3 && Math.abs(a.P - b.P) <= 1.5;

  /* ---------- panel selection: scan only the panels the user picked (e.g. own bag, not loot / hotbar) ---------- */
  // a choice is stored as the panel's centre + size relative to the frame, so it survives window resizes and restarts
  const normRect = (pn, W, H) => {
    const x0 = pn.xs[0], x1 = pn.xs[pn.xs.length - 1], y0 = pn.ys[0], y1 = pn.ys[pn.rows];
    return { cx: (x0 + x1) / 2 / W, cy: (y0 + y1) / 2 / H, w: (x1 - x0) / W, h: (y1 - y0) / H };
  };
  const inSel = (r, pn, W, H) => { const n = normRect(pn, W, H); return Math.abs(n.cx - r.cx) <= r.w * 0.6 && Math.abs(n.cy - r.cy) <= r.h * 0.6; };
  const wanted = (s, pn, W, H) => !s.sel.length || s.sel.some(r => inSel(r, pn, W, H));   // nothing chosen → scan every panel
  function loadSel(o) {
    let a = o.selection;
    if (!a) { try { a = JSON.parse(localStorage.getItem(o.storageKey) || '[]'); } catch (_) { a = []; } }
    return (Array.isArray(a) ? a : []).filter(r => r && [r.cx, r.cy, r.w, r.h].every(Number.isFinite));
  }
  function saveSel(s) { try { localStorage.setItem(s.o.storageKey, JSON.stringify(s.sel)); } catch (_) {} }
  function refilter(s) { adoptLayout(s, (s.detected || []).filter(p => wanted(s, p, s.cv.width, s.cv.height)), s.P); s.forceEmit = true; s.nextLayoutAt = 0; }
  function togglePanel(s, pn) {
    const W = s.cv.width, H = s.cv.height, hit = s.sel.findIndex(r => inSel(r, pn, W, H));
    if (hit >= 0) s.sel.splice(hit, 1); else s.sel.push(normRect(pn, W, H));
    saveSel(s); refilter(s);
  }

  /* ---------- popup UI ---------- */
  function openPopup(o) {
    const w = o.popup.width, h = o.popup.height;
    const win = window.open('', 'rr-live-scan', `popup=yes,width=${w},height=${h},left=${Math.max(0, screen.availWidth - w - 20)},top=40`);
    if (!win) throw new Error('เบราว์เซอร์บล็อกหน้า popup — กรุณาอนุญาต popup สำหรับหน้านี้แล้วลองใหม่');
    const doc = win.document;
    doc.open(); doc.write('<!doctype html><html><head><meta charset="utf-8"><title>ROB RUN · Live Scan</title></head><body></body></html>'); doc.close();
    doc.body.innerHTML = `<style>
      html,body{margin:0;background:#14161a;color:#e8e8e8;font:13px system-ui,sans-serif}
      #bar{display:flex;gap:6px;align-items:center;padding:8px;background:#1d2026;position:sticky;top:0;z-index:2}
      #stat{flex:1;opacity:.75;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      button{background:#2c313a;color:#e8e8e8;border:0;border-radius:4px;padding:4px 9px;cursor:pointer}
      button:hover{background:#3a414d}
      #wrap{padding:8px 8px 0}#pv{width:100%;display:block;border-radius:4px;background:#000;cursor:pointer}
      #hintbar{display:flex;gap:8px;align-items:center;padding:6px 8px 0}#hint{flex:1;font-size:12px;opacity:.75}
      #list{padding:6px 8px 12px}
      .row{display:flex;gap:8px;align-items:center;padding:3px 0;border-bottom:1px solid #23272e}
      .dot{width:9px;height:9px;border-radius:50%;flex:none}.nm{flex:1}.q{color:#ff7a7a;font-weight:700}.ct{opacity:.8}
    </style>
    <div id="bar"><span id="stat">กำลังเริ่ม…</span><button id="rescan">สแกนใหม่</button><button id="pause">หยุดชั่วคราว</button><button id="stop">ปิด</button></div>
    <div id="wrap"><canvas id="pv" width="440" height="248"></canvas></div>
    <div id="hintbar"><span id="hint"></span><button id="clearsel">สแกนทุก panel</button></div><div id="list"></div>
    <video id="vid" muted playsinline style="position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none"></video>`;
    const $ = id => doc.getElementById(id);
    return { win, doc, stat: $('stat'), pv: $('pv'), pcx: $('pv').getContext('2d'), wrap: $('wrap'), list: $('list'),
             hint: $('hint'), clearsel: $('clearsel'), vid: $('vid'), rescan: $('rescan'), pause: $('pause'), stop: $('stop') };
  }
  function status(s, text) { s.ui.stat.textContent = text; if (s.o.onStatus) s.o.onStatus(text); }

  function render(s, withList) {
    const u = s.ui, last = s.last; if (!u || !last) return;
    const cw = u.wrap.clientWidth - 16 || 440, ph = Math.max(1, Math.round(last.H * cw / last.W)), k = cw / last.W, c = u.pcx;
    if (u.pv.width !== cw) u.pv.width = cw; if (u.pv.height !== ph) u.pv.height = ph;
    c.drawImage(s.cv, 0, 0, cw, ph);
    // every detected panel is outlined: solid = scanned, dashed grey = ignored (click a panel to choose it)
    for (const pn of last.detected) {
      const on = wanted(s, pn, last.W, last.H);
      c.lineWidth = on ? 1.5 : 1; c.strokeStyle = on ? 'rgba(255,255,255,.7)' : 'rgba(150,150,150,.8)'; c.setLineDash(on ? [] : [5, 4]);
      c.strokeRect(pn.xs[0] * k, pn.ys[0] * k, (pn.xs[pn.xs.length - 1] - pn.xs[0]) * k, (pn.ys[pn.rows] - pn.ys[0]) * k);
    }
    c.setLineDash([]);
    u.hint.textContent = s.sel.length ? `สแกนเฉพาะ panel ที่เลือก (${s.sel.length}) · คลิกซ้ำเพื่อยกเลิก` : 'คลิกที่ panel ในภาพเพื่อเลือกสแกนเฉพาะ panel นั้น (ตอนนี้สแกนทุก panel)';
    c.lineWidth = 2;
    for (const m of last.items) {
      c.strokeStyle = m.margin < s.o.lowMargin ? '#ff4d4d' : (RAR[m.rarity] || '#fff');
      c.strokeRect(m.rect.x * k + 1, m.rect.y * k + 1, m.rect.w * k - 2, m.rect.h * k - 2);
    }
    if (!withList) return;
    const agg = new Map();
    for (const m of last.items) {
      const it = s.items[m.id] || {}, name = it.n || m.id;
      let a = agg.get(name); if (!a) agg.set(name, a = { name, n: 0, low: 0, r: m.rarity });
      a.n++; if (m.margin < s.o.lowMargin) a.low++;
    }
    const doc = u.doc; u.list.textContent = '';
    for (const a of [...agg.values()].sort((x, y) => y.n - x.n || x.name.localeCompare(y.name))) {
      const row = doc.createElement('div'); row.className = 'row';
      const dot = doc.createElement('span'); dot.className = 'dot'; dot.style.background = RAR[a.r] || '#fff';
      const nm = doc.createElement('span'); nm.className = 'nm'; nm.textContent = a.name;
      const ct = doc.createElement('span'); ct.className = 'ct'; ct.textContent = '×' + a.n;
      row.append(dot, nm, ct);
      if (a.low) { const q = doc.createElement('span'); q.className = 'q'; q.textContent = '?'; q.title = `ความมั่นใจต่ำ ${a.low} ช่อง`; row.append(q); }
      u.list.append(row);
    }
  }

  /* ---------- scan loop ---------- */
  function adoptLayout(s, panels, P) {
    const old = s.entries, next = [];
    for (const pn of panels) {
      const hit = old.find(e => sameGeo(e.pn, pn));
      next.push(hit || { pn, items: [], scanSig: null, tickSig: null, cur: null, pendingSince: 0 });   // keep old pn → stable coordinates
    }
    const changed = next.length !== old.length || next.some((e, i) => e !== old[i]);
    s.entries = next; s.P = P;
    return changed;
  }

  async function tick() {
    const s = st; if (!s || s.paused || s.busy) return;
    const v = s.ui.vid; if (v.readyState < 2 || !v.videoWidth) return;
    s.busy = true;
    const t0 = performance.now();
    try {
      const kk = Math.min(1, s.o.maxW / v.videoWidth), W = Math.round(v.videoWidth * kk), H = Math.round(v.videoHeight * kk);
      if (s.cv.width !== W || s.cv.height !== H) { s.cv.width = W; s.cv.height = H; s.entries = []; s.nextLayoutAt = 0; }
      s.cx.drawImage(v, 0, 0, W, H);

      let emit = !!s.forceEmit; s.forceEmit = false;
      // 1) cheap grid re-check (detects popup opened / moved / closed); only the chosen panels become scan targets
      if (t0 >= s.nextLayoutAt) {
        const det = RRScan.detectPanels(RRScan.imageData(s.cv));
        s.nextLayoutAt = t0 + (det.panels.length ? s.o.layoutMs : 700);
        s.detected = det.panels;
        if (adoptLayout(s, det.panels.filter(p => wanted(s, p, W, H)), det.P)) emit = true;
      }
      // 2) which panels changed since their last scan (and have settled)?
      const dirty = [];
      s.entries.forEach((e, i) => {
        e.cur = panelSig(s.cv, e.pn);
        if (!e.scanSig) { dirty.push(i); return; }
        const d = sigDiff(e.cur, e.scanSig);
        if (d > s.o.bigThresh) s.nextLayoutAt = 0;
        if (d > s.o.changeThresh) {
          if (!e.pendingSince) e.pendingSince = t0;
          const settled = e.tickSig && sigDiff(e.cur, e.tickSig) <= s.o.changeThresh;
          if (settled || t0 - e.pendingSince > s.o.maxWait) dirty.push(i);
        } else e.pendingSince = 0;
        e.tickSig = e.cur;
      });
      // 3) scan only those panels
      if (dirty.length) {
        status(s, s.scans ? 'กำลังสแกน…' : 'กำลังโหลดไอคอนอ้างอิงและสแกนครั้งแรก…');
        const res = await RRScan.analyze(s.cv, s.items, { layout: { W, H, P: s.P, panels: s.entries.map(e => e.pn) }, only: dirty });
        if (st !== s) return;
        for (const i of dirty) { const e = s.entries[i]; e.items = []; e.scanSig = e.cur; e.tickSig = e.cur; e.pendingSince = 0; }
        for (const m of res.items) s.entries[m.panel].items.push(m);
        s.scans++; s.lastMs = performance.now() - t0; s.lastScanned = dirty.length; emit = true;
      }
      const items = s.entries.flatMap(e => e.items);
      s.last = { W, H, panels: s.entries.map(e => e.pn), detected: s.detected || [], items, scanned: dirty.length, ms: s.lastMs || 0 };
      if (emit || t0 - s.lastPaint > 300) {
        render(s, emit); s.lastPaint = t0;
        status(s, `${s.entries.length} panel · ${items.length} ช่อง · สแกนล่าสุด ${Math.round(s.lastMs || 0)} ms (${s.lastScanned || 0} panel)`);
      }
      if (emit && s.o.onResult) s.o.onResult(s.last);
    } catch (err) {
      console.error('RRLive', err); status(s, 'ผิดพลาด: ' + (err && err.message || err));
    } finally { s.busy = false; }
  }
  function loop(s) {
    if (st !== s) return;
    const t = performance.now();
    tick().finally(() => {
      if (st !== s) return;
      // timers come from the popup window: it is visible, so they are not throttled while the game window is in front
      s.timer = s.ui.win.setTimeout(() => loop(s), Math.max(10, 1000 / s.o.fps - (performance.now() - t)));
    });
  }

  /* ---------- public ---------- */
  async function start(items, opts = {}) {
    if (st) stop();
    const o = { ...OPT, ...opts, popup: { ...OPT.popup, ...(opts.popup || {}) } };
    const ui = openPopup(o);                                   // first: popups need the click's user gesture
    let stream;
    try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 }, cursor: 'never' }, audio: false }); }
    catch (e) { try { ui.win.close(); } catch (_) {} throw e; }
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    const s = st = { o, items, ui, stream, cv, cx, entries: [], detected: [], sel: loadSel(o), forceEmit: false, P: 0, nextLayoutAt: 0, paused: false, busy: false, last: null,
                     scans: 0, lastMs: 0, lastScanned: 0, lastPaint: 0, timer: 0 };
    ui.vid.srcObject = stream; await ui.vid.play().catch(() => {});
    stream.getVideoTracks()[0].addEventListener('ended', () => stop());
    ui.win.addEventListener('pagehide', () => { if (st === s) stop(true); });
    ui.stop.onclick = () => stop();
    ui.pause.onclick = () => { s.paused = !s.paused; ui.pause.textContent = s.paused ? 'ทำต่อ' : 'หยุดชั่วคราว'; status(s, s.paused ? 'หยุดชั่วคราว' : 'กำลังสแกน…'); };
    ui.pv.onclick = ev => {   // click a panel in the preview → scan only it (click again to drop it)
      if (st !== s || !s.last) return;
      const r = ui.pv.getBoundingClientRect(), fx = (ev.clientX - r.left) / r.width * s.last.W, fy = (ev.clientY - r.top) / r.height * s.last.H;
      const pn = s.detected.find(p => fx >= p.xs[0] && fx <= p.xs[p.xs.length - 1] && fy >= p.ys[0] && fy <= p.ys[p.rows]);
      if (pn) togglePanel(s, pn);
    };
    ui.clearsel.onclick = () => { s.sel = []; saveSel(s); refilter(s); };
    ui.rescan.onclick = () => { s.entries.forEach(e => { e.scanSig = null; }); s.nextLayoutAt = 0; };
    status(s, 'กำลังจับภาพหน้าจอ…');
    loop(s);
    return { stop };
  }
  function stop(popupAlreadyClosing) {
    const s = st; if (!s) return; st = null;
    try { s.ui.win.clearTimeout(s.timer); } catch (_) {}
    try { s.stream.getTracks().forEach(t => t.stop()); } catch (_) {}
    try { s.ui.vid.srcObject = null; } catch (_) {}
    if (!popupAlreadyClosing) { try { s.ui.win.close(); } catch (_) {} }
    if (s.o.onStop) s.o.onStop();
  }
  return { start, stop, rescan: () => { if (st) { st.entries.forEach(e => { e.scanSig = null; }); st.nextLayoutAt = 0; } }, get running() { return !!st; } };
})();
