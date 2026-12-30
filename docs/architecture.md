# CMS architecture and releases

### Attendance from confirmations

Strapi runs a minute-based attendance job for raids starting from 2026-12-30 07:51:29 UTC. The first tick after a restart checks the entire rollout period. Later ticks look back one maximum raid duration from the last successful check. After the scheduled end, confirmed primary and flex seats without a recorded mark become Present. The job uses the same transaction lock as officer edits, rereads the persisted roster and writes the audit entry with the changed rows. Explicit marks including Unmarked survive retries. Cancelled, deleted and manually backfilled raids are excluded.

The private planner service uses POST /api/internal/planner with an explicit owner gate and dedicated server credential. Its controller rejects non-HTTPS requests and checks the credential before dispatch. The configured Koa proxy setting requires a trusted TLS-terminating router. Only known operations reach the shared account service. Do not add generic CRUD routes for private planner models. The sf-state model holds hashed session identifiers, one-use login attempts and sync leases. Expired rows are ignored on reads and collected on writes. The production database remains the existing Strapi PostgreSQL pool.

Strapi 5 owns content models in `src/api`, shared components in `src/components` and user extensions in `src/extensions/users-permissions`. The public site consumes CMS data from a separate Express repository. Strapi administrator access and application user roles are separate.

Development uses SQLite at `.tmp/data.db`. Production uses PostgreSQL via DATABASE_URL. See `config/database.js` and `config/plugins.js` for database and provider settings. Use the repository Node version and keep local values in ignored environment files.

## Local checks

### Shared accounts pilot (local feature branch)

Run `node scripts/test-shared-accounts.js` from the CMS root. It starts Strapi without a listener, uses a separate test SQLite database and synthetic secrets, and removes the test database after shutdown. Never run the pilot against production data.

The internal service in `src/api/sf-account/services/sf-account.js` owns four collections. No public REST routers are generated for these collections. Keep content-manager editing disabled. Missing `SF_PLANNER_OWNER_ID` grants no owner. Provision that single account UUID outside the browser after verifying its owner. This privilege applies to the planner only.

- Accounts are independent of Strapi admin users. Only associate an existing users-permissions user after proof of both accounts. Never create a synthetic email or use email matching. A blocked linked user loses planner access. Resolve account deletion and recovery rules before allowing real links.
- Identity keys use provider plus numeric subject as text. Unique indexes enforce both one owner per provider identity and one identity per provider per account. The built-in provider login service requires email, so leave it unchanged.
- Guilds have stable UUIDs. Membership keys combine guild and account UUIDs. Only the planner owner can create guilds and appoint officers. Creating a guild and assigning the first admin share a transaction.
- Express should own OAuth, sessions and CSRF checks. It must authenticate to a narrow private CMS interface. Do not let browsers submit actor IDs or verified identities. No HTTP bridge exists yet.

Before release, run PostgreSQL concurrency and restart tests against a disposable database. Test session revocation, account deletion, ID collisions, simultaneous links and officer demotions. Review audit records and backup/restore. The [Strapi transaction helper](https://docs.strapi.io/cms/database-transactions) is experimental. Recheck it on upgrades.

Run `npm ci`, then `npm run strapi -- ts:generate-types` in development and `npm run build`. Inspect the schema diff and generated declarations. Confirm shared user fields and unrelated content types remain intact. Check dependent routes in the web repository.

## Manual deployment

1. Verify the current branch is master, inspect both remotes and confirm the destination app with `heroku apps:info --app strapi-shadowform`. Authenticate with `heroku login` if necessary.
2. Fetch origin and check for divergence. Never force-push to resolve it. Check the Heroku release history for changes absent from GitHub.
3. For model removal, retire dependent clients first. Capture a database backup with `heroku pg:backups:capture --app strapi-shadowform` and confirm completion. Record its ID privately.
4. Review staged paths, run `git diff --cached --check` and commit. Run `git push origin master` followed by `git push heroku master`. If GitHub fails, stop before deploying.
5. Check release status and the live health endpoint. Verify the retired routes and a surviving consumer. Confirm the release corresponds to the intended commit.

For a failed deployment, inspect release status first. An application rollback alone cannot restore dropped tables. Restore a verified backup to a separate database and reconcile later writes before any production restore.

### Local identity linking

The private worker supports both login providers and explicit linking to an active account. It returns linked provider names and reports conflicts without merging accounts.

### Character imports

The local US Forever import saves every level 60 character automatically. There is no main designation. Express requests wow.profile separately, verifies the linked Battle.net subject and sends filtered rows to the private worker. Strapi rechecks ownership and level, then updates sf-character records transactionally by account, identity, version, region and Blizzard ID (normalized name fallback). Missing characters become inactive on successful refresh. Guild membership remains unchanged.

### KDEN roster

The local pilot checks Forever US guild 35728 (KDEN, PvP Alliance) on startup and every 30 minutes while running. Only complete matching responses replace the private level 60 snapshot on sf-guild. The KDEN roster page is restricted to owners, explicit members and verified players. Imported current level 60 character IDs grant member access dynamically for snapshots up to one hour old. Guild rank grants no raid permissions. Explicit roles and raid eligibility remain separate.

### Planner and raid signups

Each player chooses one imported character per raid, with primary and optional flex role/spec. My Dashboard lists visible future events and open signups per membership. Owners and admins schedule single events at /raids/new. Start times use the America/Chicago server clock. Store UTC and show America/Chicago server time alongside browser local time. Default to guild-only with a 60-minute cutoff. Public and PUG-friendly guests need imported US PvP Alliance characters. Invite-only uses full imported names. Managers can mark attendance for 30 days from start. No recurrence or Discord event integration.

### Dashboard memberships

My guilds combines explicit memberships and fresh US Forever roster matches by character ID, deduplicated by guild key. Owner access alone does not imply membership. The dashboard shows character levels inline. Class composition stays on the guild page. Guilds lists memberships and links to individual guild composition, roster and raid pages. KDEN keeps /guilds/kden and other guilds use their encoded keys. The dashboard links to overviews. Character pages omit sync timestamps. Raid titles are required, all starts use server time, signup offsets combine days and minutes (default 0 days and 60 minutes), and attendance is always on.

### Raid placements

Officers place Available or Late signups in their primary or flex role, or on the bench. Seat reservations count against tank, healer and combined DPS limits before player confirmation. Only the signer may confirm the current placement. Bench is officer-only and requires explicit promotion. One placement per account, guild, template and NA reset week (Tuesday 07:00 America/Los_Angeles, Blizzard article 24320506). Multiple availability signups remain visible. Release a placement before moving runs. A past bench does not consume a seat.

### Signup specs

Primary and flex signup choices use Tank, Healer and DPS. The CMS raid policy supplies and validates the three Forever talent trees for each class. Role selection remains independent of tree choice.

### Guild appearance

The guild admin page at /guilds/:slug/admin allows planner owner, explicit guild admins and verified rank-zero guild masters to edit guild images. Guild master matching requires a current imported level 60 character and fresh Blizzard roster. This grants no scheduling or account permissions. Only guild viewers may fetch the images. The private sf-guild-image model holds center-cropped WebP images in local storage. The original file is discarded. Input limit is 5 MiB and 25 megapixels.

## Guild beta

Strapi validates Battle.net IDs against fresh KDEN and CUZZOS rosters, creates accounts transactionally, and rechecks eligibility on session reads and protected operations. The owner bypasses guild membership checks. Set SF_PLANNER_MODE to guild on both apps to open registration. Restore owner mode on both to restrict access. Other values disable the planner.
View As simulates a roster character through the existing calendar, with synthetic confirmation tickets. Only the planner owner can request it. A session-bound browser cookie selects the preview across tabs. The web app blocks writes during preview and replaces mutation form targets.

## Weekly raid planning

The officer planner at /raids/:key?plan groups runs by guild, template and Pacific reset week. Signups are per character. Store private drafts by character ID in sf-raid settings. A revision check prevents stale writes. Publishing one run validates against live seats, preserves unchanged assignment tickets and asks newly assigned players to confirm. Bench entries never reserve a seat. Role counts are suggestions. Withdrawals, declined spots and edited signups clear the affected draft entry.

A character may hold one seat per guild, raid template and week. Separate characters on one account may take different runs when their intervals do not overlap. Check all guilds during publication, confirmation and time edits under a shared transaction lock. Start is inclusive, end is exclusive. Manual guests lack account links and are matched by normalized name. Default duration is 180 minutes. New schedules default to a 24-hour confirmation offset. Legacy raids retain confirmation until start. Missed deadlines leave the seat for officer review. Declines release it immediately. No schema migration is needed.

Schedule forms submit three offsets. Express validates and converts them to integer minutes. The CMS prefers confirmMinutes over legacy hours and accepts old requests. Existing raids retain their cutoff, while new and duplicated raids default to 1440 minutes. No schema migration is needed.

### Guild planner and unsigned characters

The guild planner route groups active runs by guild, template and reset week. Its roster comes from the same guild as the selected raid. Proposed members travel separately from indexed signup fields and live only in the private settings draft. The CMS rechecks the current guild roster, submitted class spec, invitation list and authenticated manager. Publication resolves the current Battle.net character owner on the server, checks overlaps, then creates an Invited row with a normal confirmation ticket for a seat. A bench placement has no ticket. Unlinked characters block publication until linked or removed. No account identifiers are accepted from the planner.

## Raid audit history

Raid settings retain the latest 200 saved changes per run, excluding private draft autosaves. The raid write and audit entry share a transaction. Only managers receive history. Internal actor keys stay in storage, while display names use the signup or a guild character. Historical members receive a personal match flag without credentials. Manager confirmations check the published seat, revision, authority, deadline, capacity and overlap.

Historical edits use a single revision-checked raid write. New guild rows derive identity from the guild roster, manual guests receive independent IDs, and existing snapshots preserve identity. Backfills have no scheduling side effects. Calendar access includes older history and skips sibling searches for completed raids.

The private nullable sf_accounts.time_display field stores auto, local or server per active account. A missing preference uses auto. Time zones and calendar dates are resolved on the client.


### Character profiles
Private sf_character_profiles stores optional class-validated trees per Forever US Blizzard ID. Only current linked level 60s populate personal lists. Owners or managers with a fresh matching roster can save preferences. Personal attendance includes guest runs without exposing other attendees or granting host access.
\n\n### Forever role resolution, phase 1\nStrapi src/forever-specs.js owns class trees, role variants, icons and composition groups. From the web repo run `node scripts/sync-forever-specs.mjs ../shadowform-strapi-accounts` to regenerate the browser module. Append `--check` to verify parity. Ship Strapi first because signup choices now carry characterClass. Feral Combat requires Tank (Bear) or DPS (Cat). Preserve explicit historical assignments. Unknown and ambiguous choices have no inferred role. Profile role persistence and migrations remain pending.\n
### Character role storage, phase 2
Strapi adds private nullable mainRole and offRole to sf_character_profiles. After schema sync, bootstrap fills only null roles for Forever US tree names with one role across all registered classes. Ambiguous Feral Combat stays unresolved. No raid data changes. Legacy spec-only requests preserve matching saved roles, preferring the same slot. Role-aware requests require a valid role for each hybrid choice. Main and Off Spec can share a tree with different roles. Clearing a slot clears its role. Profile editing UI follows separately.

### Character role presentation, phase 3
Character profiles, personal cards and guild rosters use registry labels and role-specific icons. Unresolved Feral trees prompt for a choice. The editor saves canonical tree and role pairs and keeps Off Spec optional. Personal raid history uses the recorded role and spec independently of profile changes.

### Raid spec variants
Post the original spec and canonical role separately. Hybrid selections must match the registry. Draft assignments still reference primary or flex. Historical edits preserve unknown legacy values and existing duty labels. Test the dual Feral lifecycle in scripts/test-shared-accounts.js in the CMS. Verify registry parity before web release.

### Raid cancellation and deletion
Managers can cancel upcoming raids with a required public-to-viewers reason of at most 500 characters. Cancelled runs retain the original roster in storage but release conflicts and display a read-only notice. Guild masters and the site owner can restore future cancellations with placements and drafts cleared. Only those roles can soft-delete raids. Deleted runs are excluded from all planner reads and cannot be restored in the UI. Manual player entry and signup removal are immediate actions inside Raid Planner.

### Account directory and provider cards
Only the real planner owner can open /owner/accounts. View As is denied. Search runs locally in the browser. Directory rows contain join date, display tags, current linked level 60 characters, registered guild matches and spec choices. Provider subjects remain private. The optional sf_identity displayTag is updated after verified OAuth login, link, import or refresh only for a matching identity. Deploy CMS before web. No token retention or new scopes.

### Raid names and roster navigation
Pass the run icon through calendar, alternate run and history projections. Use raidTitle for display only. Roster links resolve against the visible host guild roster or the signed-in character. Unmatched players remain plain text.

## Shared roster editor

The raid JSON stores assignment overrides separately from submitted choices. Only a unique current verified character on an eligible account may receive a guest confirmation at publication. Public and PUG-friendly runs allow linking, invite-only runs require a matching invitation, and guild-only guests stay manual. Run node --test scripts/raid-regression.test.js alongside shared account integration checks.
