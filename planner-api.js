const fs = require('node:fs');
const path = require('node:path');
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const keys = new Set(['have','sel','tab','clevel','cview','scanview','livemode','checklist']);
module.exports = function plannerApi({db,remoteDb,DATA_DIR,sessionUser,json,readBody}) {
  function local(table, change) {
    const file = path.join(DATA_DIR, table + '.json');
    const rows = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : [];
    if (change) {
      change(rows);
      fs.writeFileSync(file+'.tmp',JSON.stringify(rows),{mode:0o600});
      fs.renameSync(file+'.tmp',file);
    }
    return rows;
  }
  return async function handle(req,res,url) {
    const route = url.pathname;
    if (!['/api/progress','/api/feedback','/api/admin/feedback'].includes(route)) return false;
    const user = await sessionUser(req);
    if (route!=='/api/admin/feedback' && user && req.headers['x-planner-account']!==user.id) return json(res,403,{error:'Account changed'});
    if (!user) return json(res,401,{error:'Login required'});
    if (route === '/api/admin/feedback' && req.method === 'GET') {
      if(user.role !== 'admin') return json(res,403,{error:'Admin required'});
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!Number.isSafeInteger(offset) || offset < 0) return json(res,400,{error:'Invalid offset'});
      const rows = remoteDb ? await db('scanner_feedback?select=report&order=created_at.desc,id&limit=100&offset='+offset) : local('feedback').reverse().slice(offset,offset+100);
      return json(res,200,rows.map(r=>r.report));
    }
    if(route === '/api/progress') {
      const filter = 'planner_progress?user_id=eq.'+user.id;
      if(req.method === 'GET') return json(res,200, remoteDb ? await db(filter+'&select=name,value,revision') : local('progress').filter(r=>r.user_id===user.id));
      if(req.method === 'PUT') {
        const {name,value,revision} = await readBody(req);
        if(!keys.has(name) || !require('./progress-values')(name,value) || !Number.isSafeInteger(revision) || revision<0) return json(res,400,{error:'Invalid progress'});
        const row = {user_id:user.id,name,value,revision:revision+1};
        let saved = false;
        if(remoteDb) {
          const rows = revision ? await db(filter+'&name=eq.'+name+'&revision=eq.'+revision,{method:'PATCH',body:JSON.stringify(row)}) : await db('planner_progress',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(row)});
          saved = !!rows.length;
        } else local('progress',rows=>{
          const i=rows.findIndex(r=>r.user_id===user.id && r.name===name);
          if((rows[i]?.revision || 0)===revision){ rows[i<0?rows.length:i]=row; saved=true; }
        });
        return json(res,saved?200:409,{revision:row.revision});
      }
    }
    if(route==='/api/feedback' && req.method==='POST'){
      const b=await readBody(req);
      if(!uuid.test(b.id) || ![b.correct,b.scanned,b.dataset].every(s=>typeof s==='string' && /^[\w.-]{1,100}$/.test(s)) || !Number.isFinite(b.score) || !Array.isArray(b.alts) || b.alts.length>30 || b.alts.some(id=>typeof id!=='string' || !/^[\w.-]{1,100}$/.test(id)) || !Number.isFinite(b.margin) || typeof b.unsure!=='boolean') return json(res,400,{error:'Invalid report'});
      if(b.tile !== undefined){
        if(typeof b.tile!=='string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.tile) || b.tile.length>150000) return json(res,400,{error:'Invalid tile'});
        const png=Buffer.from(b.tile.slice(22),'base64');
        if(png.length<33 || png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' || png.readUInt32BE(16)>160 || png.readUInt32BE(20)>160) return json(res,400,{error:'Invalid tile'});
      }
      const report=Object.fromEntries(['id','dataset','t','scanned','correct','score','margin','unsure','alts','tile'].filter(k=>Object.hasOwn(b,k)).map(k=>[k,b[k]]));
      report.t=new Date().toISOString();
      const row={user_id:user.id,id:b.id,report};
      if(remoteDb) await db('scanner_feedback',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(row)});
      else local('feedback',rows=>{if(!rows.some(r=>r.id===row.id && r.user_id===user.id)) rows.push(row)});
      return json(res,200,{ok:true});
    }
    return json(res,405,{error:'Method not allowed'});
  }
}
