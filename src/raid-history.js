'use strict';
const {randomUUID}=require('node:crypto');
const {compatibleRole}=require('./forever-specs');
const policy=require('./raid-policy');
const normalize=name=>name.trim().replace(/\s+/g,' ').toLowerCase();

// Existing characters keep their original identity. Resolve new guild members on the server.
function archiveRows(event,raw,matches,verified=[]){
  const size=policy.templates[event.settings?.template]?.size;
  let rows;
  try { rows=JSON.parse(raw); } catch { return null; }
  if(!size || !Array.isArray(rows) || rows.length>Math.max(event.signups.length,200))return null;
  const slots=new Set(), ids=new Set(), names=new Set(), output=[];
  for(const item of rows){
    if(!item || !Number.isInteger(item.slot) || item.slot<0 || item.slot>size || (item.slot && slots.has(item.slot)))return null;
    if(!['Present','Late','Absent','Excused','Unmarked'].includes(item.mark))return null;
    if(typeof item.role!=='string'||typeof item.spec!=='string')return null;
    slots.add(item.slot);
    let row;
    if(item.source==='existing'){
      const original=event.signups[item.index];
      if(!Number.isInteger(item.index)||!original)return null;
      row={...original};
    }else if(item.source==='guild'){
      const member=event.guild.roster?.find(c=>c.id===item.id);
      if(!member || !matches(new Set([member.id]),event.guild).size)return null;
      row={id:member.id,name:member.name,characterClass:member.characterClass,status:'Available'};
    }else if(item.source==='manual'){
      if(typeof item.name!=='string'||!item.name.trim()||item.name.length>64||!policy.specsFor(item).length)return null;
      const profile=verified.find(c=>c.id===item.lookup&&normalize(c.name)===normalize(item.name)&&c.characterClass===item.characterClass);
      if(item.lookup&&!profile)return null;
      row={id:profile?.id||randomUUID(),name:profile?.name||item.name.trim(),characterClass:item.characterClass,manual:true,guest:true,status:'Available'};
    }else return null;
    if(ids.has(row.id)||names.has(normalize(row.name)))return null;
    ids.add(row.id);names.add(normalize(row.name));
    const oldRole=row.msRole||row.duty||policy.seat(row)?.role||row.role||'';
    const oldSpec=row.historySpec??policy.seat(row)?.spec??row.spec??'';
    if(![...policy.roles,'Main Tank','Off Tank'].includes(item.role) && !(item.source==='existing' && oldRole===item.role))return null;
    if(item.spec && !policy.specsFor(row).includes(item.spec) && item.spec!==oldSpec)return null;
    if ((item.source!=='existing' || item.spec!==oldSpec || item.role!==oldRole) &&
        !compatibleRole(row.characterClass,item.spec,item.role))return null;
    output.push({...row,msRole:item.role,historySpec:item.spec,attended:item.mark,
      slot:item.slot,group:item.slot?Math.ceil(item.slot/5):null});
  }
  return output;
}
module.exports={archiveRows};
