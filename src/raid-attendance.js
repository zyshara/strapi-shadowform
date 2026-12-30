'use strict';
const { seat } = require('./raid-policy');
const { end } = require('./raid-window');
const { record } = require('./raid-audit');

// Earlier runs were manually reconciled. Never infer their attendance on restart.
const rollout = Date.parse('2026-12-30T07:51:29Z');
const eligible = row => row.confirmed === true && seat(row) && row.attended == null;

function due(event, now) {
  const cfg = event?.settings;
  return cfg && !cfg.cancelled && !cfg.deleted && !cfg.backfill &&
    Date.parse(event.startsAt) >= rollout && end(event) <= now &&
    event.signups.some(eligible);
}

async function reconcile(strapi, now = Date.now(), since = rollout) {
  const raids = strapi.db.query('api::sf-raid.sf-raid');
  const events = await raids.findMany({
    where: { startsAt: { $gte: new Date(Math.max(rollout, since)).toISOString(), $lte: new Date(now).toISOString() } },
    select: ['id','startsAt','settings','signups']
  });
  let count = 0;
  for (const candidate of events) {
    if (!due(candidate, now)) continue;
    await strapi.db.transaction(async ({ trx }) => {
      // Same lock order as officer edits. Recheck everything after acquiring the lock.
      await trx('sf_guilds').orderBy('id').forUpdate().first('id');
      const where = {id:candidate.id};
      const event = await raids.findOne({where,populate:{guild:true}});
      if (!event?.guild || !due(event, now)) return;
      const signups = event.signups.map(row => eligible(row) ? {...row, attended:'Present'} : row);
      const settings = record(event,{signups},'autoAttendance','Raid Planner','system');
      await raids.update({where,data:{signups,settings}});
      count++;
    });
  }
  return count;
}

function schedule(strapi) {
  let running = false, since = rollout;
  strapi.cron.add({
    raidAttendance: {
      options: {rule:'0 * * * * *'},
      async task() {
        if (running) return;
        running = true;
        const now = Date.now();
        try {
          const changed = await reconcile(strapi, now, since);
          if (since === rollout || changed) strapi.log.info('Raid attendance sync complete, raids updated ' + changed);
          // Durations are capped at 24 hours. First tick after restart catches outages.
          since = now - 86400000;
        } catch (err) {
          strapi.log.error('Raid attendance sync failed, retrying next minute (' + err.name + ')');
        } finally {
          running = false;
        }
      }
    }
  });
}

module.exports = {due, reconcile, schedule};
