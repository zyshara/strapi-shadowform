# Dome of Doom events and media

The existing Show `name`, `date`, and `link` fields are retained. Existing records do not need an immediate migration. All three collections support Draft & Publish.

## Ownership

- **Show** owns event facts: name, date/end_date, optional local start_time/end_time with an IANA timezone, date_kind (event/performance/festival), optional festival dates, type (Show/Festival/Radio/Tour), venue/city/state/country, tour_name, artists, flyer, and the external link.
- `artists` contains **Dome of Doom artists only**. It is the index/artist-page attribution and filter source. Guest names are not new roster records.
- `source_id` is a stable, unique import key. Verification and private source notes/URLs support the historical inventory without putting editorial notes in the public API.
- **Show Page** has an optional one-to-one relationship with Show and a unique slug. It owns description, ordered full-lineup credits (name plus optional artist relation), primary CTA, additional links, and ordered video/photo placements.
- Page placements reference **Media Items**. Placement captions can vary by page; asset metadata and credits remain on the item.
- **Media Item** is an image or YouTube video, categorized as flyer/photograph/live_set/interview/music_video/recap/other. It stores title, uploaded image or video_url, optional thumbnail, alt text, description, credit/credit_url, date, associated shows/artists and `include_in_media_index` (default true, including flyers). It has no public detail-page slug.
- Removing Media-page visibility does not remove an item from an event page. Unpublishing a media item removes it from public selections.
- Reuse the Show's flyer for the index and page hero. The Media Item may associate with the same Show for future Media-page filtering; the importer sets both links.

## Dates

`date` is always a local calendar date, never midnight converted through a server timezone. The optional end_date is inclusive; an overnight show can end on the following day. Times are local wall-clock values and require `timezone`, e.g. America/Denver. Festival start/end dates preserve the larger festival range when the artist's actual performance date is known. If only the festival dates are known, set date_kind=festival and use the festival range as date/end_date; the index labels it explicitly. Unknown times remain empty.

## Links and publishing

The index uses the internal page only when that page is published; otherwise it retains Show.link. A ticket-kind primary CTA is displayed as **Original Ticket Listing** after the event. Other CTA labels are preserved. Secondary links can identify ticketing, Bandsintown, Facebook, Resident Advisor, coverage or another destination.

Publish in order: media, Show, then Show Page. A page cannot publish without a published Show or with draft/mismatched video/photo placements. Image media require an upload and alt text before publication. Video URLs are validated and normalized to canonical YouTube watch URLs without tracking parameters. Source notes/URLs are private schema attributes.

## First entry: Maybe Forever

The bundled seed includes the supplied flyer, both YouTube recordings, the five-name full lineup (including guest SWAMPZ), and four existing roster artist relations. It does not create roster artists or import the other historical events.

After deploying this repository and giving the existing private API token appropriate permissions for these collections and uploads:

```bash
node scripts/seed-maybe-forever.js
node scripts/seed-maybe-forever.js --apply
```

The first command is an entirely offline dry run. The second reads STRAPI_API_URL and STRAPI_API_TOKEN from the environment / local .env, preflights the collections and artist matches, reuses the flyer upload, and upserts **drafts only** using source_id/slug. Reruns replace the example's owned draft fields and ordered media placements; do not use it to preserve hand edits to this seed entry. It never publishes or modifies permission settings. Existing published versions remain unchanged until an editor publishes the drafts. Writes are sequential, not transactional; rerun after resolving a partial failure.

The frontend implementation is gated by `DOD_SHOWS_SOURCE=cms` on shadowform.net. Leave it unset until the CMS schema is deployed and the intended event inventory has been populated and published. With it unset, the reviewed local index and Maybe Forever prototype remain visible. Enabling it selects published CMS records exclusively, not a merge with fixtures; currently published legacy Shows lack most of the new metadata and must be reviewed before rollout. Unknown or unpublished page slugs return 404.

## Verification

```bash
node scripts/test-event-models.js
npm run build
```

The integration check creates a temporary, isolated SQLite app, tests draft/publish relationships and validation, destroys it and removes its temporary database. It does not load this project's .env or connect to its production database. Do not run broad import/publishing jobs as part of application bootstrap.
