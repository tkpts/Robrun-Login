(() => {
  const el=id=>document.getElementById(id);
  let reports=[];
  function filtered(){const q=el('filterFeedback').value.trim().toLowerCase();return reports.filter(r=>[r.scanned,r.correct,r.dataset].some(s=>s.toLowerCase().includes(q)))}
  function render(){
    const rows=filtered(), counts=new Map();
    for(const r of rows)counts.set(r.scanned,(counts.get(r.scanned)||0)+1);
    el('feedbackStatus').textContent=rows.length+' รายการ · เดาผิดบ่อย '+[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([id,n])=>id+' ('+n+')').join(', ');
    el('feedbackList').textContent=rows.map(r=>[r.t,r.dataset,r.scanned+' → '+r.correct,r.score].join(' · ')).join('\n');
    el('exportFeedback').disabled=!rows.length;
  }
  el('loadFeedback').onclick=async()=>{
    el('loadFeedback').disabled=true;
    try{const next=[];for(;;){const res=await fetch('/api/admin/feedback?offset='+next.length);if(!res.ok)throw Error();const page=await res.json();next.push(...page);if(page.length<100)break}reports=next;render()}
    catch{el('feedbackStatus').textContent='โหลดข้อมูลไม่สำเร็จ'}finally{el('loadFeedback').disabled=false}
  };
  el('filterFeedback').oninput=render;
  el('exportFeedback').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(filtered())]));a.download='scanner-feedback.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
})();
