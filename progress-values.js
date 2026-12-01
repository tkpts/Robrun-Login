function validPlannerValue(name,value) {
  const record=v=>v && typeof v==='object' && !Array.isArray(v);
  if(name==='have') return record(value) && Object.entries(value).every(([k,v])=>/^\d+-\d+$/.test(k) && record(v) && Object.entries(v).every(([i,b])=>/^\d+$/.test(i) && typeof b==='boolean'));
  if(name==='checklist') return record(value) && Object.entries(value).every(([k,b])=>/^[a-zA-Z0-9_]{1,100}$/.test(k) && !Object.hasOwn(Object.prototype,k) && typeof b==='boolean');
  if(name==='sel') return Array.isArray(value) && value.length<1000 && value.every(v=>typeof v==='string' && v.length<150);
  if(name==='clevel') return Number.isInteger(value) && value>=0 && value<=100;
  return ['tab','cview','livemode','scanview'].includes(name) && typeof value==='string' && /^[a-z]{1,16}$/.test(value);
}
if(typeof module!=='undefined') module.exports=validPlannerValue;
