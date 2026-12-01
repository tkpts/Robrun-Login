const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../planner-sync.js'),'utf8');
const merge=vm.runInNewContext(script.split('const plannerStore =')[0]+'mergeCollectionProgress',{structuredClone});
test('Collection combines offline additions and removals with other device edits',()=>{
  const base={'0-0':{0:true,1:true}};
  const local={'0-0':{1:true,2:true}};
  const cloud={'0-0':{0:true,1:false,3:true},'1-0':{0:true}};
  assert.deepEqual(merge(base,local,cloud),{'0-0':{0:false,1:false,2:true,3:true},'1-0':{0:true}});
  assert.equal(cloud['0-0'][0],true);
});
