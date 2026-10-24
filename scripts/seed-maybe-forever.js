'use strict';
// Dry-run by default. API writes create/update drafts; existing published content
// stays published as-is until an editor explicitly publishes the new drafts.
require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const APPLY = process.argv.includes('--apply');
const base = process.env.STRAPI_API_URL;
const token = process.env.STRAPI_API_TOKEN;
const sourceId = 'DOD-P033-L01';
const artistNames = ['Bleep Bloop', 'Lord Genmu', 'BOSTN', 'Wylie Cable'];
const flyerPath = path.join(__dirname, '../seed-assets/dod-maybe-forever-2023.webp');
async function api(endpoint, { method = 'GET', data, form } = {}) {
  const url = new URL(endpoint, base);
  const response = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(!form && data ? { 'Content-Type': 'application/json' } : {}) }, body: form || (data ? JSON.stringify({ data }) : undefined), signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${method} ${url.pathname}: HTTP ${response.status}. Check deployment and API-token permissions.`);
  return response.json();
}
async function list(collection, query = {}) {
  const records = [];
  for (let page = 1;;page++) {
    const params = new URLSearchParams({ ...query, 'pagination[page]': String(page), 'pagination[pageSize]': '100' });
    const body = await api(`/api/${collection}?${params}`);
    records.push(...body.data);
    if (page >= (body.meta?.pagination?.pageCount || 1)) return records;
  }
}
async function upsert(collection, key, value, data) {
  const existing = await list(collection, { status: 'draft', [`filters[${key}][$eq]`]: value });
  if (existing.length > 1) throw new Error(`Ambiguous ${collection} ${key}: ${value}`);
  const endpoint = `/api/${collection}${existing[0] ? `/${existing[0].documentId}` : ''}?status=draft`;
  return (await api(endpoint, { method: existing[0] ? 'PUT' : 'POST', data })).data;
}
async function main() {
  await fs.access(flyerPath);
  if (!APPLY) {
    console.log('DRY RUN: upsert 1 Show, 3 Media Items (flyer + two recordings), 1 Show Page as DRAFTS; reuse roster artists and flyer upload. No API calls or writes.');
    console.log('Use --apply after deploying the schemas. Set STRAPI_API_URL and STRAPI_API_TOKEN; never put credentials in command arguments.');
    return;
  }
  if (!base || !token) throw new Error('Set STRAPI_API_URL and STRAPI_API_TOKEN.');
  // Preflight every collection before making any mutation.
  await Promise.all(['dome-of-doom-shows', 'dome-of-doom-show-pages', 'dome-of-doom-media-items'].map(collection => list(collection, { status: 'draft', 'pagination[pageSize]': '1' })));
  const roster = await list('dome-of-doom-artists', { 'populate[derived]': 'true', 'populate[overrides]': 'true' });
  const findArtist = name => roster.find(artist => (artist.overrides?.name || artist.derived?.name || artist.name || '').trim().toLowerCase() === name.toLowerCase());
  const artists = artistNames.map(findArtist).filter(Boolean).map(artist => artist.documentId);
  const missing = artistNames.filter(name => !findArtist(name));
  if (missing.length) throw new Error(`Missing published roster artists: ${missing.join(', ')}. Resolve these relations before importing; no roster entries will be created.`);
  const existingUploads = await api('/api/upload/files?filters[name][$eq]=dod-maybe-forever-2023.webp');
  let upload = existingUploads[0];
  if (!upload) {
    const form = new FormData();
    form.append('files', new Blob([await fs.readFile(flyerPath)], { type: 'image/webp' }), 'dod-maybe-forever-2023.webp');
    upload = (await api('/api/upload', { method: 'POST', form }))[0];
  }
  const show = await upsert('dome-of-doom-shows', 'source_id', sourceId, {
    source_id: sourceId, name: 'Maybe Forever x Dome of Doom Takeover', date: '2023-07-22', end_date: '2023-07-23',
    start_time: '22:00:00.000', end_time: '04:00:00.000', timezone: 'America/Denver', date_kind: 'event', type: 'Show',
    venue: 'Secret location', city: 'Denver', state: 'CO', country: 'US', artists,
    link: 'https://www.tickettailor.com/events/maybeforever/953469', verification: 'checked',
    source_urls: ['https://www.tickettailor.com/events/maybeforever/953469'], source_notes: 'Ticket listing and supplied flyer verified. Address was secret; do not invent a club name.',
  });
  const media = [];
  for (const data of [
    { source_id: 'maybe-forever-flyer', title: 'Maybe Forever x Dome of Doom Takeover flyer', format: 'image', category: 'flyer', image: upload.id, alt_text: 'Bleep Bloop, Lord Genmu, BOSTN, Wylie Cable and SWAMPZ. Maybe Forever x Dome of Doom Takeover, Denver, July 22, 2023.' },
    { source_id: 'maybe-forever-recording-1', title: 'Lord Genmu — Live at Maybe Forever', format: 'video', category: 'live_set', video_url: 'https://www.youtube.com/watch?v=tlb-dUAOec4', artists: [findArtist('Lord Genmu').documentId] },
    { source_id: 'maybe-forever-recording-2', title: 'Wylie Cable — Live at Maybe Forever', format: 'video', category: 'live_set', video_url: 'https://www.youtube.com/watch?v=JEOty6YJ-IQ', artists: [findArtist('Wylie Cable').documentId] },
  ]) media.push(await upsert('dome-of-doom-media-items', 'source_id', data.source_id, { ...data, shows: [show.documentId], include_in_media_index: true }));
  await upsert('dome-of-doom-shows', 'source_id', sourceId, { flyer: media[0].documentId });
  await upsert('dome-of-doom-show-pages', 'slug', 'maybe-forever-dome-of-doom-takeover-2023', {
    slug: 'maybe-forever-dome-of-doom-takeover-2023', show: show.documentId,
    description: 'A late-night Dome of Doom label takeover with Maybe Forever in Denver, featuring Bleep Bloop, Lord Genmu, BOSTN, Wylie Cable and SWAMPZ.',
    lineup: [...artistNames, 'SWAMPZ'].map(name => ({ name, ...(findArtist(name) ? { artist: findArtist(name).documentId } : {}) })),
    primary_cta: { label: 'Tickets', kind: 'tickets', url: 'https://www.tickettailor.com/events/maybeforever/953469' },
    links: [{ label: 'Read the recap', kind: 'coverage', url: 'https://theelectrichawk.com/maybe-forever-dome-of-doom/' }],
    videos: media.slice(1).map(item => ({ media_item: item.documentId })), photos: [],
  });
  console.log('Maybe Forever drafts are ready. Review media, show, and page in Strapi before publishing.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
