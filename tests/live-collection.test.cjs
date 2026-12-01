const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../robrun_planner.html'),'utf8');
const source=html.match(/function liveCollectionNeeds\([\s\S]*?\n\}/)[0];
const needs=vm.runInNewContext('('+source+')');
test('live highlights only missing confirmed IDs and reserves gold for a single-unit closing slot',()=>{
  const coll=[{sets:[{items:[{},{}]},{items:[{}]}]}];
  const slots={owned:[{ti:0,si:0,k:0,q:1}],gold:[{ti:0,si:0,k:1,q:1}],stack:[{ti:0,si:1,k:0,q:3}]};
  const have={'0-0':{0:true}};
  const result=needs(coll,have,slots,[{id:'owned'},{id:'gold',unsure:true},{id:'stack'},{id:'gold'},{id:'gold'}]);
  assert.equal(result.size,2);
  assert.equal(result.get('gold').length,1);
  assert.equal(result.get('gold')[0].closes,true);
  assert.equal(result.get('stack')[0].closes,false);
  assert.equal(have['0-0'][1],undefined);
  assert.equal(needs(coll,{},slots,[{id:'gold'}]).get('gold')[0].remaining,2);
});
