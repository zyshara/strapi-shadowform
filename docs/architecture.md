# CMS architecture and releases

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
