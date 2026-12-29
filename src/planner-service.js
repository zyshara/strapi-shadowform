'use strict';
const {randomUUID} = require('node:crypto');

// Only hashed browser tokens cross the service boundary. Consume the OAuth
// attempt with a conditional delete so concurrent callbacks cannot both win.
async function state(strapi,allowed,{kind,key,op,data}) {
  if (!['session','attempt','lease'].includes(kind) || !/^[\w-]{43}$/.test(key)) throw Error('Invalid state key');
  const stateKey = kind+':'+key;
  const db = strapi.db.connection;
  const now = Date.now();
  const table = () => db('sf_states').where({state_key:stateKey});
  if (op === 'delete') return table().del();
  if (op === 'get' || op === 'take') {
    const row = await table().where('expires','>',now).first();
    if (!row) return null;
    if (op === 'take' && !await table().where({id:row.id}).del()) return null;
    const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    if (kind==='session' && !await allowed(payload.actor)) return null;
    return payload;
  }
  if (op !== 'set' || !Number.isSafeInteger(data?.until) || data.until <= now ||
      data.until > now+(kind==='session'?28860000:660000) ||
      (kind==='session' && !await allowed(data.actor))) throw Error('Invalid state');
  await db('sf_states').where('expires','<=',now).del();
  const entry = {document_id:randomUUID().replaceAll('-','').slice(0,24),state_key:stateKey,
    payload:JSON.stringify(data),expires:data.until};
  const rows = await db('sf_states').insert(entry).onConflict('state_key').ignore().returning('id');
  return rows.length===1;
}

async function dispatch(strapi,owner,action,value) {
  const service = strapi.service('api::sf-account.sf-account');
  const beta = process.env.SF_PLANNER_MODE==='guild';
  const allowed = actor => Boolean(owner && actor) && (actor===owner || (beta && service.betaAccess(actor)));
  if (action==='state') return state(strapi,allowed,value);
  if (action==='betaLogin') return beta && owner ? service.betaLogin(value) : null;
  if (action==='discord' || action==='battlenet') {
    if (!await service.ownsIdentity(owner,{provider:action,subject:value})) return null;
    return service.currentAccount(owner);
  }
  if (action==='guildList') return service.foreverGuilds();
  if (action==='refreshGuild') return service.storeRoster(value.guild);
  const actor = ['current','kden'].includes(action) ? value : value?.actor;
  if (!await allowed(actor)) throw Error('Inactive account');
  switch (action) {
    case 'accountDirectory': return actor===owner ? service.accountDirectory(actor) : null;
    case 'saveProviderTag': return {saved:await service.saveProviderTag(value)};
    case 'preview': return actor===owner ? service.preview(value) : null;
    case 'current': return service.currentAccount(actor);
    case 'kden': return service.guildPage(actor);
    case 'guildPage': return service.guildPage(actor,value.key);
    case 'guildImage': return service.guildImage(value);
    case 'setCharacterSpecs': return {saved:await service.setCharacterSpecs(value)};
    case 'setTimeDisplay': return {saved:await service.setTimeDisplay(value)};
    case 'setLeadership': return {saved:await service.setLeadership(value)};
    case 'raidAction': return service.raidAction(actor,value.action,value.input);
    case 'registerGuild': return service.storeRoster(value.guild,actor);
    case 'verifyBattleNet': return await service.ownsIdentity(actor,{provider:'battlenet',subject:value.subject}) ? {id:actor} : null;
    case 'syncForever':
      await service.syncForever(actor,value.subject,value.characters);
      return {id:actor};
    case 'link':
      await service.link(actor,{provider:value.provider,subject:value.subject});
      return service.currentAccount(actor);
    default: throw Error('Unknown operation');
  }
}
module.exports = {dispatch};
