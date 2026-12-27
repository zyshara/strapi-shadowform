# CMS change notes

## 2026-12-27 — Local account worker

The web pilot launches `scripts/local-account-worker.js` as a child with development SQLite. It only accepts Discord sign-in and current-account checks over the parent process channel. No public API or deployment settings changed.

## 2026-12-27 — Shared account pilot

Tested four internal collections with the Strapi 5 query engine. Explicit unique indexes prevent duplicate provider identities and memberships at the database layer. No existing user schema changes, provider credentials or production migration. See the [pilot notes](architecture.md#shared-accounts-pilot-local-feature-branch).

## 2026-12-27 — Retire wedding functionality

Remove the dietary restriction, guest profile, invite token, quest log and RSVP APIs, their generated types and the guest profile relation on the shared user. Keep shared user accounts, plugin roles and unrelated CMS content. The frontend retires the old password reset page separately.

Strapi schema synchronization can remove stored data on startup. A backup is part of the release procedure. Git records the code change. Heroku releases and database backup history record operational status.
