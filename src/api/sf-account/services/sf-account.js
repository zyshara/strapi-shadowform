'use strict';

const { randomUUID } = require('node:crypto');

// Internal only. Actor IDs must come from a verified session and subjects
// from a provider callback. Never pass request bodies directly to this service.
module.exports = ({ strapi }) => {
  const query = kind => strapi.db.query(`api::sf-${kind}.sf-${kind}`);
  const accounts = query('account');
  const identities = query('identity');
  const guilds = query('guild');
  const memberships = query('membership');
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
  return {
    async currentAccount(actor) {
      const account = await active(actor);
      return { id: account.accountKey, plannerOwner: owner(account.accountKey) };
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
      return owner(actor) ? 'owner' : (await membership(guild, account))?.role ?? null;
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
