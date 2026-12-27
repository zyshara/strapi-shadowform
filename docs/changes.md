# CMS change notes

## 2026-12-27 — Retire wedding functionality

Remove the dietary restriction, guest profile, invite token, quest log and RSVP APIs, their generated types and the guest profile relation on the shared user. Keep shared user accounts, plugin roles and unrelated CMS content. The frontend retires the old password reset page separately.

Strapi schema synchronization can remove stored data on startup. A backup is part of the release procedure. Git records the code change. Heroku releases and database backup history record operational status.
