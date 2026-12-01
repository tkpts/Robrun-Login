const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../robrun_planner.html'),'utf8');
const code=html.slice(html.indexOf('function indexProfitableBarters'),html.indexOf('const MARK'));
test('barter compares full input quantities and excludes unknown prices or uncertain IDs',()=>{
  const I={a:{s:5},cash_1:{p:1},out:{s:30},low:{s:10},unknown:{p:1},plain:{s:3}};
  const DATA={barter:[{out:'out',in:[['a',2],['cash_1',4]]},{out:'low',in:[['a',3]]},{out:'out',in:[['unknown',1]]}]};
  const {barterValues,scanValuation}=vm.runInNewContext(code+'({barterValues,scanValuation})',{I,DATA,decide:()=> 's'});
  assert.equal(barterValues.get('a').length,1);
  assert.equal(barterValues.get('a')[0].profit,16);
  assert.equal(barterValues.has('unknown'),false);
  assert.equal(scanValuation({id:'out',unsure:true}).price,null);
  assert.equal(scanValuation({id:'a'},[{}]).kind,'c');
  assert.equal(scanValuation({id:'a'}).kind,'k');
  assert.equal(scanValuation({id:'plain'}).kind,'s');
});
