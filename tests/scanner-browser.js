async function runScannerTests() {
  const tests = [], measurements = [];
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const equal = (a, b, message) => assert(JSON.stringify(a) === JSON.stringify(b), message);
  async function test(name, fn) {
    try { await fn(); tests.push({ name, ok: true }); }
    catch (e) { tests.push({ name, ok: false, error: e.message }); }
  }
  async function scanner(path) {
    let code = await (await fetch(path)).text();
    // Expose private boundaries and count real scoring work only inside this test harness.
    code = code.replace('const S = 40;', 'const metrics = { score: 0, refine: 0 }; const S = 40;')
      .replace(/function score\(([^)]*)\) \{/, 'function score($1) { metrics.score++;')
      .replace(/function refine\(([^)]*)\) \{/, 'function refine($1) { metrics.refine++;')
      .replace('return { analyze,', 'return { loadRefs, matchItem, metrics, analyze,');
    (0, eval)(code);
    return window.RRScan;
  }
  const old = await scanner('fixtures/scanner-baseline.js'), fresh = await scanner('../scanner.js');
  const items = DATA.items;
  await old.loadRefs(items); await fresh.loadRefs(items);
  const icons = {};
  for (const id of Object.keys(window.SCAN_ICONS).filter(id => items[id])) {
    const im = new Image(); im.src = SCAN_ICONS[id]; await im.decode(); icons[id] = im;
  }
  const palettes = ['#555658', '#396b40', '#315875', '#665180', '#857238', '#8b4840'];
  function tile(id, seed = 0) {
    const [w, h] = items[id].c || [1, 1], c = document.createElement('canvas');
    c.width = w * 40; c.height = h * 40;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = palettes[(items[id].r || 1) - 1]; x.fillRect(0, 0, c.width, c.height);
    const im = icons[id], k = Math.min(1, c.width / im.width, c.height / im.height);
    x.drawImage(im, (c.width - im.width * k) / 2, (c.height - im.height * k) / 2, im.width * k, im.height * k);
    if (seed) { x.fillStyle = `rgb(${seed % 256},${(seed * 31) % 256},${(seed * 57) % 256})`; x.fillRect(9, 13, 3, 3); }
    return { c, w, h, rc: { x: 0, y: 0, w: c.width, h: c.height }, rar: items[id].r || 1 };
  }
  const bySize = new Map();
  for (const id of Object.keys(icons)) { const [w, h] = items[id].c || [1, 1]; if (w <= 3 && h <= 3 && !bySize.has(`${w}x${h}`)) bySize.set(`${w}x${h}`, id); }
  for (const [size, id] of bySize) {
    await test(`matching preserves IDs, scores and alternate rankings for ${size}`, () => {
      const {c,w,h,rc,rar} = tile(id);
      equal(fresh.matchItem(c,rc,w,h,rar), old.matchItem(c,rc,w,h,rar), `matching differs for ${id}`);
    });
  }
  assert(bySize.has('1x1'), 'scanner fixtures require at least one 1x1 item with an icon');
  const id = bySize.get('1x1'), t = tile(id, 33);
  await test('identical normalized pixels skip all expensive scoring', () => {
    const first = fresh.matchItem(t.c,t.rc,t.w,t.h,t.rar), before = {...fresh.metrics};
    equal(fresh.matchItem(t.c,t.rc,t.w,t.h,t.rar), first, 'cache changed output');
    assert(fresh.metrics.score === before.score && fresh.metrics.refine === before.refine, 'unchanged pixels were scored again');
  });
  await test('one changed pixel is re-evaluated and matches baseline', () => {
    const x = t.c.getContext('2d'), d = x.getImageData(0,0,1,1); d.data[0] ^= 1; x.putImageData(d,0,0);
    const before = fresh.metrics.score;
    equal(fresh.matchItem(t.c,t.rc,t.w,t.h,t.rar), old.matchItem(t.c,t.rc,t.w,t.h,t.rar), 'changed pixel reused stale result');
    assert(fresh.metrics.score > before, 'changed pixel was not re-evaluated');
  });
  await test('rarity changes are re-evaluated and preserve penalties', () => {
    const before = fresh.metrics.score, rar = t.rar === 1 ? 4 : 1;
    equal(fresh.matchItem(t.c,t.rc,t.w,t.h,rar), old.matchItem(t.c,t.rc,t.w,t.h,rar), 'rarity penalty changed');
    assert(fresh.metrics.score > before, 'rarity used stale result');
  });
  await test('bounded cache evicts old entries without changing scores', () => {
    const first = tile(id, 91), want = old.matchItem(first.c,first.rc,1,1,first.rar);
    fresh.matchItem(first.c,first.rc,1,1,first.rar);
    const x = first.c.getContext('2d');
    // Lightweight all-background queries still execute the real matching boundary.
    for (let n = 0; n < 257; n++) {
      x.fillStyle = `rgb(${n % 256},${n >> 8},77)`; x.fillRect(0,0,40,40);
      fresh.matchItem(first.c,first.rc,1,1,first.rar);
    }
    const before = fresh.metrics.score, again = tile(id, 91);
    equal(fresh.matchItem(again.c,again.rc,1,1,again.rar), want, 'eviction changed matching');
    assert(fresh.metrics.score > before, 'cache exceeded 256 entries');
  });
  function inventory(pitch, offset) {
    const c = document.createElement('canvas'); c.width = pitch * 7 + 80; c.height = pitch * 6 + 80;
    const x = c.getContext('2d'); x.fillStyle = '#181a1c'; x.fillRect(0,0,c.width,c.height);
    const ids = [...Object.keys(icons).filter(i => (items[i].c || [1,1]).join('x') === '1x1')].slice(0,30);
    for (let r=0;r<5;r++) for(let col=0;col<6;col++) {
      const px=offset+col*pitch, py=offset+r*pitch, im=icons[ids[r*6+col]], pad=Math.round(pitch*.03);
      x.fillStyle = palettes[(items[ids[r*6+col]].r || 1)-1]; x.fillRect(px,py,pitch,pitch);
      const k=Math.min(1,(pitch-2*pad)/im.width,(pitch-2*pad)/im.height);
      x.drawImage(im,px+(pitch-im.width*k)/2,py+(pitch-im.height*k)/2,im.width*k,im.height*k);
    }
    x.strokeStyle='#aab2ba'; x.lineWidth=2;
    for(let col=0;col<=6;col++){x.beginPath();x.moveTo(offset+col*pitch,offset);x.lineTo(offset+col*pitch,offset+5*pitch);x.stroke();}
    for(let r=0;r<=5;r++){x.beginPath();x.moveTo(offset,offset+r*pitch);x.lineTo(offset+6*pitch,offset+r*pitch);x.stroke();}
    return c;
  }
  for (const [pitch, offset] of [[80,30],[80,47],[100,30]]) {
    await test(`full analysis preserves panels, coordinates, IDs, scores and margins (${pitch}px / ${offset}px)`, async () => {
      const c=inventory(pitch,offset), want=await old.analyze(c,items), got=await fresh.analyze(c,items);
      assert(want.panels.length && want.items.length, 'synthetic fixture did not exercise detection and matching');
      const {layout, ...result} = got;
      equal(result,want,'full analysis differs from baseline');
      equal(layout, { W: got.W, H: got.H, P: got.P, panels: got.panels }, 'reusable layout differs from detected layout');
      const before=fresh.metrics.score;
      equal(await fresh.analyze(c,items),got,'repeated analysis differs');
      assert(fresh.metrics.score===before,'unchanged full analysis repeated matching work');
    });
  }
  for (const [label, scan] of [['baseline',old],['optimized',fresh]]) {
    const c=inventory(80,30); await scan.analyze(c,items);
    const samples=[];
    for(let n=0;n<5;n++){const t0=performance.now();await scan.analyze(c,items);samples.push(performance.now()-t0);}
    samples.sort((a,b)=>a-b); measurements.push({scenario:'unchanged inventory / warm references',scanner:label,medianMs:+samples[2].toFixed(2)});
  }
  const fixtures=await (await fetch('fixtures/game-images.json')).json();
  const confusions=new Map();
  for(const f of fixtures) await test('game capture '+f.file,async()=>{
    assert(f.consent===true && /^[a-zA-Z0-9_-]+\.png$/.test(f.file),'invalid fixture or missing consent');
    const im=new Image();im.src='fixtures/'+f.file;await im.decode();
    const start=performance.now(),result=await fresh.analyze(im,items),elapsedMs=performance.now()-start;
    const remaining=[...f.expected];let correct=0;
    for(const item of result.items){
      const x=item.rect.x+item.rect.w/2,y=item.rect.y+item.rect.h/2;
      const i=remaining.findIndex(e=>e.id===item.id && x>=e.x && x<e.x+e.w && y>=e.y && y<e.y+e.h);
      if(i>=0){remaining.splice(i,1);correct++;continue}
      const expected=f.expected.find(e=>x>=e.x && x<e.x+e.w && y>=e.y && y<e.y+e.h);
      if(expected && expected.id!==item.id){const pair=JSON.stringify([expected.id,item.id]);confusions.set(pair,(confusions.get(pair)||0)+1);}
    }
    const fp=result.items.length-correct,fn=remaining.length;
    measurements.push({fixture:f.file,accuracy:correct/Math.max(1,correct+fp+fn),falsePositives:fp,falseNegatives:fn,elapsedMs,lowConfidence:result.items.filter(i=>i.margin<2||i.score>45).map(i=>i.id)});
  });
  const rankedConfusions=[...confusions].sort((a,b)=>b[1]-a[1]).map(([pair,count])=>{const [expected,detected]=JSON.parse(pair);return {expected,detected,count}});
  return {tests,measurements,realFixtureCount:fixtures.length,rankedConfusions};
}
