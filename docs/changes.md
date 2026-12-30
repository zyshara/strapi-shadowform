# CMS change notes

## Automatic raid attendance

Confirmed seats now count toward character history after the scheduled raid ends. The planner logs the change and officers can correct attendance in the historical editor. Unconfirmed and bench entries remain untouched.

## Specialization artwork

The shared registry names a local image for every variant and separates Shaman and Druid Restoration. Stored spec names and roles are unchanged.

## Unified roster and guest confirmation

The raid JSON stores assignment overrides separately from submitted choices. Only a unique current verified character on an eligible account may receive a guest confirmation at publication. Public and PUG-friendly runs allow linking, invite-only runs require a matching invitation, and guild-only guests stay manual. Run node --test scripts/raid-regression.test.js alongside shared account integration checks. Seat moves and tank duty changes preserve confirmation. New placements and changed specs or base roles require confirmation.

## Account time display

Add the private optional timeDisplay field and authenticated preference update. No existing accounts need a backfill.

## Historical planner

Allow guild managers to backfill past runs and audit roster and attendance corrections. Include history beyond 30 days.

## Raid history and delegated confirmations

Record changes from release onward. Managers can confirm for other seated players before the deadline. No schema migration.

## Guild raid picker and invitations

Managers can open scheduled rosters by instance and reset week, browse the guild alongside signups, and privately propose unsigned members. Only published seats request confirmation.

## Raid scheduling controls

Group days, hours and minutes for duration, signup cutoff and confirmation cutoff. Use the run icon grid and raid instance selector. Keep officer notes restricted to existing raid managers.

## Individual raid publication

Added private weekly drafts, character signups, per-run publication, configurable durations and confirmation deadlines, declines and cross-guild overlap checks. Deploy the CMS before the web tenant.

## Phase 3B

Introduced disabled-by-default planner transport, persistent state and a separate snapshot migration script. Test runs default to temporary SQLite. SF_TEST_PG=1 selects a dedicated password-protected PostgreSQL test cluster on IPv4 loopback, with SF_TEST_PORT and SF_TEST_PASSWORD. The test creates a database named with its process ID. Use a disposable cluster. Supplying SF_TEST_SNAPSHOT runs migration checks instead of fixtures. The production connection variable is excluded from tests.

## Guild permissions

The local service resolves permissions from the active account, verified current level 60 characters and a guild roster less than one hour old. Guild ranks 0 and 1 inherit editor access. Only the planner owner and verified guild master can grant editor access to other members. The private leadership JSON stores independent editor and raidLeader flags per Blizzard character. The latter is cosmetic. Grants are removed when a character disappears on a successful sync. Existing explicit memberships for legacy guilds remain supported.

## Upcoming raid management

The local raid service delegates compose, manual, remove and cancel to src/raid-management.js after checking manager permissions, the revision and the guild transaction lock. Slots are one-based in groups of five. Placement changes rotate confirmation tickets, while group-only changes preserve them. Cancellation keeps the record and excludes it from weekly placement checks. Officer notes stay in settings and are sent only to managers. Manual entries use name matching and do not verify account ownership.

## Guild admin panel

The guild admin page at /guilds/:slug/admin allows planner owner, explicit guild admins and verified rank-zero guild masters to edit guild images. Guild master matching requires a current imported level 60 character and fresh Blizzard roster. This grants no scheduling or account permissions. Only guild viewers may fetch the images. The private sf-guild-image model holds center-cropped WebP images in local storage. The original file is discarded. Input limit is 5 MiB and 25 megapixels.

## Signup specs

Primary and flex signup choices use Tank, Healer and DPS. The CMS raid policy supplies and validates the three Forever talent trees for each class. Role selection remains independent of tree choice.

## Weekly raid placements

Officers place Available or Late signups in their primary or flex role, or on the bench. Seat reservations count against tank, healer and combined DPS limits before player confirmation. Only the signer may confirm the current placement. Bench is officer-only and requires explicit promotion. One placement per account, guild, template and NA reset week (Tuesday 07:00 America/Los_Angeles, Blizzard article 24320506). Multiple availability signups remain visible. Release a placement before moving runs. A past bench does not consume a seat.

## Guild directory and scheduling

Guilds lists memberships and links to individual guild composition, roster and raid pages. KDEN keeps /guilds/kden and other guilds use their encoded keys. The dashboard links to overviews. Character pages omit sync timestamps. Raid titles are required, all starts use server time, signup offsets combine days and minutes (default 0 days and 60 minutes), and attendance is always on.

## Raid scheduling and attendance

My Dashboard lists visible future events and open signups per membership. Owners and admins schedule single events at /raids/new. The start defaults to Pacific/Honolulu input. Store UTC and show America/Chicago server time alongside browser local time. Default to guild-only, automatic confirmation, a 60-minute cutoff and attendance on. Public and PUG-friendly guests need imported US PvP Alliance characters. Guests require approval on PUG-friendly events. Invite-only uses full imported names. Available and Late use capacity in confirmation order. Bench is automatic. Composition counts are targets. Managers can mark attendance for 30 days from start. No recurrence or Discord event integration.

## Personal dashboard

My guilds combines explicit memberships and fresh US Forever roster matches by character ID, deduplicated by guild key. Owner access alone does not imply membership. The dashboard shows character levels inline. Class composition stays on the guild page. KDEN remains the only configured guild detail route.

## Per-raid signups

The member planner at /guilds/kden shows scheduling controls to owners and explicit admins. Events use Pacific wall time stored in UTC. Each verified member can sign up one of their matching characters per event, edit or withdraw before start. The private sf-raid record stores the required role and spec plus an optional complete flex pair per signup. Specs are free text. Guild rank and roster-wide role assignments have been removed. No PUG enrollment yet.

## Planner dashboard and roster roles

The server-rendered local planner uses /dashboard, /guilds/kden, /guilds/kden/roster and /settings. The owner and explicit guild admins can assign a raid role per Blizzard character ID through POST /guilds/kden/role. The worker checks the session actor and current roster. Guild raidRoles survive snapshot replacement and never grant account permissions. This pilot has no production routes or raid scheduling yet.

## KDEN roster

The local pilot checks Forever US guild 35728 (KDEN, PvP Alliance) on startup and every 30 minutes while running. Only complete matching responses replace the private level 60 snapshot on sf-guild. The KDEN roster page is restricted to owners, explicit members and verified players. Imported current level 60 character IDs grant member access dynamically for snapshots up to one hour old. Guild rank grants no privileges. Explicit roles and raid eligibility remain separate.

## Persistent level 60 characters

The local US Forever import saves every level 60 character automatically. There is no main designation. Express requests wow.profile separately, verifies the linked Battle.net subject and sends filtered rows to the private worker. Strapi rechecks ownership and level, then updates sf-character records transactionally by account, identity, version, region and Blizzard ID (normalized name fallback). Missing characters become inactive on successful refresh. Guild membership remains unchanged.

## Forever character preview

The local verifyBattleNet worker operation checks an active account against its linked Battle.net subject. It cannot create or attach identities.

## Local Battle.net linking

The private worker supports both login providers and explicit linking to an active account. It returns linked provider names and reports conflicts without merging accounts.

## 2026-12-27 — Local account worker

The web pilot launches `scripts/local-account-worker.js` as a child with development SQLite. It only accepts Discord sign-in and current-account checks over the parent process channel. No public API or deployment settings changed.

## 2026-12-27 — Shared account pilot

Tested four internal collections with the Strapi 5 query engine. Explicit unique indexes prevent duplicate provider identities and memberships at the database layer. No existing user schema changes, provider credentials or production migration. See the [pilot notes](architecture.md#shared-accounts-pilot-local-feature-branch).

## 2026-12-27 — Retire wedding functionality

Remove the dietary restriction, guest profile, invite token, quest log and RSVP APIs, their generated types and the guest profile relation on the shared user. Keep shared user accounts, plugin roles and unrelated CMS content. The frontend retires the old password reset page separately.

Strapi schema synchronization can remove stored data on startup. A backup is part of the release procedure. Git records the code change. Heroku releases and database backup history record operational status.

## December 28, 2026 · Phase 4

Strapi validates Battle.net IDs against fresh KDEN and CUZZOS rosters, creates accounts transactionally, and rechecks eligibility on session reads and protected operations. The owner bypasses guild membership checks.
Guild members can read attendance for non-cancelled guild, public and PUG raids in the last 30 days. Member history omits private fields and all management controls.
Planner owner can preview a guild character and role from the footer. Preview is read-only, scoped to one guild and uses no other account session.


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
