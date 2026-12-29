'use strict';
const { randomUUID } = require('node:crypto');
const {resolveSpec,compatibleRole}=require('./forever-specs');
const policy = require('./raid-policy');
const windowPolicy = require('./raid-window');
const denied = {saved:false};
const normalize = name => name.trim().replace(/\s+/g,' ').toLowerCase();

function notes(input) {
  const {description='',officerNotes=''} = input;
  if ([description,officerNotes].some(v=>typeof v !== 'string' || v.length > 2000)) return null;
  return {description:description.trim(),officerNotes:officerNotes.trim()};
}

// Do not accept account ownership, names or classes from the organizer.
async function invitees({input,event,signups,characters,matches,publish}) {
  let additions;
  try { additions=JSON.parse(input.additions ?? '[]'); } catch { return denied; }
  if (!Array.isArray(additions) || additions.length>100) return denied;
  const profiles=JSON.parse(input.verifiedAdditions||'[]');
  const ids=new Set(signups.map(s=>s.id));
  const names=new Set(signups.map(s=>normalize(s.name)));
  for (const item of additions) {
    if (!item || typeof item.id!=='string' || ids.has(item.id)) return denied;
    if(item.manual===true){
      const {name,characterClass,role,spec}=item;
      if(typeof name!=='string'||!name.trim()||name.length>64||names.has(normalize(name))||
        !policy.roles.includes(role)||!policy.specsFor(item).length||
        (spec!=='Unspecified'&&!resolveSpec(characterClass,spec,role))||
        !/^(bench|[1-9]\d?)$/.test(input['slot'+signups.length]))return denied;
      const verified=profiles.find(p=>p.id===item.lookup&&p.id===item.id&&p.characterClass===characterClass&&normalize(p.name)===normalize(name));
      if(item.lookup?!verified:!/^guest:[a-f0-9-]{36}$/.test(item.id))return denied;
      ids.add(item.id);names.add(normalize(name));
      signups.push({id:item.id,name:name.trim(),characterClass,role,spec,actor:'manual:'+normalize(name),
        status:'Available',guest:true,manual:true,...(verified?{verifiedProfile:true}:{})});
      continue;
    }
    const c=event.guild.roster?.find(m=>m.id===item.id);
    if (!c || !matches(new Set([c.id]),event.guild).size) return {saved:false,reason:'membership'};
    if (names.has(normalize(c.name)) || !policy.roles.includes(item.role) ||
        !policy.specsFor(c).includes(item.spec) || !compatibleRole(c.characterClass,item.spec,item.role)) return denied;
    if(event.settings.visibility==='Invite-only' && !event.settings.guests.includes(normalize(c.name)))
      return {saved:false,reason:'invites'};
    const index=signups.length;
    if(!/^(bench|[1-9]\d?)$/.test(input['slot'+index]))return denied;
    const row={id:c.id,name:c.name,characterClass:c.characterClass,status:'Invited',
      role:item.role,spec:item.spec,guest:false};
    ids.add(c.id);names.add(normalize(c.name));signups.push(row);
  }
  if(publish && additions.some(a=>!a.manual)){
    const linked=await characters.findMany({where:{blizzardId:{$in:additions.map(a=>a.id)},
      gameVersion:'forever',region:'us',current:true,level:60,identity:{provider:'battlenet'}},
      populate:{account:{populate:{cmsUser:true}},identity:{populate:{account:true}}}});
    for(const row of signups.slice(event.signups.length)){
      if(row.manual)continue;
      const owners=linked.filter(c=>c.blizzardId===row.id && c.account?.accountKey &&
        c.identity?.account?.id===c.account.id && !c.account.blocked && !c.account.cmsUser?.blocked);
      if(owners.length!==1)return {saved:false,reason:'unlinked',id:row.id};
      row.actor=owners[0].account.accountKey;
    }
  }
  return null;
}

// The web service supplies an API-verified ID, never an account or a ticket.
async function linkGuests(event,signups,input,characters){
 const candidates=signups.filter((r,i)=>r.manual&&r.verifiedProfile&&
   /^(bench|[1-9]\d?)$/.test(input['slot'+i]));
 if(!candidates.length)return;
 const owners=await characters.findMany({where:{blizzardId:{$in:candidates.map(r=>r.id)},current:true,
   level:60,region:'us',gameVersion:'forever',identity:{provider:'battlenet'}},
   populate:{account:{populate:{cmsUser:true}},identity:{populate:{account:true}}}});
 for(const r of candidates){
   const cfg=event.settings;
   if(!['Public','PUG-friendly'].includes(cfg.visibility)&&
     !(cfg.visibility==='Invite-only'&&cfg.guests?.includes(normalize(r.name))))continue;
   const linked=owners.filter(c=>c.blizzardId===r.id&&c.account?.accountKey&&c.identity?.account?.id===c.account.id&&
     !c.account.blocked&&!c.account.cmsUser?.blocked);
   if(linked.length!==1)continue;
   r.actor=linked[0].account.accountKey;
   r.manual=false;
   r.assignment=null;
 }
}
async function manage({action,input,event,signups,raids,characters,matches,save}) {
  const settings = event.settings;
  const template = policy.templates[settings?.template];
  if (!template) return denied;
  if (action === 'cancel') {
    const cancelReason=typeof input.reason==='string'?input.reason.trim():'';
    if (input.confirm !== 'cancel' || !cancelReason || cancelReason.length>500) return denied;
    await save({where:{id:event.id},data:{settings:{...settings,cancelled:true,cancelReason}}});
    return {saved:true,key:event.raidKey};
  }
  if (action === 'manual') {
    const {name,characterClass,role,spec} = input;
    if (typeof name !== 'string' || !name.trim() || name.length > 64 || !policy.roles.includes(role) ||
        !policy.specsFor({characterClass}).length || typeof spec !== 'string' || spec.length > 48 || !compatibleRole(characterClass,spec.trim(),role)) return denied;
    const actor = 'manual:' + normalize(name);
    if (signups.some(s=>normalize(s.name) === normalize(name))) return {saved:false,reason:'alreadySigned'};
    if(input.verifiedGuest && (!/^\d+$/.test(input.verifiedGuest)||signups.some(s=>s.id===input.verifiedGuest)))return denied;
    signups.push({actor,id:input.verifiedGuest||randomUUID(),...(input.verifiedGuest?{verifiedProfile:true}:{}),manual:true,guest:input.guest === 'on',name:name.trim(),
      characterClass,role,spec:spec.trim() || 'Unspecified',status:'Available'});
  } else if (action === 'remove') {
    const index = signups.findIndex(s=>s.id === input.id);
    if (index < 0 || input.confirm !== 'remove') return denied;
    signups.splice(index,1);
    if(settings.draft)settings.draft=settings.draft.filter(s=>s.id!==input.id);
  } else if (action === 'compose' || action === 'draft') {
    const error=await invitees({input,event,signups,characters,matches,publish:action==='compose'});
    if(error)return error;
    if(action==="compose")await linkGuests(event,signups,input,characters);
    const occupied = new Set(), duties = new Set();
    let newRequest=false;
    for (const [i,row] of signups.entries()) {
      const position = input['slot'+i], choice = input['choice'+i];
      if (!/^(0|[1-9]\d?|bench)$/.test(position) || +position > template.size) return denied;
      const slot = Number(position) || 0;
      if (slot && occupied.has(slot)) return denied;
      if (slot) occupied.add(slot);
      const assignment = slot ? choice : position === 'bench' ? 'bench' : null;
      if (slot && !['primary','flex'].includes(choice)) return denied;
      if (assignment && !policy.present(row.status)) return denied;
      const before=policy.seat(row);
      delete row.override;
      if(input['override'+i]){
        if(!slot || choice!=='primary')return denied;
        let pick;
        try {pick=JSON.parse(input['override'+i]);}catch{return denied;}
        if(!pick || pick.accepted!==true || !policy.roles.includes(pick.role) ||
          !resolveSpec(row.characterClass,pick.spec,pick.role))return denied;
        if((pick.spec===row.spec && pick.role===row.role) || (pick.spec===row.flexSpec && pick.role===row.flexRole))return denied;
        row.override={role:pick.role,spec:pick.spec};
      }
      const after=policy.seat({...row,assignment});
      if ((row.assignment || null) !== assignment || before?.spec!==after?.spec || before?.role!==after?.role) {
        if(slot&&!row.manual)newRequest=true;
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
      const draft=signups.flatMap(({id,slot,assignment,duty,override,name,characterClass,role,spec,manual,verifiedProfile},i)=>
        assignment ? [{id,slot,assignment,duty,...(override?{override}:{}),...(i>=event.signups.length ? {invited:true,name,characterClass,role,spec,...(manual?{manual:true,lookup:verifiedProfile?id:undefined}:{})} : {})}] : []);
      const updated=await raids.update({where:{id:event.id},data:{settings:{...settings,draft}}});
      return {saved:true,key:event.raidKey,revision:new Date(updated.updatedAt).toISOString()};
    }
    const reason = await windowPolicy.conflict(raids,event,signups);
    if(reason) return {saved:false,reason};
    if(Date.now()>=windowPolicy.due(event) && newRequest)
      return {saved:false,reason:'expired'};
    // Releasing a planner invitation does not make the player a volunteer.
    signups=signups.filter(s=>s.status!=='Invited'||s.assignment);
    settings.draft=null;
    settings.published=true;
  } else return denied;
  await save({where:{id:event.id},data:{signups,settings}});
  return {saved:true,key:event.raidKey};
}
module.exports = {manage,notes};
