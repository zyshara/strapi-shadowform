'use strict';

// Local pilot only. Accept requests on the private parent IPC channel, never HTTP.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
assert(process.send && ['development', 'test'].includes(process.env.NODE_ENV));
process.env.STRAPI_TELEMETRY_DISABLED = 'true';
process.env.ENV_PATH = '.env.account-worker-unused';
delete process.env.DATABASE_URL;
for (const key of ['APP_KEYS', 'ADMIN_JWT_SECRET', 'API_TOKEN_SALT', 'TRANSFER_TOKEN_SALT',
  'JWT_SECRET', 'ENCRYPTION_KEY']) process.env[key] = randomUUID();

async function start() {
  const app = require('@strapi/strapi').createStrapi();
  assert.equal(app.config.get('database.connection.client'), 'sqlite');
  const test = process.env.NODE_ENV === 'test';
  const file = test ? '.tmp/accounts-' + process.pid + '.db' : '.tmp/data.db';
  assert.equal(app.config.get('database.connection.connection.filename'), file);
  if (test) assert(!require('node:fs').existsSync(file));
  await app.load();
  const accounts = app.service('api::sf-account.sf-account');
  process.once('disconnect', async () => {
    await app.destroy();
    if (test) require('node:fs').unlinkSync(file);
    process.exit(0);
  });
  process.on('message', async ({ id, action, value }) => {
    try {
      if (action === 'accountDirectory' || action === 'saveProviderTag') {
        const account=action==='accountDirectory'?await accounts.accountDirectory(value.actor):{saved:await accounts.saveProviderTag(value)};
        if(process.connected)process.send({id,account});
        return;
      }
      if (action === 'raidAction') {
        const account = await accounts.raidAction(value.actor, value.action, value.input);
        if (process.connected) process.send({ id, account });
        return;
      }
      if (action === 'guildList' || action === 'refreshGuild' || action === 'registerGuild') {
        const account = action === 'guildList' ? await accounts.foreverGuilds()
          : await accounts.storeRoster(value.guild, action === 'registerGuild' ? value.actor || null : undefined);
        if (process.connected) process.send({id,account});
        return;
      }
      if (action === 'setLeadership' || action === 'setTimeDisplay' || action === 'setCharacterSpecs') {
        const saved = await accounts[action](value);
        if (process.connected) process.send({ id, account: { saved } });
        return;
      }
      if (action === 'guildImage') {
        const account = await accounts.guildImage(value);
        if (process.connected) process.send({ id, account });
        return;
      }
      if (action === 'guildPage' || action === 'preview') {
        const account = action==='preview' ? await accounts.preview(value) : await accounts.guildPage(value.actor, value.key);
        if (process.connected) process.send({ id, account });
        return;
      }
      if (action === 'syncKden' || action === 'kden') {
        const account = action === 'syncKden' ? await accounts.syncKden(value) : await accounts.guildPage(value);
        if (process.connected) process.send({ id, account });
        return;
      }
      let actor;
      if (action === 'current') actor = value;
      else if (action === 'syncForever') {
        actor = value.actor;
        await accounts.syncForever(actor, value.subject, value.characters);
      }
      else if (action === 'verifyBattleNet') {
        actor = value.actor;
        if (!await accounts.ownsIdentity(actor, { provider: 'battlenet', subject: value.subject })) {
          throw new Error('Inactive account');
        }
      }
      else if (action === 'link') {
        actor = value.actor;
        await accounts.link(actor, { provider: value.provider, subject: value.subject });
      } else if (['discord', 'battlenet'].includes(action)) {
        actor = await accounts.signIn({ provider: action, subject: value });
      } else throw new Error('Unknown operation');
      const account = await accounts.currentAccount(actor);
      if (process.connected) process.send({ id, account });
    } catch (error) {
      if (process.connected) process.send({ id, denied: error.message === 'Inactive account',
        conflict: error.message === 'Identity conflict' });
    }
  });
  if (process.connected) process.send({ ready: true });
  else await app.destroy();
}

start().catch(() => {
  console.error('Local account worker could not start.');
  process.exit(1);
});
