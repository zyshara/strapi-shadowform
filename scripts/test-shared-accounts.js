'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
process.env.NODE_ENV = 'test';
process.env.STRAPI_TELEMETRY_DISABLED = 'true';
process.env.ENV_PATH = '.env.shared-account-test-unused';
delete process.env.DATABASE_URL;
delete process.env.SF_PLANNER_OWNER_ID;
for (const name of ['APP_KEYS', 'ADMIN_JWT_SECRET', 'API_TOKEN_SALT', 'TRANSFER_TOKEN_SALT',
  'JWT_SECRET', 'ENCRYPTION_KEY']) process.env[name] = randomUUID();
const { createStrapi } = require('@strapi/strapi');

async function run() {
  const app = createStrapi();
  assert.equal(app.config.get('database.connection.client'), 'sqlite');
  const filename = '.tmp/accounts-' + process.pid + '.db';
  assert.equal(app.config.get('database.connection.connection.filename'), filename);
  const fs = require('node:fs');
  assert(!fs.existsSync(filename));
  await app.load();
  try {
    const service = app.service('api::sf-account.sf-account');
    const accounts = app.db.query('api::sf-account.sf-account');
    const users = app.db.query('plugin::users-permissions.user');
    const discord = subject => ({ provider: 'discord', subject });
    const battle = subject => ({ provider: 'battlenet', subject });
    const first = await service.signIn(discord('123456789012345678'));
    const second = await service.signIn(battle('123456789012345678'));
    assert.notEqual(first, second);
    const identities = app.db.query('api::sf-identity.sf-identity');
    const existing = await identities.findOne({ where: { provider: 'discord' } });
    for (const fields of [
      { providerSubject: existing.providerSubject, accountProvider: 'different:discord' },
      { providerSubject: 'discord:9', accountProvider: existing.accountProvider },
    ]) {
      await assert.rejects(identities.create({ data: { provider: 'discord', ...fields } }),
        /unique|already exists/i);
    }
    assert.equal(await identities.count(), 2);
    await assert.rejects(service.signIn(discord(123)), /Invalid identity/);
    await assert.rejects(service.createGuild(first, 'Test', first), /Owner required/);
    await service.link(first, battle('345'));
    assert.equal(await service.signIn(battle('345')), first);
    await assert.rejects(service.link(second, battle('345')), /Identity conflict/);
    await service.unlink(first, 'battlenet');
    await assert.rejects(service.unlink(first, 'discord'), /Keep one login/);
    assert.equal(await service.signIn(discord('123456789012345678')), first);

    const owner = await service.signIn(discord('789'));
    process.env.SF_PLANNER_OWNER_ID = owner;
    const a = await service.createGuild(owner, 'Alpha', first);
    const b = await service.createGuild(owner, 'Beta', second);
    assert.equal(await service.role(owner, b), 'owner');
    assert.equal(await service.role(first, b), null);
    await service.admitMember(second, b, first);
    assert.equal(await service.role(first, a), 'admin');
    assert.equal(await service.role(first, b), 'member');
    await assert.rejects(service.admitMember(first, b, owner), /Guild admin required/);
    await assert.rejects(service.setOfficer(second, b, first, true), /Owner required/);
    await assert.rejects(service.setOfficer(owner, b, second, false), /Keep an active officer/);
    await service.setOfficer(owner, b, first, true);
    await service.setOfficer(owner, b, second, false);
    assert.equal(await service.role(second, b), 'member');
    await assert.rejects(service.admitMember(first, b, second));
    assert.equal(await app.db.query('api::sf-membership.sf-membership').count(), 3);

    assert.equal(await users.count(), 0);
    const user = await users.create({ data: {
      username: 'local-test', email: 'local@example.invalid', provider: 'local', blocked: false,
    } });
    await accounts.update({ where: { accountKey: first }, data: { cmsUser: user.id } });
    assert.equal((await users.findOne({ where: { id: user.id } })).provider, 'local');
    await users.update({ where: { id: user.id }, data: { blocked: true } });
    await assert.rejects(service.role(first, a), /Inactive account/);
    await assert.rejects(service.signIn(discord('123456789012345678')), /Inactive account/);
    await accounts.update({ where: { accountKey: second }, data: { blocked: true } });
    await assert.rejects(service.role(second, b), /Inactive account/);
    assert.equal(await accounts.count(), 3);
    console.log('Shared account integration checks passed');
  } finally {
    await app.destroy();
    fs.unlinkSync(filename);
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
