'use strict';
module.exports = {
  register({ strapi }) {
    strapi.documents.use(require('./utils/event-documents')(strapi));
  },
  bootstrap() {},
};
