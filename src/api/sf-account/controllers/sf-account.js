'use strict';
const {timingSafeEqual} = require('node:crypto');
const {dispatch} = require('../../../planner-service');

module.exports = ({strapi}) => ({
  async planner(ctx) {
    ctx.set('Cache-Control','no-store');
    const secret = process.env.SF_PLANNER_SERVICE_TOKEN;
    const owner = process.env.SF_PLANNER_OWNER_ID;
    if (!['owner','guild'].includes(process.env.SF_PLANNER_MODE) || !owner || !secret || secret.length < 43) {
      ctx.status=404;
      return;
    }
    const expected = Buffer.from('Bearer '+secret);
    const sent = Buffer.from(ctx.get('authorization') || '');
    if (!ctx.secure || sent.length !== expected.length || !timingSafeEqual(sent,expected)) {
      ctx.status=403;
      return;
    }
    let body = ctx.request.body;
    if (ctx.is('application/octet-stream')) {
      let bytes = 0;
      const chunks = [];
      for await (const chunk of ctx.req) {
        bytes += chunk.length;
        if (bytes > 7100000) { ctx.status=413; return; }
        chunks.push(chunk);
      }
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { ctx.status=400; return; }
    }
    const {action,value} = body || {};
    try {
      ctx.body = {result:await dispatch(strapi,owner,action,value)};
    } catch (error) {
      if (error.message === 'Inactive account') ctx.body = {result:null};
      else if (error.message === 'Identity conflict') ctx.body = {result:{conflict:true}};
      else { strapi.log.error('Planner operation failed'); ctx.status=500; }
    }
  }
});
