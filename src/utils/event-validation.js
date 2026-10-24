'use strict';
const { errors } = require('@strapi/utils');
const fail = message => { throw new errors.ValidationError(message); };
function httpUrl(value, label) {
  if (!value) return;
  try { const url = new URL(value); if (!['https:', 'http:'].includes(url.protocol)) throw new Error(); }
  catch { fail(`${label} must be an absolute HTTP(S) URL.`); }
}
function validateEvent(data) {
  if (data.end_date && data.date && data.end_date < data.date) fail('End date must not precede the start date.');
  if (data.festival_start_date && data.festival_end_date && data.festival_end_date < data.festival_start_date) fail('Festival end date must not precede its start date.');
  if (data.timezone) {
    try { new Intl.DateTimeFormat('en', { timeZone: data.timezone }); }
    catch { fail('Use a valid IANA timezone, for example America/Denver.'); }
  }
  if ((data.start_time || data.end_time) && !data.timezone) fail('Timed events need an IANA timezone.');
  if (data.country && !/^[A-Z]{2}$/.test(data.country)) fail('Country must be a two-letter uppercase code.');
  httpUrl(data.link, 'Event link');
}
function youtubeUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    const id = host === 'youtu.be' ? url.pathname.slice(1) :
      ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(host) ?
      (url.pathname === '/watch' ? url.searchParams.get('v') : /^\/(embed|shorts|live)\//.test(url.pathname) ? url.pathname.split('/')[2] : null) : null;
    return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube.com/watch?v=${id}` : null;
  } catch { return null; }
}
function validateMedia(data, publishing) {
  if (data.video_url && !youtubeUrl(data.video_url)) fail('Video URL must identify a valid YouTube video.');
  if (data.format === 'image' && data.video_url) fail('Images cannot have a video URL.');
  if (data.format === 'video' && data.image) fail('Use thumbnail, rather than image, for a video cover.');
  if (['flyer', 'photograph'].includes(data.category) && data.format !== 'image') fail('Flyers and photographs must use the image format.');
  if (['live_set', 'interview', 'music_video'].includes(data.category) && data.format !== 'video') fail('This category requires the video format.');
  if (publishing && data.format === 'image' && !data.image) fail('Upload an image before publishing.');
  if (publishing && data.format === 'video' && !data.video_url) fail('Add a video URL before publishing.');
  if (publishing && data.format === 'image' && !data.alt_text?.trim()) fail('Add image alt text before publishing.');
  httpUrl(data.credit_url, 'Credit URL');
}
module.exports = { validateEvent, validateMedia, youtubeUrl, httpUrl };
