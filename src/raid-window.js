'use strict';
const policy = require('./raid-policy');
const icons = Array.from('🌺🌙🔥🌊🍀🦊🐉🌸⚡🌟🍄🌴🐙💎🌈🐺🦉🦋🌵🐢🍒🌻🍍🦄');
function timing(input, old={}) {
  const duration = input.duration ?? old.duration ?? 180;
  const hours = input.hours ?? old.hours ?? 0;
  const icon = input.icon ?? old.icon ?? '🌺';
  if (!icons.includes(icon) || !/^\d{1,4}$/.test(duration) || +duration < 1 || +duration > 1440 ||
      !/^\d{1,3}$/.test(hours) || +hours > 168) return null;
  return {duration:+duration,hours:+hours,icon};
}
const due = e => Date.parse(e.startsAt)-(e.settings?.hours || 0)*3600000;
const end = e => Date.parse(e.startsAt)+(e.settings?.duration || 180)*60000;
const overlaps = (a,b) => Date.parse(a.startsAt)<end(b) && Date.parse(b.startsAt)<end(a);
const sameCharacter = (a,b) => a.id===b.id || a.name.trim().toLowerCase()===b.name.trim().toLowerCase();
async function conflict(raids,event,rows) {
  const placed=rows.filter(policy.seat);
  if (new Set(placed.map(s=>s.actor)).size!==placed.length) return 'overlap';
  if (!placed.length) return null;
  const start=Date.parse(event.startsAt);
  const runs=await raids.findMany({where:{startsAt:{
    $gt:new Date(start-8*86400000).toISOString(),$lt:new Date(start+8*86400000).toISOString()}},populate:{guild:true}});
  for(const run of runs){
    if(run.raidKey===event.raidKey || run.settings?.cancelled || !run.guild) continue;
    const pool=policy.samePool(event,run);
    const overlap=overlaps(event,run);
    if(!pool && !overlap) continue;
    for(const other of run.signups.filter(policy.seat)){
      if(pool && placed.some(s=>sameCharacter(s,other))) return 'assigned';
      if(overlap && placed.some(s=>s.actor===other.actor || sameCharacter(s,other))) return 'overlap';
    }
  }
  return null;
}
module.exports={timing,due,conflict,overlaps};
