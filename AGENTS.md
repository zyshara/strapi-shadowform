# Shadowform CMS development

Read [architecture and releases](docs/architecture.md) and [change notes](docs/changes.md). Check current schemas and Git status before editing. The companion web app lives in the shadowform.net repository.

- Keep development on local SQLite. Never use production credentials for local schema tests.
- Check both repositories for consumers before removing a field, relation or API. Confirm a recoverable backup before destructive production changes.
- Keep secrets and guest data out of Git, logs and documentation. Review generated type diffs for unrelated drift.
- Record durable decisions in the architecture notes and behavior changes in the change log. A GitHub push alone does not deploy this CMS.
