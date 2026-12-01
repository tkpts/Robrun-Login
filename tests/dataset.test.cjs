const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('versioned catalog, prices, recipes and Collection references',()=>{
  const raw=fs.readFileSync(path.join(__dirname,'../planner-data.js'),'utf8').trim().slice(13,-1);
  const data=JSON.parse(raw);
  // Canonical JSON round-trip also catches duplicate object keys (including item IDs).
  assert.ok(JSON.stringify(data)===raw,'catalog must use compact JSON with unique keys');
  assert.ok(data.version && data.build && data.date);
  assert.equal(new Set(data.buildings.map(b=>b.id)).size,data.buildings.length);
  for(const [id,item] of Object.entries(data.items)) for(const price of [item.p,item.s]) assert.ok(price==null || Number.isFinite(price)&&price>=0,id);
  for(const r of data.barter){assert.ok(data.items[r.out]);assert.ok(r.in.length);for(const [id,q] of r.in)assert.ok(data.items[id] && Number.isInteger(q)&&q>0,id)}
  for(const t of data.coll)for(const s of t.sets){assert.ok(s.r && s.rn && fs.existsSync(path.join(__dirname,'..',s.rimg)),s.r);for(const i of s.items)assert.ok(data.items[i.id] && Number.isInteger(i.q)&&i.q>0,i.id)}
});
