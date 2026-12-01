const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname,'../robrun_planner.html'),'utf8');
const cfg = vm.runInNewContext('(' + html.match(/const LIVE_CFG = (.*);/)[1] + ')');
const cooldownSource = html.match(/function liveCooldown\([\s\S]*?\n\}/);
const cooldown = cooldownSource && vm.runInNewContext('(' + cooldownSource[0] + ')');
const want = vm.runInNewContext('(' + html.match(/function liveWant\([\s\S]*?\n\}/)[0] + ')',{liveCooldown:cooldown});
const diff = vm.runInNewContext('(' + html.match(/function liveDiff[^\n]+/)[0] + ')');
const resultIsCurrent = vm.runInNewContext('(' + html.match(/function liveResultIsCurrent\([\s\S]*?\n\}/)[0] + ')',{liveDiff:diff});
const itemSummary = vm.runInNewContext('(' + html.match(/function liveItemSummary\([\s\S]*?\n\}/)[0] + ')');
const itemDelta = vm.runInNewContext('(' + html.match(/function liveItemDelta\([\s\S]*?\n\}/)[0] + ')');
const previewSize = vm.runInNewContext('(' + html.match(/function livePreviewSize\([\s\S]*?\n\}/)[0] + ')',{PREVIEW_W:960,PREVIEW_H:540});
const state = () => ({stable:0,stableSince:null,lastEnd:0,until:0,backoff:750,cool:0,hasScan:true,force:false});

test('floating preview keeps the entire screen within a compact HD canvas',()=>{
  assert.deepEqual({...previewSize(1920,1080)},{w:960,h:540});
  assert.deepEqual({...previewSize(2560,1080)},{w:960,h:405});
  assert.deepEqual({...previewSize(1080,1920)},{w:304,h:540});
  assert.deepEqual({...previewSize(800,600)},{w:720,h:540});
});

test('first visit selects fast while saved eco and normal preferences remain intact',()=>{
  const initialization=html.match(/\$\('#livemode'\)\.value = store\.get\([^;]+;/)[0];
  for(const [saved,expected] of [[undefined,'fast'],['eco','eco'],['norm','norm'],['fast','fast']]) {
    const select={value:''};
    vm.runInNewContext(initialization,{$:()=>select,store:{get:(key,fallback)=>saved??fallback}});
    assert.equal(select.value,expected);
  }
});

test('fast mode waits for a stable 400 ms frame and its 750 ms cooldown',()=>{
  assert.ok(cfg.fast,'fast mode is missing');
  const s=state(); s.lastEnd=1000;
  assert.equal(want(s,.1,.01,1749,cfg.fast),false,'motion cannot trigger a scan');
  assert.equal(want(s,0,.01,1750,cfg.fast),false,'a stable frame has just started');
  assert.equal(want(s,0,.01,2148,cfg.fast),false,'the settle window has not elapsed');
  assert.equal(want(s,0,.01,2149,cfg.fast),true);
});
test('motion restarts the fast settle window',()=>{
  assert.ok(cfg.fast);
  const s=state(); s.lastEnd=0;
  assert.equal(want(s,0,.01,1000,cfg.fast),false);
  assert.equal(want(s,.1,.01,1300,cfg.fast),false);
  assert.equal(want(s,0,.01,1600,cfg.fast),false);
  assert.equal(want(s,0,.01,2000,cfg.fast),true);
});
test('an unchanged screen never triggers another automatic scan',()=>{
  assert.ok(cfg.fast);
  const s=state();
  for(const now of [1000,1400,2000,10000])assert.equal(want(s,0,0,now,cfg.fast),false);
});
test('a completed scan cannot paint a stale frame or a stopped capture',()=>{
  const original=new Uint8Array(12), changed=new Uint8Array(12); changed[0]=255;
  const s={running:true,generation:4,prev:original};
  assert.equal(resultIsCurrent(s,4,original),true);
  assert.equal(resultIsCurrent({...s,prev:changed},4,original),false);
  assert.equal(resultIsCurrent({...s,running:false},4,original),false);
  assert.equal(resultIsCurrent(s,5,original),false);
});
test('Live reports only inventory item count changes after its first accepted scan',()=>{
  const before=itemSummary([{id:'a'},{id:'a'},{id:'b'}]);
  const after=itemSummary([{id:'a'},{id:'c'},{id:'c'}]);
  assert.deepEqual({...itemDelta(before,after)},{added:2,removed:2});
  assert.deepEqual({...itemDelta(null,after)},{added:3,removed:0});
});
test('the first scan waits for stillness',()=>{
  assert.ok(cfg.fast);
  const s=state();s.hasScan=false;
  assert.equal(want(s,.1,1,1000,cfg.fast),false);
  assert.equal(want(s,0,1,1001,cfg.fast),false);
  assert.equal(want(s,0,1,1401,cfg.fast),true);
});
test('manual scan bypasses cooldown, motion and backoff',()=>{
  for(const c of Object.values(cfg)) {
    const s=state();s.force=true;s.lastEnd=9999;s.until=99999;
    assert.equal(want(s,1,0,1000,c),true);
  }
});
test('backoff is retained on the same screen and reset on a new screen',()=>{
  assert.ok(cfg.fast);
  const s=state();s.until=10000;
  assert.equal(want(s,0,.01,1000,cfg.fast),false);
  assert.equal(want(s,0,.01,1500,cfg.fast),false);
  assert.equal(want(s,0,.3,2000,cfg.fast),true);
  assert.equal(s.until,0);
});
test('eco and normal modes preserve their existing scan gates',()=>{
  for(const [name,delay] of [['eco',6000],['norm',3000]]) {
    const s=state();s.lastEnd=1000;
    assert.equal(want(s,.1,.01,1000+delay-200,cfg[name]),false);
    assert.equal(want(s,0,.01,1000+delay-1,cfg[name]),false);
    assert.equal(want(s,0,.01,1000+delay,cfg[name]),true);
  }
});
test('fast adaptive cooldown is bounded while legacy modes retain the 2x budget',()=>{
  assert.equal(typeof cooldown,'function','cooldown policy is missing');
  assert.equal(cooldown(4000,cfg.eco),8000);
  assert.equal(cooldown(4000,cfg.norm),8000);
  assert.equal(cooldown(4000,cfg.fast),1000);
  assert.equal(cooldown(12000,cfg.fast),1000);
});
test('switching from eco to fast applies the fast budget to the latest scan',()=>{
  const s=state();Object.assign(s,{lastMs:6000,cool:12000,lastEnd:1000,stable:2,stableSince:1000});
  assert.equal(want(s,0,.01,2000,cfg.fast),true,'fast inherited a stale eco cooldown');
});
test('switching from fast to eco restores the full resource budget',()=>{
  const s=state();Object.assign(s,{lastMs:6000,cool:1000,lastEnd:1000,stable:2,stableSince:1000});
  assert.equal(want(s,0,.01,7000,cfg.eco),false,'eco failed to restore its adaptive cooldown');
  assert.equal(want(s,0,.01,13000,cfg.eco),true);
});
test('changing mode updates the video fallback polling interval immediately',()=>{
  const start=html.indexOf("$('#livemode').addEventListener('change'");
  const source=html.slice(start,html.indexOf("window.addEventListener('pagehide'",start));
  let handler,cleared,scheduled;
  const select={value:'fast',addEventListener:(event,fn)=>{handler=fn;}};
  const poll=()=>{},live={timer:17,poll,stream:null};
  vm.runInNewContext(source,{$:()=>select,LIVE:live,LIVE_CFG:cfg,store:{set(){}},
    clearInterval:id=>{cleared=id;},setInterval:(fn,ms)=>{scheduled={fn,ms};return 18;}});
  handler();
  assert.equal(cleared,17);
  assert.equal(scheduled?.fn,poll);
  assert.equal(scheduled?.ms,200);
  assert.equal(live.timer,18);
});
