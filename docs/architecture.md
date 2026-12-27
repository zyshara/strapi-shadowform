# CMS architecture and releases

Strapi 5 owns content models in `src/api`, shared components in `src/components` and user extensions in `src/extensions/users-permissions`. The public site consumes CMS data from a separate Express repository. Strapi administrator access and application user roles are separate.

Development uses SQLite at `.tmp/data.db`. Production uses PostgreSQL via DATABASE_URL. See `config/database.js` and `config/plugins.js` for database and provider settings. Use the repository Node version and keep local values in ignored environment files.

## Local checks

Run `npm ci`, then `npm run strapi -- ts:generate-types` in development and `npm run build`. Inspect the schema diff and generated declarations. Confirm shared user fields and unrelated content types remain intact. Check dependent routes in the web repository.

## Manual deployment

1. Verify the current branch is master, inspect both remotes and confirm the destination app with `heroku apps:info --app strapi-shadowform`. Authenticate with `heroku login` if necessary.
2. Fetch origin and check for divergence. Never force-push to resolve it. Check the Heroku release history for changes absent from GitHub.
3. For model removal, retire dependent clients first. Capture a database backup with `heroku pg:backups:capture --app strapi-shadowform` and confirm completion. Record its ID privately.
4. Review staged paths, run `git diff --cached --check` and commit. Run `git push origin master` followed by `git push heroku master`. If GitHub fails, stop before deploying.
5. Check release status and the live health endpoint. Verify the retired routes and a surviving consumer. Confirm the release corresponds to the intended commit.

For a failed deployment, inspect release status first. An application rollback alone cannot restore dropped tables. Restore a verified backup to a separate database and reconcile later writes before any production restore.
