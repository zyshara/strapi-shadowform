'use strict';

const actions = {
  autoAttendance:'Recorded attendance from confirmations',
  backfill:'Backfilled raid',history:'Edited historical roster',create:'Scheduled raid', edit:'Edited raid', roster:'Updated roster and attendance',
  compose:'Published roster', cancel:'Cancelled raid', delete:'Deleted raid', restore:'Restored raid', manual:'Added player', remove:'Removed player',
  place:'Updated placement', attendance:'Updated attendance', signup:'Updated signup',
  withdraw:'Withdrew signup', confirm:'Confirmed own spot', decline:'Declined spot',
  'confirm-player':'Confirmed on behalf of a player',
};

// Keep the audit payload separate from private notes, tickets and draft data.
function record(event, data, action, who, actor) {
  const before = event.settings || {};
  const after = data.settings || before;
  const changes = [];
  const diff = (label,a,b) => {
    if ((a ?? '') !== (b ?? '')) changes.push({label,from:a ?? '',to:b ?? ''});
  };
  if(action==='cancel')diff('Reason','',after.cancelReason);
  if (action === 'edit') {
    diff('Title',event.title,data.title);
    diff('Start',new Date(event.startsAt).toISOString(),new Date(data.startsAt).toISOString());
    for (const [key,label] of Object.entries({duration:'Duration (min)',minutes:'Signup cutoff (min)',visibility:'Visibility',template:'Instance',icon:'Icon'}))
      diff(label,before[key],after[key]);
    diff('Confirmation cutoff (min)',before.confirmMinutes ?? (before.hours || 0)*60,after.confirmMinutes ?? (after.hours || 0)*60);
    for (const key of ['description','officerNotes','guests']) {
      if (JSON.stringify(before[key] || '') !== JSON.stringify(after[key] || ''))
        changes.push({label:({description:'Description',officerNotes:'Officer notes',guests:'Guest list'})[key]+' updated'});
    }
  }
  const rows = list => new Map(list.map(s=>[s.id,s]));
  const prev=rows(event.signups || []), next=rows(data.signups || event.signups || []);
  function summary(s) {
    if (!s) return '';
    const {specLabel}=require('./forever-specs');
    const flex=s.assignment==='flex';
    const role=s.msRole || s.duty || s.override?.role || (flex?s.flexRole:s.role);
    const spec=s.historySpec??s.override?.spec??(flex?s.flexSpec:s.spec);
    return [s.status,role,specLabel(s.characterClass,spec,role),
      flex?'Main spec '+s.role+' · '+specLabel(s.characterClass,s.spec,s.role):
        s.flexSpec && 'Off spec '+s.flexRole+' · '+specLabel(s.characterClass,s.flexSpec,s.flexRole),
      s.override?"Officer override":s.assignment,s.slot && 'Slot '+s.slot,s.confirmed && 'Confirmed',s.attended].filter(Boolean).join(' · ');
  }
  for (const id of new Set([...prev.keys(),...next.keys()])) {
    const a=prev.get(id), b=next.get(id);
    diff((b || a).name,summary(a),summary(b));
  }
  const entry={at:new Date().toISOString(),who,actor,action:actions[action],changes};
  return {...after,audit:[entry,...(before.audit || [])].slice(0,200)};
}
module.exports = {record};
