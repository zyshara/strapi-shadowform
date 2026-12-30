'use strict';
const policy = require('./raid-policy');
const icons = Array.from('🌺🌙🔥🌊🍀🦊🐉🌸⚡🌟🍄🌴🐙💎🌈🐺🦉🦋🌵🐢🍒🌻🍍🦄');
function timing(input, old={}) {
  const duration = input.duration ?? old.duration ?? 180;
  // Existing raids use hours. New forms submit a single integer minute offset.
  if (input.hours != null && !/^\d{1,3}$/.test(input.hours)) return null;
  const minutes = input.confirmMinutes ?? (input.hours != null ? +input.hours * 60 :
    old.confirmMinutes ?? (old.hours ?? 0) * 60);
  const icon = input.icon ?? old.icon ?? '🌺';
  if (!icons.includes(icon) || !/^\d{1,4}$/.test(duration) || +duration < 1 || +duration > 1440 ||
      !/^\d{1,5}$/.test(minutes) || +minutes > 10080) return null;
  return {duration:+duration,confirmMinutes:+minutes,hours:+minutes/60,icon};
}
const due = e => Date.parse(e.startsAt)-(e.settings?.confirmMinutes ?? (e.settings?.hours ?? 0)*60)*60000;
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
    if(run.raidKey===event.raidKey || run.settings?.cancelled || run.settings?.backfill || !run.guild) continue;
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
module.exports={timing,due,end,conflict,overlaps};
