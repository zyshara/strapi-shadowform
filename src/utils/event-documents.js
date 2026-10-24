'use strict';
const { errors } = require('@strapi/utils');
const { validateEvent, validateMedia, youtubeUrl, httpUrl } = require('./event-validation');
const SHOW = 'api::dome-of-doom-show.dome-of-doom-show';
const PAGE = 'api::dome-of-doom-show-page.dome-of-doom-show-page';
const MEDIA = 'api::dome-of-doom-media-item.dome-of-doom-media-item';
module.exports = strapi => async (context, next) => {
  const { uid, action, params } = context;
  if (![SHOW, PAGE, MEDIA].includes(uid) || !['create', 'update', 'publish'].includes(action)) return next();
  const populate = uid === MEDIA ? ['image'] : uid === PAGE ? ['show', 'primary_cta', 'links', 'videos.media_item', 'photos.media_item'] : [];
  const previous = params.documentId ? await strapi.documents(uid).findOne({ documentId: params.documentId, locale: params.locale, status: 'draft', populate }) : {};
  const data = { ...previous, ...params.data };
  const publishing = action === 'publish' || params.status === 'published';
  if (uid === SHOW) validateEvent(data);
  if (uid === MEDIA) {
    validateMedia(data, publishing);
    if (params.data?.video_url) params.data.video_url = youtubeUrl(params.data.video_url);
  }
  if (uid === PAGE) {
    for (const link of [data.primary_cta, ...(data.links || [])].filter(Boolean)) httpUrl(link.url, 'CTA URL');
    if (publishing) {
      const reference = value => typeof value === 'string' ? value : value?.documentId ||
        (typeof value?.connect?.[0] === 'string' ? value.connect[0] : value?.connect?.[0]?.documentId) ||
        (typeof value?.set?.[0] === 'string' ? value.set[0] : value?.set?.[0]?.documentId);
      const showId = reference(data.show);
      const show = showId && await strapi.documents(SHOW).findOne({ documentId: showId, status: 'published' });
      if (!show) throw new errors.ValidationError('Publish the linked show before publishing this page.');
      for (const [field, format] of [['videos', 'video'], ['photos', 'image']]) {
        for (const placement of data[field] || []) {
          const id = reference(placement.media_item);
          const item = id && await strapi.documents(MEDIA).findOne({ documentId: id, status: 'published' });
          if (!item || item.format !== format) throw new errors.ValidationError(`Choose published ${format} media for ${field}.`);
        }
      }
    }
  }
  return next();
};
