const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
test('progress ownership, concurrent revision and feedback access',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const user={id:randomUUID(),role:'user'};
  const other={id:randomUUID(),role:'user'};
  const admin={id:randomUUID(),role:'admin'};
  const handle=require('../planner-api')({
    remoteDb:false,DATA_DIR:dir,sessionUser:async req=>req.user,
    readBody:req=>req.body,json:(res,status,body)=>({status,body})
  });
  const request=(user,method,route,body,account=user.id)=>handle({user,method,body,headers:{'x-planner-account':account}},null,new URL(route,'http://localhost'));
  const update={name:'checklist',value:{drill_1:true},revision:0};
  const results=await Promise.all([request(user,'PUT','/api/progress',update),request(user,'PUT','/api/progress',update)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual((await request(other,'GET','/api/progress')).body,[]);
  assert.equal((await request(other,'PUT','/api/progress',update,user.id)).status,403);
  const report={id:randomUUID(),scanned:'a',correct:'b',dataset:'1',score:15,margin:3,unsure:false,alts:['b']};
  for(let i=0;i<2;i++) assert.equal((await request(user,'POST','/api/feedback',report)).status,200);
  assert.equal((await request(user,'GET','/api/admin/feedback')).status,403);
  assert.equal((await request(admin,'GET','/api/admin/feedback')).body.length,1);
});
