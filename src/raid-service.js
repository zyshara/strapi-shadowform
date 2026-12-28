'use strict';
const { randomUUID } = require('node:crypto');
const policy = require('./raid-policy');
const management = require('./raid-management');
const windows = require('./raid-window');
const legacy = { visibility: 'Guild-only', attendance: true, minutes: 0 };
const denied = { saved: false };
const closes = (event, cfg) => Date.parse(event.startsAt) - cfg.minutes * 60000;

module.exports = ({ strapi, raids, guildByKey, active, capabilities, canPlan, membership, matches, characters, kdenKey }) => {
  async function viewer(account, guild, chars) {
    const explicit = await membership(guild, account);
    const ids = matches(new Set(chars.map(c => c.blizzardId)), guild);
    return { ids, explicit: Boolean(explicit), manager: capabilities(account.accountKey,guild,ids,explicit).canManage };
  }

  async function calendar(account, chars, preview = null) {
    const events = await raids.findMany({
      where: { startsAt: { $gt: new Date(Date.now() - 30 * 86400000).toISOString() } },
      populate: { guild: true }, orderBy: { startsAt: 'asc' },
    });
    const groups = new Map();
    const result = [], viewers = new Map();
    for (const event of events) {
      const { guild } = event;
      if (!guild || (preview && guild.guildKey!==preview.key)) continue;
      if (preview) {
        viewers.set(guild.id,{ids:new Set([preview.id]),explicit:false,manager:preview.manager});
        // Simulate ownership only in this render. Never return a real confirmation ticket.
        event.signups=event.signups.map(row=>row.id===preview.id
          ? {...row,actor:account.accountKey,ticket:row.ticket?'preview':undefined} : row);
      }
      if (!viewers.has(guild.id)) viewers.set(guild.id, await viewer(account, guild, chars));
      const { ids, explicit, manager } = viewers.get(guild.id);
      const cfg = event.settings || legacy;
      const choices = policy.eligibility(cfg, chars, ids, explicit);
      const signed = event.signups.some(r => r.actor === account.accountKey);
      const past = Date.parse(event.startsAt) <= Date.now();
      if (past && !manager) {
        if ((!ids.size && !explicit) || cfg.cancelled ||
            !['Guild-only','Public','PUG-friendly'].includes(cfg.visibility)) continue;
        // History carries only display fields, never management or signup credentials.
        result.push({
          guildKey:guild.guildKey, guildName:guild.name, key:event.raidKey, title:event.title,
          startsAt:event.startsAt, past:true, open:false, manager:false, attendance:true,
          visibility:cfg.visibility, description:cfg.description, template:policy.templates[cfg.template],
          choices:[], signups:event.signups.map(({name,characterClass,group,slot,msRole,duty,role,spec,attended}) =>
            ({name,characterClass,group,slot,msRole,duty,role,spec,attended})),
        });
        continue;
      }
      if (!manager && !signed && !choices.length && !['Public','PUG-friendly'].includes(cfg.visibility)) continue;
      const close = closes(event, cfg);
      const siblings = events.filter(other => policy.samePool(event, other));
      function otherRuns(actor) {
        return siblings.flatMap(other => {
          const entry = other.signups.find(r => r.actor === actor);
          if (!entry) return [];
          const ended = Date.parse(other.startsAt) <= Date.now();
          return [{ title: other.title, startsAt: other.startsAt, key: ended && !manager ? null : other.raidKey,
            status: entry.status, placed: policy.holds(entry, other) }];
        });
      }
      result.push({
        guildKey: guild.guildKey, guildName: guild.name, key: event.raidKey, title: event.title,
        startsAt: event.startsAt, deadline: new Date(close).toISOString(), open: !cfg.cancelled && Date.now() < close, past, cancelled:Boolean(cfg.cancelled), description:cfg.description,
        duration:cfg.duration || 180, icon:cfg.icon || '🌺', hours:cfg.hours || 0,
        confirmMinutes:cfg.confirmMinutes ?? (cfg.hours ?? 0)*60,
        confirmBy:new Date(windows.due(event)).toISOString(),
        visibility: cfg.visibility, templateKey: cfg.template, attendance: true, manager,
        ...(manager ? { pool:policy.week(event.startsAt),draft:cfg.draft,published:cfg.published || event.signups.some(s=>s.assignment),officerNotes:cfg.officerNotes, invites: cfg.guests || [], revision: new Date(event.updatedAt).toISOString() } : {}),
        template: policy.templates[cfg.template], choices: choices.map(c => ({
          id: c.blizzardId, name: policy.nameOf(c), specs: policy.specsFor(c),
        })),
        signups: policy.placements(event).map(({ actor, id, ticket, ...row }) => ({
          ...row, ...(manager && !preview ? {link:groups.get(actor) || groups.set(actor,groups.size+1).get(actor)} : {}), ...(manager || actor === account.accountKey ? { otherRuns: otherRuns(actor) } : {}),
          mine: actor === account.accountKey, ...(manager || actor === account.accountKey ? { id } : {}),
          ...(actor === account.accountKey && ticket ? { ticket } : {}),
        })),
      });
    }
    return result;
  }

  async function raidAction(actor, action, input) {
    const account = await active(actor);
    if (action === 'create') {
      const key = input.guildKey || kdenKey;
      if (typeof key !== 'string') return denied;
      const guild = await guildByKey(key);
      if (!await canPlan(account,guild)) return denied;
      const cfg = policy.settings(input);
      const timing=windows.timing(input);
      if(!timing)return denied;
      const notes = management.notes(input);
      if (!notes) return denied;
      if (!cfg || !(Date.parse(input.startsAt) > Date.now()) || typeof input.title !== 'string' ||
          !input.title.trim() || input.title.length > 80) return denied;
      if (closes(input, cfg) <= Date.now()) return { saved: false, reason: 'deadline' };
      const raidKey = randomUUID();
      await raids.create({ data: { raidKey, guild: guild.id, settings: {...cfg,...notes,...timing}, startsAt: input.startsAt,
        title: input.title.trim(), signups: [] } });
      return { saved: true, key: raidKey };
    }
    if (typeof input.key !== 'string') return denied;
    const target = await raids.findOne({ where: { raidKey: input.key }, populate: { guild: true } });
    if (!target?.guild) return denied;
    return strapi.db.transaction(async ({ trx }) => {
      // Serialize cross-guild calendar writes in a consistent order before reading seats.
      await trx('sf_guilds').orderBy('id').forUpdate().first();
      await trx('sf_guilds').where({ id: target.guild.id }).forUpdate().first();
      const event = await raids.findOne({ where: { raidKey: input.key }, populate: { guild: true } });
      if (!event?.guild) return denied;
      const cfg = event.settings || legacy;
      const past = Date.parse(event.startsAt) <= Date.now();
      const signups = event.signups.map(row => ({ ...row }));
      if (cfg.cancelled) return denied;
      if (['draft','compose','manual','remove','cancel'].includes(action)) {
        if (past || (!await canPlan(account,event.guild))) return denied;
        if (input.revision !== new Date(event.updatedAt).toISOString()) return {saved:false,reason:'stale'};
        return management.manage({action,input,event,signups,raids,characters,matches});
      }
      if (action === 'edit') {
        if (!await canPlan(account,event.guild)) return denied;
        if (input.revision !== new Date(event.updatedAt).toISOString()) return { saved:false, reason:'stale' };
        const start = Date.parse(input.startsAt);
        if (!Number.isFinite(start) || (start <= Date.now()) !== past ||
            typeof input.title !== 'string' || !input.title.trim() || input.title.length > 80 ||
            !/^\d{1,5}$/.test(input.deadline) || +input.deadline > 10080) return denied;
        const settings = signups.length || past ? { ...cfg, minutes:+input.deadline } : policy.settings(input);
        const notes = management.notes(input);
        if (!settings || !notes) return denied;
        const timing=windows.timing(input,cfg);
        if(!timing)return denied;
        Object.assign(settings,notes,timing);
        if(!past){
          const reason=await windows.conflict(raids,{...event,startsAt:input.startsAt,settings},signups);
          if(reason)return {saved:false,reason};
        }
        if (start !== Date.parse(event.startsAt) && !past) {
          if(signups.some(s=>policy.seat(s)&&!s.manual)&&windows.due({...event,startsAt:input.startsAt,settings})<=Date.now())return {saved:false,reason:'expired'};
          for (const row of signups.filter(s=>policy.seat(s)&&!s.manual)) {
            row.confirmed = false;
            row.ticket = randomUUID();
          }
        }
        await raids.update({ where:{ id:event.id }, data:{ title:input.title.trim(), startsAt:input.startsAt, settings, signups } });
        return { saved:true, key:event.raidKey };
      }
      if (action === 'roster') {
        if (!past || (!await canPlan(account,event.guild))) return denied;
        if (input.revision !== new Date(event.updatedAt).toISOString()) return { saved:false, reason:'stale' };
        const size = policy.templates[cfg.template]?.size;
        if (!size) return denied;
        const occupied = new Set();
        for (const [i,row] of signups.entries()) {
          const mark = input['mark'+i], slot = Number(input['slot'+i]);
          const ms = input['ms'+i];
          if (ms !== undefined && !['', ...policy.roles, 'Main Tank', 'Off Tank'].includes(ms)) return denied;
          if (ms !== undefined) row.msRole = ms;
          if (!['Present','Late','Absent','Excused','Unmarked'].includes(mark) ||
              !Number.isInteger(slot) || slot < 0 || slot > size || (slot && occupied.has(slot))) return denied;
          if (slot) occupied.add(slot);
          row.attended = mark;
          row.slot = slot;
          row.group = slot ? Math.ceil(slot/5) : null;
        }
        await raids.update({ where:{ id:event.id }, data:{ signups } });
        return { saved:true, key:event.raidKey };
      }
      if (action === 'place' || action === 'attendance') {
        if (!await canPlan(account,event.guild)) return denied;
        const row = signups.find(r => r.id === input.id);
        if (!row) return denied;
        if (action === 'place') {
          if (past || !policy.present(row.status) ||
              !['primary', 'flex', 'bench', 'release'].includes(input.assignment)) return denied;
          const next = input.assignment === 'release' ? null : input.assignment;
          if(next && next!=='bench' && Date.now()>=windows.due(event))return denied;
          if (next !== row.assignment) {
            row.assignment = next;
            row.duty = null; row.slot = null; row.group = null;
            row.confirmed = false;
            row.ticket = policy.seat(row) ? randomUUID() : null;
          }
          const reason=await windows.conflict(raids,event,signups);
          if(reason)return {saved:false,reason};
          if (policy.seat(row) && !policy.fits(policy.templates[cfg.template], signups)) {
            return { saved: false, reason: 'capacity' };
          }
        } else {
          if (!past || !['Present','Late','Absent','Excused','Unmarked'].includes(input.mark)) return denied;
          row.attended = input.mark;
        }
      } else {
        if (past) return denied;
        const idx = signups.findIndex(r => r.actor === actor && (input.id ? r.id===input.id : input.ticket ? r.ticket===input.ticket : true));
        if(action==='decline'){
          const row=signups[idx];
          if(!row || !row.ticket || row.ticket!==input.ticket || !policy.seat(row))return denied;
          Object.assign(row,{assignment:null,slot:0,group:null,duty:null,confirmed:false,ticket:null,status:'Declined'});
        } else if (action === 'withdraw' && idx >= 0 && !policy.seat(signups[idx])) signups.splice(idx, 1);
        else if (action === 'confirm') {
          const row = signups[idx];
          if (!row || !policy.seat(row) || row.confirmed || !row.ticket || row.ticket !== input.ticket) return denied;
          if (!policy.fits(policy.templates[cfg.template], signups)) return { saved: false, reason: 'capacity' };
          if(Date.now()>=windows.due(event))return {saved:false,reason:'expired'};
          const reason=await windows.conflict(raids,event,signups);
          if(reason)return {saved:false,reason};
          row.confirmed = true;
        } else if (action === 'signup' && Date.now() < closes(event, cfg)) {
          if (signups[idx]?.assignment) return denied;
          const chars = await characters.findMany({ where: { account: { id: account.id }, current: true,
            identity: { account: { id: account.id }, provider: 'battlenet' }, level: 60, gameVersion: 'forever', region: 'us' } });
          const { ids, explicit } = await viewer(account, event.guild, chars);
          const character = policy.eligibility(cfg, chars, ids, explicit).find(c => c.blizzardId === input.id);
          if (!character || signups.some(r => r.id === input.id && r.actor !== actor)) return denied;
          const row = policy.signup(input, character, !ids.has(input.id) && !explicit);
          if (!row || signups.some(s=>s.manual && s.name.toLowerCase() === row.name.toLowerCase())) return denied;
          row.actor = actor;
          if (idx === -1) signups.push(row); else signups[idx] = row;
        } else return denied;
      }
      // A previously drafted spot must not reappear after withdrawal or a decline.
      if(cfg.draft && ['decline','withdraw','signup'].includes(action)){
        const affected=action==='decline'?event.signups.find(s=>s.ticket===input.ticket)?.id:
          input.id || event.signups.find(s=>s.actor===actor)?.id;
        cfg.draft=cfg.draft.filter(s=>s.id!==affected);
      }
      await raids.update({ where: { id: event.id }, data: { signups,settings:cfg } });
      return { saved: true, key: event.raidKey };
    });
  }
  return { calendar, raidAction };
};
