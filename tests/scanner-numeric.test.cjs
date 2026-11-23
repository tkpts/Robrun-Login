const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

// Test the real numeric matcher after the canvas crop/decode boundary. Native
// canvas integration lives separately in scanner-browser.js, for unrestricted Chrome.
function load(file, refs) {
  let code = fs.readFileSync(path.join(__dirname, file), 'utf8');
  code = code.replace('const S = 40;', 'const metrics = {score:0,refine:0,blur:0}; const S = 40;')
    .replace(/function score\(([^)]*)\) \{/, 'function score($1) { metrics.score++;')
    .replace(/function refine\(([^)]*)\) \{/, 'function refine($1) { metrics.refine++;')
    .replace('const o = new Float32Array((TW >> 1)', 'metrics.blur++; const o = new Float32Array((TW >> 1)')
    .replace(/function crop\(src, rc, TW, TH\) \{[\s\S]*?\n  \}/,
      'function crop(src, rc, TW, TH) { return Uint8ClampedArray.from(src); }')
    .replace('return { analyze,', 'return { matchItem, metrics, setRefs: value => { refs = value; }, analyze,');
  const window = {};
  // A closure keeps state isolated without VM global-proxy overhead distorting
  // arithmetic benchmarks. The production code still runs unchanged otherwise.
  new Function('window', 'document', code)(window, {createElement() {return {getContext() {return {};}};}});
  const api = window.RRScan;
  api.setRefs(refs);
  return api;
}
function pixels(w,h,seed,opaque = false) {
  const p = new Uint8ClampedArray(w*h*4); let value = seed;
  for(let i=0;i<p.length;i+=4) {
    value = (Math.imul(value,1664525)+1013904223)>>>0;
    p[i] = value & 255; p[i+1] = value>>>8 & 255; p[i+2] = value>>>16 & 255;
    p[i+3] = opaque ? 255 : [0,63,64,127,128,191,255][(value>>>24)%7];
  }
  return p;
}
function blur(px,w,h) {
  const out=new Uint8ClampedArray(w*h);
  for(let y=0;y<h/2;y++)for(let x=0;x<w/2;x++)for(let k=0;k<4;k++) {
    const i=(y*2*w+x*2)*4+k;
    out[(y*w/2+x)*4+k]=(px[i]+px[i+4]+px[i+w*4]+px[i+w*4+4])/4;
  }
  return out;
}
function fixtures(w=1,h=1,count=26) {
  const TW=w*40,TH=h*40;
  return Array.from({length:count},(_,n)=>{
    const v=[0,1,2].map(s=>pixels(TW,TH,n*137+s+7));
    const jit=new Map(); let index=0;
    for(const sc of [.85,.95,1.05,1.15])for(const dx of [-3,0,3])for(const dy of [-3,0,3]) {
      const px=pixels(TW,TH,n*37+ ++index);
      jit.set(`${sc}|${dx}|${dy}`,{px,rb:blur(px,TW,TH)});
    }
    return {id:`item${n}`,w,h,r:n%6+1,v,jit};
  });
}
function pair(w=1,h=1,count=26) {
  const refs=fixtures(w,h,count);
  // Separate mutable cache entries; typed pixel buffers are immutable test fixtures.
  const clone=()=>refs.map(r=>({...r,jit:new Map([...r.jit].map(([k,e])=>[k,{...e}]))}));
  return {old:load('fixtures/scanner-baseline.js',clone()),fresh:load('../scanner.js',clone())};
}
const normalized = value => JSON.parse(JSON.stringify(value));
const rc={x:0,y:0,w:40,h:40};
for(const [w,h] of [[1,1],[1,2],[2,1],[2,2],[1,3],[3,1],[2,3],[3,2],[3,3]]) {
  test(`preserves every result score and ranking for ${w}x${h}`,()=>{
    const {old,fresh}=pair(w,h,w===1&&h===1?26:4);
    for(const seed of [4,71]) {
      const q=pixels(w*40,h*40,seed,true);
      assert.deepEqual(normalized(fresh.matchItem(q,rc,w,h,seed%6+1)),normalized(old.matchItem(q,rc,w,h,seed%6+1)));
    }
  });
}
test('prepares a normalized query once even with 25 shortlisted references',()=>{
  const {fresh}=pair(), q=pixels(40,40,99,true);
  fresh.matchItem(q,rc,1,1,1);
  assert.equal(fresh.metrics.refine,25,'fixture must exercise the full ambiguous shortlist');
  assert.equal(fresh.metrics.blur,1,'duplicate query preparation wastes allocations and CPU');
});
test('a clear first-stage match still evaluates six references with identical scores',()=>{
  const refs=fixtures(),q=pixels(40,40,7,true);refs[0].v[0]=q;
  const old=load('fixtures/scanner-baseline.js',refs),fresh=load('../scanner.js',refs);
  assert.deepEqual(normalized(fresh.matchItem(q,rc,1,1,1)),normalized(old.matchItem(q,rc,1,1,1)));
  assert.equal(old.metrics.refine,6,'fixture must exercise the clear shortlist');
  assert.equal(fresh.metrics.refine,6,'clear shortlist lost candidates');
});
test('identical pixels skip all scoring and return the same alternatives',()=>{
  const {fresh}=pair(),q=pixels(40,40,93,true),first=fresh.matchItem(q,rc,1,1,1),before={...fresh.metrics};
  assert.deepEqual(normalized(fresh.matchItem(Uint8ClampedArray.from(q),rc,1,1,1)),normalized(first));
  assert.equal(fresh.metrics.score,before.score,'identical pixels repeated coarse scoring');
  assert.equal(fresh.metrics.refine,before.refine,'identical pixels repeated fine scoring');
});
test('a single-byte change and a rarity change both invalidate matching reuse',()=>{
  const {old,fresh}=pair(),q=pixels(40,40,93,true);
  fresh.matchItem(q,rc,1,1,1);
  for(const rarity of [1,4]) {
    q[0]^=1; const before=fresh.metrics.score;
    assert.deepEqual(normalized(fresh.matchItem(q,rc,1,1,rarity)),normalized(old.matchItem(q,rc,1,1,rarity)));
    assert.ok(fresh.metrics.score>before,'changed input reused stale scores');
  }
});
test('same pixels with different rarity preserve the correct rarity penalty',()=>{
  const {old,fresh}=pair(),q=pixels(40,40,93,true);
  fresh.matchItem(q,rc,1,1,1); const before=fresh.metrics.score;
  assert.deepEqual(normalized(fresh.matchItem(q,rc,1,1,5)),normalized(old.matchItem(q,rc,1,1,5)));
  assert.ok(fresh.metrics.score>before);
});
test('cache evicts old entries after 256 distinct queries',()=>{
  const {old,fresh}=pair(1,1,2),q=pixels(40,40,100,true),want=normalized(old.matchItem(q,rc,1,1,1));
  fresh.matchItem(q,rc,1,1,1);
  for(let seed=200;seed<457;seed++)fresh.matchItem(pixels(40,40,seed,true),rc,1,1,1);
  const before=fresh.metrics.score;
  assert.deepEqual(normalized(fresh.matchItem(q,rc,1,1,1)),want);
  assert.ok(fresh.metrics.score>before,'unbounded cache retained an old entry');
});
test('different bytes with the same 32-bit hash cannot return a stale result',()=>{
  // Independently searched opaque queries with a fixed FNV-1a collision.
  const {old,fresh}=pair(1,1,2);
  const a=pixels(40,40,105683,true),b=pixels(40,40,113684,true);
  const hash = q => {let h=2166136261;for(const byte of q)h=Math.imul(h^byte,16777619);return h>>>0;};
  assert.equal(hash(a),2901159664);assert.equal(hash(b),2901159664);
  fresh.matchItem(a,rc,1,1,1); const before=fresh.metrics.score;
  assert.deepEqual(normalized(fresh.matchItem(b,rc,1,1,1)),normalized(old.matchItem(b,rc,1,1,1)));
  assert.ok(fresh.metrics.score>before);
});
test('benchmark identical-input matching (same numeric fixtures, warmed references)',()=>{
  const {old,fresh}=pair(),q=pixels(40,40,92,true);
  const results={};
  for(const [name,scan] of [['baseline',old],['optimized',fresh]]) {
    for(let n=0;n<3;n++)scan.matchItem(q,rc,1,1,1);
    const samples=[];
    for(let n=0;n<7;n++){const t=performance.now();scan.matchItem(q,rc,1,1,1);samples.push(performance.now()-t);}
    samples.sort((a,b)=>a-b); results[name]=+samples[3].toFixed(3);
  }
  console.log('Numeric matching median ms:',JSON.stringify(results));
});
test('benchmark changed-input matching (every query requires a full evaluation)',()=>{
  const {old,fresh}=pair(),queries=Array.from({length:9},(_,n)=>pixels(40,40,700+n,true)),results={};
  // Alternate implementations to keep warmup/order effects balanced.
  const times={baseline:[],optimized:[]};
  for(const [index,q] of queries.entries()) {
    for(const [name,scan] of (index%2 ? [['optimized',fresh],['baseline',old]] : [['baseline',old],['optimized',fresh]])) {
      const t=performance.now();scan.matchItem(q,rc,1,1,1);if(index>=2)times[name].push(performance.now()-t);
    }
  }
  for(const [name,samples] of Object.entries(times)){samples.sort((a,b)=>a-b);results[name]=+samples[3].toFixed(3);}
  console.log('Changed-input numeric matching median ms:',JSON.stringify(results));
});
