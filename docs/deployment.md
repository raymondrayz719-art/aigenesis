# Deployment and operations

## Webdev runtime

Preview uses Vite on port 3000 and an Express API endpoint on port 3001. The production Dockerfile builds the client, starts Express, serves the built static client, and honors the platform `PORT` value (default 3000). The unauthenticated health path is `/_app/health`.

The production image is not a live financial system. It contains SQLite as requested, and the app's default database path points inside the container filesystem. That filesystem is ephemeral, so data can disappear during restart/replacement; replicas do not share it. Do not enable real deposits or payouts or describe the system as production-ready for customer funds.

## Environment and secrets

Configure Manus OAuth through the Webdev platform, not source code. Set the administrator allowlist as an environment secret/configuration available only to the server. Do not commit `.env`, OAuth signing secrets, TOTP secrets, wallet keys, or provider tokens. TOTP secrets are encrypted in SQLite using a key derived from the platform JWT signing key; keep backups protected and re-enroll if that signing key is rotated.

## Backups and restore

For local/test deployments, stop the API before a file-level copy, or use SQLite's `.backup` operation while running. Back up the SQLite database, store the copy encrypted off-host, retain a tested copy of the matching source/migrations, and verify restore into a disposable environment. Never restore over a live database without a maintenance window and validation. Keep financial migrations forward-only and do not delete ledger records.

A live financial system needs a durable database backup schedule, point-in-time recovery, reconciliation after restore, key/secret recovery, and documented owner-approved incident procedures. The current container does not provide these guarantees.

## External integrations not configured

1. **Identity provider:** Manus OAuth environment is platform-owned and must be present for login.
2. **Blockchain deposit verification and receiving wallets:** no address allocator or verifier is implemented/configured.
3. **Fee/main wallet settlement:** no custody or settlement adapter is implemented.
4. **Live market data:** the worker uses generated test values only.
5. **Crypto valuation for withdrawals:** no trusted USD/asset pricing and reserve valuation source exists.
6. **Payout custody and chain signer:** no key custody, transaction creation/signing, broadcast, confirmation monitor, or payout adapter exists.
7. **Email/SMS:** no customer email or phone delivery provider is configured.

Never infer integration readiness from a variable name. Real-money capabilities are disabled in code until proper provider adapters, verification, custody, operational controls, and external review are implemented.
