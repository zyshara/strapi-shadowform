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
      if (!['discord', 'current'].includes(action)) throw new Error('Unknown operation');
      const actor = action === 'discord'
        ? await accounts.signIn({ provider: 'discord', subject: value }) : value;
      const account = await accounts.currentAccount(actor);
      if (process.connected) process.send({ id, account });
    } catch (error) {
      if (process.connected) process.send({ id, denied: error.message === 'Inactive account' });
    }
  });
  if (process.connected) process.send({ ready: true });
  else await app.destroy();
}

start().catch(() => {
  console.error('Local account worker could not start.');
  process.exit(1);
});
