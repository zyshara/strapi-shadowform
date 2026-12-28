'use strict';
const { randomUUID } = require('node:crypto');
const policy = require('./raid-policy');
const windowPolicy = require('./raid-window');
const denied = {saved:false};
const normalize = name => name.trim().replace(/\s+/g,' ').toLowerCase();

function notes(input) {
  const {description='',officerNotes=''} = input;
  if ([description,officerNotes].some(v=>typeof v !== 'string' || v.length > 2000)) return null;
  return {description:description.trim(),officerNotes:officerNotes.trim()};
}

async function manage({action,input,event,signups,raids}) {
  const settings = event.settings;
  const template = policy.templates[settings?.template];
  if (!template) return denied;
  if (action === 'cancel') {
    if (input.confirm !== 'cancel') return denied;
    await raids.update({where:{id:event.id},data:{settings:{...settings,cancelled:true}}});
    return {saved:true,key:event.raidKey};
  }
  if (action === 'manual') {
    const {name,characterClass,role,spec} = input;
    if (typeof name !== 'string' || !name.trim() || name.length > 64 || !policy.roles.includes(role) ||
        !policy.specsFor({characterClass}).length || typeof spec !== 'string' || spec.length > 48) return denied;
    const actor = 'manual:' + normalize(name);
    if (signups.some(s=>normalize(s.name) === normalize(name))) return {saved:false,reason:'alreadySigned'};
    signups.push({actor,id:randomUUID(),manual:true,guest:input.guest === 'on',name:name.trim(),
      characterClass,role,spec:spec.trim() || 'Unspecified',status:'Available'});
  } else if (action === 'remove') {
    const index = signups.findIndex(s=>s.id === input.id);
    if (index < 0 || input.confirm !== 'remove') return denied;
    signups.splice(index,1);
    if(settings.draft)settings.draft=settings.draft.filter(s=>s.id!==input.id);
  } else if (action === 'compose' || action === 'draft') {
    const occupied = new Set(), duties = new Set();
    for (const [i,row] of signups.entries()) {
      const position = input['slot'+i], choice = input['choice'+i];
      if (!/^(0|[1-9]\d?|bench)$/.test(position) || +position > template.size) return denied;
      const slot = Number(position) || 0;
      if (slot && occupied.has(slot)) return denied;
      if (slot) occupied.add(slot);
      const assignment = slot ? choice : position === 'bench' ? 'bench' : null;
      if (slot && !['primary','flex'].includes(choice)) return denied;
      if (assignment && !policy.present(row.status)) return denied;
      if ((row.assignment || null) !== assignment) {
        row.confirmed = false;
        row.ticket = slot && !row.manual ? randomUUID() : null;
      }
      row.assignment = assignment;
      row.slot = slot;
      row.group = slot ? Math.ceil(slot/5) : null;
      const duty = slot && input['duty'+i] || '';
      if (duty && (!['Main Tank','Off Tank'].includes(duty) || policy.seat(row)?.role !== 'Tank' || duties.has(duty)))
        return {saved:false,reason:'duty'};
      if (duty) duties.add(duty);
      row.duty = duty;
    }
    if (!policy.fits(template,signups)) return {saved:false,reason:'capacity'};
    if (action === 'draft') {
      const draft=signups.filter(s=>s.assignment).map(({id,slot,assignment,duty})=>({id,slot,assignment,duty}));
      const updated=await raids.update({where:{id:event.id},data:{settings:{...settings,draft}}});
      return {saved:true,key:event.raidKey,revision:new Date(updated.updatedAt).toISOString()};
    }
    const reason = await windowPolicy.conflict(raids,event,signups);
    if(reason) return {saved:false,reason};
    if(Date.now()>=windowPolicy.due(event) && signups.some((s,i)=>policy.seat(s)&&!s.manual&&s.assignment!==event.signups[i].assignment))
      return {saved:false,reason:'expired'};
    settings.draft=null;
    settings.published=true;
  } else return denied;
  await raids.update({where:{id:event.id},data:{signups,settings}});
  return {saved:true,key:event.raidKey};
}
module.exports = {manage,notes};
