'use strict';
module.exports = {
  register({ strapi }) {
    strapi.documents.use(require('./utils/event-documents')(strapi));
  },
  async bootstrap({strapi}) {
    // Strapi adds nullable columns during schema sync, before bootstrap.
    await require('./profile-roles').backfill(strapi.db.connection);
  },
};
