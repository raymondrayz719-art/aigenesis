# AI Genesis Pro

AI Genesis Pro is a test-mode account and internal trading simulation app built with React, JavaScript, Node.js, Express, and `better-sqlite3`. It does not place external exchange orders, accept real crypto deposits, or send real payouts in this build. Account-performance calculations are simulation records, not exchange earnings or crypto held for users.

## Start development

Requirements: Node.js 22+ and pnpm 11.25.0. Copy `.env.example` to `.env` only for local settings that you actually use, then run:

```sh
pnpm install
pnpm dev
```

The Vite application runs on port 3000 and the API on port 3001. SQLite is created at `data/ai-genesis.sqlite` by default. Use `pnpm test` for automated checks and `pnpm build` for a production frontend build.

Manus OAuth and the embedded Preview session use platform-provided runtime values. If OAuth is unavailable, the login screen stays disabled; there is no seeded/demo user or development authentication bypass. In a standalone deployment, set a valid `PUBLIC_APP_URL` matching the externally reachable app origin and provision `ADMIN_OPEN_IDS` with comma-separated provider `openId` identities. Never use email addresses as admin identifiers. Admins must enroll and verify TOTP before accessing admin APIs.

## Environment variables

`DATABASE_PATH` selects the local SQLite file. `PORT` selects the API's listener; published runtime defaults to 3000. `PUBLIC_APP_URL` sets the trusted public OAuth callback origin. The Webdev runtime supplies `MANUS_PROJECT_ID`, `MANUS_OAUTH_PORTAL_URL`, `MANUS_OAUTH_API_URL`, and `MANUS_JWT_SECRET`; do not copy them into source or browser bundles. `ADMIN_OPEN_IDS` is the server-only administrator allowlist. `MARKET_DATA_MODE` remains `simulation` in this build.

No deposit/payout flags enable real operations. The adapters are not implemented, and the API fails closed even if similarly named environment variables are added.

## Database backup and recovery

Stop the API before copying the SQLite database and its sidecars. With WAL enabled, use SQLite's online backup API or `sqlite3 data/ai-genesis.sqlite ".backup 'backup.sqlite'"` rather than copying only the main file while the service is writing. Store backups encrypted and off-host, restrict access, and periodically test restore into a separate database. The migration history is in `schema_migrations`; migrations are applied on startup.

This is a development/test backup procedure, not a production financial recovery plan. A deployed Webdev container's writable filesystem is ephemeral and not shared across replicas. Do not rely on its SQLite file for durable balances or real customer funds.

## Production boundary

The included Dockerfile builds and serves the application, but a successful container build does not make SQLite data durable. Do not publish as a live-money service until the database is moved to durable transactional storage or a suitable persistent volume is engineered and reviewed. Real deposits require address provisioning, genuine blockchain/network/asset/amount/confirmation verification, duplicate prevention, and reconciliation. Real payouts additionally require verified wallet reserves, an auditable conversion source, custody key management, transaction signing, chain monitoring, retry/recovery workflows, and independent legal/security review.

See [architecture](docs/architecture.md), [API reference](docs/api.md), and [operations](docs/deployment.md) for details.
