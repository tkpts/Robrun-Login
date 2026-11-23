const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('concurrent first scans await every reference instead of a partial array',async()=>{
  const pending=[];
  class DeferredImage {
    constructor(){this.width=10;this.height=10;}
    set src(value){pending.push(()=>this.onload());}
  }
  // Canvas raster values are irrelevant at this boundary: this test proves the
  // complete-reference publication timing, using manually released decode events.
  const document={createElement(){const c={width:0,height:0};c.getContext=()=>({
    clearRect(){},drawImage(){},getImageData(){return {data:new Uint8ClampedArray(c.width*c.height*4)};}
  });return c;}};
  const window={SCAN_ICONS:{one:'one.webp',two:'two.webp'}};
  const source=process.env.RR_SCANNER_SOURCE || '../scanner.js';
  const code=fs.readFileSync(path.resolve(__dirname,source),'utf8').replace('return { analyze,','return { loadRefs, analyze,');
  vm.runInNewContext(code,{window,document,Image:DeferredImage,Uint8ClampedArray,Float32Array,Uint8Array,Math,Map,Set});
  const items={one:{c:[1,1],r:1},two:{c:[1,1],r:2}};
  const first=window.RRScan.loadRefs(items);
  let secondFinished=false;
  const second=window.RRScan.loadRefs(items).then(refs=>{secondFinished=true;return refs;});
  await new Promise(setImmediate);
  assert.equal(secondFinished,false,'another scan received an empty reference set while decoding');
  pending.shift()();await new Promise(setImmediate);
  assert.equal(secondFinished,false,'another scan received only the first decoded reference');
  pending.shift()();
  const [a,b]=await Promise.all([first,second]);
  assert.equal(a,b);assert.deepEqual(Array.from(a,r=>r.id),['one','two']);
});
