'use strict';

const { randomUUID } = require('node:crypto');

// Internal only. Actor IDs must come from a verified session and subjects
// from a provider callback. Never pass request bodies directly to this service.
module.exports = ({ strapi }) => {
  const query = kind => strapi.db.query(`api::sf-${kind}.sf-${kind}`);
  const accounts = query('account');
  const characters = query('character');
  const identities = query('identity');
  const guilds = query('guild');
  const raids = query('raid');
  const memberships = query('membership');
  const kdenKey = 'forever:us:35728';
  function matches(ownedIds, guild) {
    if (!/^forever:us:\d+$/.test(guild.guildKey) || !Array.isArray(guild.roster) ||
        !(Date.parse(guild.syncedAt) >= Date.now() - 3600000)) return new Set();
    return new Set(guild.roster.filter(c => c.id && ownedIds.has(c.id)).map(c => c.id));
  }
  async function verifiedIds(account, guild) {
    const owned = await characters.findMany({ where: {
      account: { id: account.id }, identity: { account: { id: account.id }, provider: 'battlenet' },
      gameVersion: 'forever', region: 'us', current: true, level: 60,
    }, select: ['blizzardId'] });
    return matches(new Set(owned.map(c => c.blizzardId)), guild);
  }
  const betaGuilds = [kdenKey, 'forever:us:31476'];
  async function eligible(ids) {
    const rows = await guilds.findMany({where:{guildKey:{$in:betaGuilds}}});
    return rows.some(guild=>matches(ids,guild).size>0);
  }
  const owner = key => Boolean(key) && key === process.env.SF_PLANNER_OWNER_ID;

  function identityKey(provider, subject) {
    if (!['discord', 'battlenet'].includes(provider) ||
        typeof subject !== 'string' || !/^[0-9]{1,32}$/.test(subject)) {
      throw new Error('Invalid identity');
    }
    return provider + ':' + subject;
  }
  async function active(accountKey) {
    if (typeof accountKey !== 'string' || !accountKey) throw new Error('Inactive account');
    const account = await accounts.findOne({
      where: { accountKey, blocked: false }, populate: { cmsUser: { select: ['blocked'] } },
    });
    if (!account || account.cmsUser?.blocked) throw new Error('Inactive account');
    return account;
  }
  async function requireOwner(actor) {
    await active(actor);
    if (!owner(actor)) throw new Error('Owner required');
  }
  async function guildByKey(guildKey) {
    if (typeof guildKey !== 'string' || !guildKey) throw new Error('Unknown guild');
    const guild = await guilds.findOne({ where: { guildKey } });
    if (!guild) throw new Error('Unknown guild');
    return guild;
  }
  const membership = (guild, account) => memberships.findOne({
    where: { membershipKey: guild.guildKey + ':' + account.accountKey },
  });
  const grant = (guild, account, role) => memberships.create({ data: {
    guild: guild.id, account: account.id, role,
    membershipKey: guild.guildKey + ':' + account.accountKey,
  } });
  const attach = (account, provider, providerSubject) => identities.create({ data: {
    account: account.id, provider, providerSubject,
    accountProvider: account.accountKey + ':' + provider,
  } });
  function accessFor(guild,row) {
    if (row.guildMaster) return 'Guild Master';
    if (row.officer) return 'Officer';
    return guild.leadership?.[row.id]?.editor ? 'Planner Editor' : 'Member';
  }
  function capabilities(actor,guild,ids,explicit) {
    const mine = (guild.roster || []).filter(row=>ids.has(row.id));
    const canGrant = owner(actor) || mine.some(row=>row.guildMaster);
    const roles = mine.map(row=>accessFor(guild,row));
    const edit = canGrant || explicit?.role === 'admin' || roles.includes('Officer') || roles.includes('Planner Editor');
    return {canGrant,edit,canManage:edit};
  }
  async function canPlan(account,guild) {
    return capabilities(account.accountKey,guild,await verifiedIds(account,guild),await membership(guild,account)).canManage;
  }
  const { calendar, raidAction } = require('../../../raid-service')({
    strapi, raids, guildByKey, active, capabilities, canPlan, verifiedIds, membership, matches, characters, kdenKey,
  });
  async function permissions(actor, key) {
    const account = await active(actor);
    const guild = await guilds.findOne({ where: { guildKey: key } });
    if (!guild) return null;
    const ids = await verifiedIds(account, guild);
    const explicit = await membership(guild, account);
    if (!ids.size && !owner(actor) && !explicit) return null;
    return {guild,ids,...capabilities(actor,guild,ids,explicit)};
  }
  const profileKey=id=>'forever:us:'+id;
  const profileRoles=require('../../../profile-roles');
  async function profiles(rows) {
    const keys=rows.map(c=>profileKey(c.blizzardId || c.id));
    const data=keys.length ? await query('character-profile').findMany({where:{profileKey:{$in:keys}}}) : [];
    const byKey=new Map(data.map(r=>[r.profileKey,r]));
    return c=>{
      const row=byKey.get(profileKey(c.blizzardId || c.id));
      return profileRoles.preferences(c,row);
    };
  }
  const branding = require('../../../guild-images')({ strapi, images: query('guild-image'), permissions });
  return {
    guildImage: branding.image,
    async setLeadership({actor,key,id,field,enabled}) {
      if (typeof key !== 'string' || typeof id !== 'string' || !/^\d+$/.test(id) ||
          !['editor','raidLeader'].includes(field) || typeof enabled !== 'boolean') return false;
      return strapi.db.transaction(async ({trx})=>{
        await trx('sf_guilds').where({guild_key:key}).forUpdate().first();
        const rights = await permissions(actor,key);
        if (!rights?.edit || !(Date.parse(rights.guild.syncedAt) >= Date.now()-3600000)) return false;
        const target = rights.guild.roster?.find(c=>c.id===id);
        if (!target) return false;
        if (field === 'editor' && (!rights.canGrant || target.guildMaster || target.officer)) return false;
        const leadership = {...rights.guild.leadership};
        const row = {...leadership[id],[field]:enabled};
        if (row.editor || row.raidLeader) leadership[id] = {editor:!!row.editor,raidLeader:!!row.raidLeader};
        else delete leadership[id];
        await guilds.update({where:{id:rights.guild.id},data:{leadership}});
        return true;
      });
    },
    async foreverGuilds() {
      const rows = await guilds.findMany({where:{guildKey:{ $startsWith:'forever:us:' }},select:['name','guildKey']});
      return rows.map(g=>({name:g.name,key:g.guildKey}));
    },
    async storeRoster({key,name,roster}, actor) {
      if (!/^forever:us:[1-9][0-9]*$/.test(key) || !Array.isArray(roster) || !name || name.length>80) return {saved:false};
      if (actor !== undefined) await requireOwner(actor);
      return strapi.db.transaction(async ({trx})=>{
        await trx('sf_guilds').where({guild_key:key}).forUpdate().first();
        const existing = await guilds.findOne({where:{guildKey:key}});
        if (!existing && actor === undefined && key !== kdenKey) return {saved:false};
        const data = {roster,name,syncedAt:new Date().toISOString()};
        if (existing) {
          const ids = new Set(roster.map(c=>c.id));
          data.leadership = Object.fromEntries(Object.entries(existing.leadership || {}).filter(([id])=>ids.has(id)));
          await guilds.update({where:{id:existing.id},data});
        } else await guilds.create({data:{...data,guildKey:key}});
        return {saved:true,key};
      });
    },
    async syncKden(roster) {
      await this.storeRoster({key:kdenKey,name:'KDEN',roster});
      return { count: roster.length };
    },
    async guildPage(actor, key = kdenKey) {
      const rights = await permissions(actor, key);
      if (!rights) return { available: false };
      const { guild, ids, canManage, edit: canBrand } = rights;
      const art = await branding.flags([key]);
      const preferences=await profiles(guild.roster || []);
      const siteOwner = process.env.SF_PLANNER_OWNER_ID && await accounts.findOne({
        where:{accountKey:process.env.SF_PLANNER_OWNER_ID,blocked:false},select:['id']
      });
      const siteIds = siteOwner ? await verifiedIds(siteOwner,guild) : new Set();
      const history = canManage ? [] : await raids.findMany({
        select: ['title','startsAt','settings'],
        where: { guild: { id:guild.id }, startsAt: { $lte:new Date().toISOString(),
          $gt:new Date(Date.now() - 30 * 86400000).toISOString() } },
        orderBy: { startsAt:'desc' },
      });
      return { available: true, key, name: guild.name, canManage, canBrand, canGrant:rights.canGrant,
        history: history.filter(r => !r.settings?.deleted && ['Guild-only','Public','PUG-friendly'].includes(r.settings?.visibility))
          .map(({title,startsAt,settings}) => ({title,startsAt,icon:settings?.icon,...(settings?.cancelled?{cancelled:true,cancelReason:settings.cancelReason}:{} )})),
        banner: art.has(key + ':banner'), icon: art.has(key + ':icon'), syncedAt: guild.syncedAt, members: (guild.roster || []).map(c => ({
        ...(canBrand || ids.has(c.id) ? { id: c.id } : {}),
        ...preferences(c),
        ...(canBrand ? {editor:!!guild.leadership?.[c.id]?.editor} : {}),
        siteAdmin:siteIds.has(c.id),
        inferred: c.guildMaster ? 'Guild Master' : c.officer ? 'Officer' : 'Member',
        raidLeader: Boolean(guild.leadership?.[c.id]?.raidLeader),
        name: c.name, characterClass: c.characterClass, mine: ids.has(c.id),
      })) };
    },
    raidAction,
    async preview({actor,key,id,role}) {
      await requireOwner(actor);
      const page = await this.guildPage(actor,key);
      const member = page.members?.find(row=>row.id===id);
      if (!member || !['auto','member','leader','editor','officer','master'].includes(role)) return null;
      const actual = member.inferred==='Guild Master' ? 'master' : member.inferred==='Officer' ? 'officer'
        : member.editor ? 'editor' : member.raidLeader ? 'leader' : 'member';
      const selected = role==='auto' ? actual : role;
      const manager = ['master','officer','editor'].includes(selected);
      const characters=[{firstName:member.name,blizzardId:id,characterClass:member.characterClass,level:60,...profileRoles.preferences(member,member)}];
      const events=await calendar({accountKey:'preview'},characters,{id,key,manager});
      const guild={...page,canManage:manager,canBrand:manager,canGrant:selected==='master',
        members:page.members.map(row=>({...row,mine:row.id===id,...(row.id===id && role!=='auto'?{
          inferred:selected==='master'?'Guild Master':selected==='officer'?'Officer':'Member',
          editor:selected==='editor',raidLeader:selected==='leader',siteAdmin:false,
        }:{})}))};
      return {selected,guild,account:{plannerOwner:false,characters,providers:[],events,
        templates:require('../../../raid-policy').templates,
        guilds:[{key,name:page.name,kden:key===kdenKey,canManage:manager,characterIds:[id],icon:page.icon}]}};
    },
    async betaAccess(actor) {
      if (!actor) return false;
      const account = await active(actor);
      if (owner(actor)) return true;
      const rows = await characters.findMany({where:{
        account:{id:account.id}, identity:{account:{id:account.id},provider:'battlenet'},
        gameVersion:'forever',region:'us',current:true,level:60,
      },select:['blizzardId']});
      return eligible(new Set(rows.map(row=>row.blizzardId)));
    },
    async betaLogin({provider,subject,characters:rows,discord}) {
      const linked = await identities.findOne({
        where:{providerSubject:identityKey(provider,subject)},populate:{account:{select:['accountKey']}},
      });
      const existing = linked?.account?.accountKey;
      if (provider==='discord') {
        if (!linked) return {verify:true};
        return await this.betaAccess(existing) ? this.currentAccount(existing) : null;
      }
      if (!Array.isArray(rows)) return null;
      // Never attach an unrecognized Discord login to an existing Battle.net account.
      if (existing && discord) return {conflict:true};
      if (!existing && !await eligible(new Set(rows.filter(c=>c.level===60).map(c=>c.blizzardId)))) return null;
      const actor = await strapi.db.transaction(async()=>{
        const key = existing || randomUUID();
        if (!existing) {
          const account = await accounts.create({data:{accountKey:key,blocked:false}});
          await attach(account,provider,identityKey(provider,subject));
          if (discord) await this.link(key,{provider:'discord',subject:discord});
        }
        await this.syncForever(key,subject,rows);
        return key;
      });
      return await this.betaAccess(actor) ? this.currentAccount(actor) : null;
    },
    async ownsIdentity(actor, { provider, subject }) {
      const account = await active(actor);
      return Boolean(await identities.findOne({ where: {
        account: { id: account.id }, providerSubject: identityKey(provider, subject),
      } }));
    },
    async syncForever(actor, subject, rows) {
      return strapi.db.transaction(async ({ trx }) => {
        const account = await active(actor);
        await trx('sf_accounts').where({ id: account.id }).forUpdate().first();
        const identity = await identities.findOne({ where: {
          account: { id: account.id }, providerSubject: identityKey('battlenet', subject),
        } });
        if (!identity) throw new Error('Inactive account');
        const scope = { gameVersion: 'forever', region: 'us' };
        const previous = await characters.findMany({ where: { ...scope, identity: { id: identity.id } } });
        const seen = new Set();
        const lastSyncedAt = new Date().toISOString();
        for (const row of rows) {
          if (row.level !== 60) continue;
          const { firstName, lastName, blizzardId, race, characterClass, faction, ruleset } = row;
          if (!firstName) throw new Error('Missing character name');
          const key = blizzardId ? 'id:' + blizzardId : 'name:' + JSON.stringify([firstName, lastName]).toLowerCase();
          const characterKey = [actor, identity.id, scope.gameVersion, scope.region, key].join(':');
          if (seen.has(characterKey)) continue;
          seen.add(characterKey);
          const data = { ...scope, characterKey, firstName, lastName, blizzardId, race, characterClass,
            faction, ruleset, level: 60, lastSyncedAt, current: true };
          const existing = previous.find(c => c.characterKey === characterKey);
          if (existing) await characters.update({ where: { id: existing.id }, data });
          else await characters.create({ data: { ...data, account: account.id, identity: identity.id } });
        }
        for (const c of previous) {
          if (c.current && !seen.has(c.characterKey)) {
            await characters.update({ where: { id: c.id }, data: { current: false } });
          }
        }
      });
    },
    async setCharacterSpecs({actor,key,id,mainSpec,offSpec,mainRole,offRole}) {
      if (![id,key,mainSpec,offSpec].every(v=>typeof v==='string') || !/^\d+$/.test(id)) return false;
      const account=await active(actor);
      return strapi.db.transaction(async ({trx})=>{
        let target;
        if (key) {
          await trx('sf_guilds').where({guild_key:key}).forUpdate().first();
          const rights=await permissions(actor,key);
          if (!rights?.canManage || !(Date.parse(rights.guild.syncedAt)>=Date.now()-3600000)) return false;
          target=rights.guild.roster?.find(c=>c.id===id);
        } else {
          target=await characters.findOne({where:{account:{id:account.id},identity:{account:{id:account.id},provider:'battlenet'},
            gameVersion:'forever',region:'us',current:true,level:60,blizzardId:id}});
        }
        if (!target) return false;
        const previous=await trx('sf_character_profiles').where({profile_key:profileKey(id)}).forUpdate().first();
        const values=profileRoles.normalize(target.characterClass,{mainSpec,mainRole,offSpec,offRole},previous);
        if (!values) return false;
        values.updated_at=new Date();
        await trx('sf_character_profiles').insert({...values,profile_key:profileKey(id),created_at:new Date(),
          document_id:require('node:crypto').randomUUID().replaceAll('-','').slice(0,24)})
          .onConflict('profile_key').merge(values);
        return true;
      });
    },
    async setTimeDisplay({actor,mode}) {
      if (!['auto','server','local'].includes(mode)) return false;
      const account=await active(actor);
      await accounts.update({where:{id:account.id},data:{timeDisplay:mode}});
      return true;
    },
    async saveProviderTag({actor,provider,subject,tag}) {
      const account=await active(actor);
      if(typeof tag!=='string' || !tag.trim() || tag.length>100 || /[\x00-\x1f\x7f]/.test(tag))return false;
      const where={providerSubject:identityKey(provider,subject),account:{id:account.id}};
      const link=await identities.findOne({where,select:['id']});
      if(!link)return false;
      return !!await identities.update({where:{id:link.id},data:{displayTag:tag.trim()}});
    },
    async accountDirectory(actor){
      await requireOwner(actor);
      const [users,links,roster,groups]=await Promise.all([
        accounts.findMany({select:['id','createdAt'],orderBy:{id:'desc'}}),
        identities.findMany({select:['id','provider','displayTag'],populate:{account:{select:['id']}}}),
        characters.findMany({where:{current:true,level:60,region:'us',gameVersion:'forever'},
          select:['firstName','lastName','characterClass','blizzardId'],orderBy:{firstName:'asc'},
          populate:{identity:{select:['id']},account:{select:['id']}}}),
        guilds.findMany({where:{guildKey:{$startsWith:'forever:us:'}},select:['name','roster','syncedAt','guildKey']})
      ]);
      const byAccount=new Map(users.map(u=>[u.id,{joined:u.createdAt,tags:{},characters:[]}]));
      const owners=new Map();
      for(const link of links){
        const user=byAccount.get(link.account?.id);
        if(!user)continue;
        user.tags[link.provider]=link.displayTag || null;
        if(link.provider==='battlenet')owners.set(link.id,link.account.id);
      }
      const preferences=await profiles(roster);
      const ids=new Set(roster.map(c=>c.blizzardId));
      const art=await branding.flags(groups.map(g=>g.guildKey));
      const guildById=new Map();
      for(const group of groups)for(const id of matches(ids,group))guildById.set(id,group);
      for(const c of roster){
        const user=byAccount.get(c.account?.id);
        if(!user || owners.get(c.identity?.id)!==c.account.id)continue;
        const {mainSpec,mainRole,offSpec,offRole}=preferences(c);
        const group=guildById.get(c.blizzardId);
        user.characters.push({name:[c.firstName,c.lastName].filter(Boolean).join(' '),characterClass:c.characterClass,
          guild:group?.name,guildIconKey:group && art.has(group.guildKey+':icon')?group.guildKey:undefined,
          mainSpec,mainRole,offSpec,offRole});
      }
      return [...byAccount.values()];
    },
    async currentAccount(actor) {
      const account = await active(actor);
      const links = await identities.findMany({ where: { account: { id: account.id } }, select: ['provider','displayTag'] });
      const roster = await characters.findMany({
        where: { account: { id: account.id }, identity: { account: { id: account.id }, provider: 'battlenet' },
          gameVersion: 'forever', region: 'us', current: true, level: 60 },
        select: ['blizzardId', 'firstName', 'lastName', 'level', 'race', 'characterClass', 'faction', 'ruleset', 'lastSyncedAt'],
        orderBy: { firstName: 'asc' },
      });
      const preferences=await profiles(roster);
      for(const c of roster) Object.assign(c,preferences(c));
      const joined = await memberships.findMany({ where: { account: { id: account.id } },
        populate: { guild: { select: ['guildKey', 'name'] } } });
      const registered = new Map();
      for (const { guild } of joined) if (guild) registered.set(guild.guildKey, guild);
      const owned = new Set(roster.map(c => c.blizzardId).filter(Boolean));
      if (owned.size) {
        const synced = await guilds.findMany({ where: { guildKey: { $startsWith: 'forever:us:' } } });
        for (const guild of synced) {
          const ids = matches(owned, guild);
          if (ids.size) registered.set(guild.guildKey, { ...guild, ids: [...ids] });
        }
      }
      const art = await branding.flags([...registered.keys()]);
      const myGuilds = [...registered.values()].map(g => ({
        ...(art.has(g.guildKey + ':icon') ? { icon: true } : {}),
        key: g.guildKey, canManage: capabilities(actor,g,new Set(g.ids || []),joined.find(m=>m.guild?.guildKey===g.guildKey)).canManage,
        name: g.name, kden: g.guildKey === kdenKey, characterIds: g.ids || [],
      })).sort((a,b) => a.name.localeCompare(b.name));
      return { ...(owner(actor) ? {directory:await this.foreverGuilds()} : {}), id: account.accountKey, timeDisplay: account.timeDisplay || 'auto', plannerOwner: owner(account.accountKey), characters: roster, guilds: myGuilds,
        events: await calendar(account, roster), templates: require('../../../raid-policy').templates,
        tags:Object.fromEntries(links.map(l=>[l.provider,l.displayTag || null])),
        providers: links.map(link => link.provider).sort() };
    },
    async signIn({ provider, subject }) {
      const providerSubject = identityKey(provider, subject);
      return strapi.db.transaction(async () => {
        const linked = await identities.findOne({
          where: { providerSubject }, populate: { account: { select: ['accountKey'] } },
        });
        if (linked) return (await active(linked.account?.accountKey)).accountKey;
        const account = await accounts.create({ data: { accountKey: randomUUID(), blocked: false } });
        await attach(account, provider, providerSubject);
        return account.accountKey;
      });
    },
    async link(actor, { provider, subject }) {
      const providerSubject = identityKey(provider, subject);
      return strapi.db.transaction(async () => {
        const account = await active(actor);
        const accountProvider = actor + ':' + provider;
        const existing = await identities.findOne({ where: {
          $or: [{ providerSubject }, { accountProvider }],
        } });
        if (existing) {
          if (existing.providerSubject !== providerSubject || existing.accountProvider !== accountProvider) {
            throw new Error('Identity conflict');
          }
          return;
        }
        await attach(account, provider, providerSubject);
      });
    },
    async unlink(actor, provider) {
      identityKey(provider, '0');
      return strapi.db.transaction(async ({ trx }) => {
        const account = await active(actor);
        await trx('sf_accounts').where({ id: account.id }).forUpdate().first();
        const links = await identities.findMany({ where: { account: { id: account.id } } });
        const link = links.find(row => row.provider === provider);
        if (!link) return;
        if (links.length < 2) throw new Error('Keep one login');
        await identities.delete({ where: { id: link.id } });
      });
    },
    async createGuild(actor, name, firstAdmin) {
      return strapi.db.transaction(async () => {
        await requireOwner(actor);
        const admin = await active(firstAdmin);
        if (typeof name !== 'string' || !name.trim() || name.length > 100) throw new Error('Invalid guild');
        const guild = await guilds.create({ data: { name: name.trim(), guildKey: randomUUID() } });
        await grant(guild, admin, 'admin');
        return guild.guildKey;
      });
    },
    async role(actor, guildKey) {
      const account = await active(actor);
      const guild = await guildByKey(guildKey);
      if (owner(actor)) return 'owner';
      const explicit = await membership(guild, account);
      const ids = await verifiedIds(account,guild);
      const caps = capabilities(actor,guild,ids,explicit);
      if (caps.canGrant) return 'guildMaster';
      if (caps.edit) return 'admin';

      if (explicit) return explicit.role;
      return ids.size ? 'member' : null;
    },
    async admitMember(actor, guildKey, target) {
      return strapi.db.transaction(async ({ trx }) => {
        const guild = await guildByKey(guildKey);
        await trx('sf_guilds').where({ id: guild.id }).forUpdate().first();
        const account = await active(actor);
        if (!owner(actor) && (await membership(guild, account))?.role !== 'admin') {
          throw new Error('Guild admin required');
        }
        await grant(guild, await active(target), 'member');
      });
    },
    async setOfficer(actor, guildKey, target, enabled) {
      return strapi.db.transaction(async ({ trx }) => {
        await requireOwner(actor);
        const guild = await guildByKey(guildKey);
        await trx('sf_guilds').where({ id: guild.id }).forUpdate().first();
        const entry = await membership(guild, await active(target));
        if (!entry || typeof enabled !== 'boolean') throw new Error('Invalid membership');
        if (!enabled && entry.role === 'admin') {
          const others = await memberships.findMany({
            where: { guild: { id: guild.id }, role: 'admin', id: { $ne: entry.id } },
            populate: { account: { populate: { cmsUser: { select: ['blocked'] } } } },
          });
          if (!others.some(({ account }) => account && !account.blocked && !account.cmsUser?.blocked)) {
            throw new Error('Keep an active officer');
          }
        }
        await memberships.update({ where: { id: entry.id }, data: { role: enabled ? 'admin' : 'member' } });
      });
    },
  };
};
