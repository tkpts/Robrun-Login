function mergeCollectionProgress(base, local, cloud) {
  const merged = structuredClone(cloud);
  for (const set of new Set([...Object.keys(base), ...Object.keys(local)])) {
    const before = base[set] || {};
    const after = local[set] || {};
    for (const item of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (Boolean(before[item]) !== Boolean(after[item])) {
        (merged[set] ||= {})[item] = Boolean(after[item]);
      }
    }
  }
  return merged;
}

const plannerStore = (() => {
  const account=document.documentElement.dataset.account;
  const prefix='rr_account_'+account+'_';
  const names=['have','sel','tab','clevel','cview','scanview','livemode','checklist'];
  const label=text=>document.getElementById('syncStatus').textContent=text;
  const read=(name)=>{try{return JSON.parse(localStorage.getItem(prefix+name))}catch{return null}};
  const save=(name,entry)=>localStorage.setItem(prefix+name,JSON.stringify(entry));
  let busy=false;
  function set(name,value){
    const entry=read(name);
    if(JSON.stringify(entry?.value)===JSON.stringify(value)) return;
    try {save(name,{value,revision:entry?.revision||0,dirty:names.includes(name),base:entry?.dirty ? entry.base : entry?.value ?? {}});
      if(names.includes(name)) sync();
    } catch {label('พื้นที่เก็บข้อมูลในเครื่องเต็ม')}
  }
  async function request(method,body){
    const response=await fetch('/api/progress',{method,headers:{'Content-Type':'application/json','X-Planner-Account':account},body:JSON.stringify(body)});
    if(!response.ok) throw Error(String(response.status));
    return response.json();
  }
  async function sync(){
    if(busy || !account) return;
    busy=true;
    try{
      const remote=await request('GET');
      let refresh=false,conflict=false;
      for(const name of names){
        const row=remote.find(r=>r.name===name);
        let entry=read(name);
        if(!entry && !row && !localStorage.getItem('rr_legacy_owner')) localStorage.setItem('rr_legacy_owner',account);
        if(!entry && !row && localStorage.getItem('rr_legacy_owner')===account){
          const legacy=localStorage.getItem('rr_'+name);
          if(legacy && validPlannerValue(name,JSON.parse(legacy))){entry={value:JSON.parse(legacy),revision:0,dirty:true};save(name,entry);refresh=true;}
        }
        if(entry?.dirty){
          const initialValue=entry.value;
          if((row?.revision||0)!==entry.revision && JSON.stringify(row?.value)!==JSON.stringify(entry.value)){
            if(name!=='have' || !row || !entry.base){conflict=true;continue}
            const value=mergeCollectionProgress(entry.base,entry.value,row.value);
            entry={value,revision:row.revision,base:row.value,dirty:true};
          }
          const result=JSON.stringify(row?.value)===JSON.stringify(entry.value)?row:await request('PUT',{name,value:entry.value,revision:entry.revision});
          const latest=read(name);
          const value=name==='have' && entry.value!==initialValue
            ? mergeCollectionProgress(initialValue,latest.value,entry.value)
            : latest.value;
          refresh ||= JSON.stringify(value)!==JSON.stringify(latest.value);
          save(name,{value,revision:result.revision,base:entry.value,dirty:JSON.stringify(value)!==JSON.stringify(entry.value)});
        } else if(row && row.revision!==entry?.revision){
          save(name,{value:row.value,revision:row.revision,dirty:false});refresh=true;
        }
      }
      label(conflict?'ข้อมูลชนกับอุปกรณ์อื่น · เลือกค่าที่ต้องการเก็บ':'ซิงก์แล้ว');
      document.getElementById('syncConflict').hidden=!conflict;
      if(!conflict) { conflictPanel.hidden=true; conflictPanel.replaceChildren(); }
      if(refresh) location.reload();
    } catch (error) {label(error.message==='409'?'ข้อมูลถูกแก้จากอุปกรณ์อื่น · รอตรวจสอบอีกครั้ง':'ซิงก์ไม่สำเร็จ · เก็บการแก้ไขในเครื่องแล้ว')}
    finally{busy=false}
  }
  const conflictPanel=document.createElement('div');
  conflictPanel.hidden=true;
  document.getElementById('resolveSync').after(conflictPanel);
  function fields(name,value){
    if(name==='have') return Object.entries(value||{}).flatMap(([set,items])=>Object.entries(items).map(([id,checked])=>[set+'/'+id,checked]));
    if(name==='checklist') return Object.entries(value||{});
    return [[name,value]];
  }
  function fieldLabel(name,key){
    if(name==='checklist') return DATA.items[key]?.n || key;
    if(name!=='have') return key;
    const [tier,set,item]=key.split(/[-/]/).map(Number);
    const group=DATA.coll[tier];
    return (group?.tier||tier)+' '+(set+1)+' · '+(group?.sets[set]?.items[item]?.n||key);
  }
  document.getElementById('resolveSync').onclick=async()=>{
    try {
      const rows=await request('GET');
      conflictPanel.replaceChildren();
      conflictPanel.hidden=false;
      for(const row of rows){
        const entry=read(row.name);
        if(!entry?.dirty || entry.revision===row.revision) continue;
        const local=new Map(fields(row.name,entry.value));
        const cloud=new Map(fields(row.name,row.value));
        const group=document.createElement('fieldset');
        const legend=document.createElement('legend');
        legend.textContent=row.name;
        group.append(legend);
        const picks=[];
        const nested=row.name==='have'||row.name==='checklist';
        for(const key of new Set([...local.keys(),...cloud.keys()])){
          const a=local.get(key)??(nested?false:undefined), b=cloud.get(key)??(nested?false:undefined);
          if(JSON.stringify(a)===JSON.stringify(b))continue;
          const line=document.createElement('label');
          const choose=document.createElement('select');
          const display=v=>typeof v==='boolean'?(v?'ติ๊กแล้ว':'ยังไม่ติ๊ก'):JSON.stringify(v);
          choose.add(new Option('เลือกค่า',''));
          choose.add(new Option('เครื่องนี้ · '+display(a),'local'));
          choose.add(new Option('ข้อมูลกลาง · '+display(b),'cloud'));
          line.append(fieldLabel(row.name,key)+' ',choose);
          group.append(line,document.createElement('br'));
          picks.push({key,a,b,choose});
        }
        const apply=document.createElement('button');
        apply.textContent='บันทึกค่าที่เลือก';
        apply.onclick=()=>{
          if(picks.some(p=>!p.choose.value)){label('เลือกค่าให้ครบก่อนบันทึก');return}
          if(JSON.stringify(read(row.name))!==JSON.stringify(entry)){label('ข้อมูลในเครื่องเปลี่ยนแล้ว · เปิดรายการขัดแย้งใหม่');return}
          let value=structuredClone(row.value);
          for(const {key,a,b,choose} of picks){
            const selected=choose.value==='local'?a:b;
            if(row.name==='have'){const [set,item]=key.split('/');(value[set]||={})[item]=selected;}
            else if(row.name==='checklist') value[key]=selected;
            else value=selected;
          }
          save(row.name,{value,revision:row.revision,base:row.value,dirty:true});
          location.reload();
        };
        group.append(apply);
        conflictPanel.append(group);
      }
    } catch {label('โหลดข้อมูลกลางไม่สำเร็จ')}
  };
  window.addEventListener('online',sync);setInterval(sync,15000);setTimeout(sync,0);
  return {get:(k,d)=>read(k)?.value??d,set};
})();
