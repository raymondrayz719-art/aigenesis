# Architecture and financial boundaries

## Application shape

The product is a React/Vite client with an Express API and `better-sqlite3` persistence. The development Preview uses Vite on port 3000 and the API on port 3001; Vite proxies `/api` and `/events` requests to Express. The production container builds the React assets and serves them from Express on the platform-provided port. API handlers validate input and permissions on the server.

The code is grouped into `src/client`, `src/server`, `migrations`, `tests`, and `docs`. The database schema is in numbered SQL migrations. SQLite enables foreign keys, WAL journaling, full synchronous commits, and a busy timeout. UUIDs identify records. Account postings are append-only journal rows grouped into balanced transactions, with idempotency keys for financial movements. Amounts are integer cents; crypto reserve amounts, if added by a real verifier later, are stored in atomic units.

## Authentication and permissions

Sign-in uses Manus OAuth. The application maps the provider's `openId` to a local user row. New identities receive the standard user role; an administrator role is assigned only to identities in the server-side `ADMIN_OPEN_IDS` allowlist. The app does not implement local passwords or claim provider email verification unless it is furnished by the provider.

The application session cookie is `webdev_app_session`, set as `Secure; SameSite=None` for the HTTPS embedded Preview. OAuth uses a short-lived, single-use nonce cookie and validates state before code exchange. Every sensitive API resolves the signed session, checks the application identity and role, and validates CSRF headers for writes. Admin APIs require TOTP verification. TOTP secrets are encrypted at rest using a key derived from `MANUS_JWT_SECRET`; rotating that platform key requires re-enrolling admin authenticators.

## Accounting and deposits

`financial_accounts`, `account_transactions`, and `financial_ledger` separate account projections from immutable postings. A deposit credit must be backed by a verified chain transaction and is posted as an auditable journal event that separates the user's credit from the default $4 platform fee. `recordVerifiedDeposit` is a domain service for a future verifier; no API currently calls it because no provider or receiving wallet is configured. The public deposit endpoint returns an explicit unavailable response and never creates a fake confirmation or address.

Account balances are projections of ledger entries. Client APIs cannot edit them. Simulation allocations are transfers between the user's available and allocated ledger accounts. Internally simulated P/L has a balancing simulation counter-entry and a `trading_results` row; it is not cash or exchange proceeds.

## Trading and withdrawals

The worker runs in the Express process independently of browsers. It operates only on generated test prices and internal simulated positions. It records market/position events, applies configurable stop loss, take profit, risk, max-position, duration, and daily-loss rules, and releases remaining allocation when sessions stop or expire. These operations are not external orders.

The withdrawal UI and review APIs are present, but real request acceptance/approval/payout remain fail-closed. A crypto reserve in atomic units cannot be compared to a USD-denominated request without a trusted USD-to-asset valuation source. No verified reserve reconciler, custody provider, valuation service, or signed payout adapter exists, so the system refuses submission or payout rather than creating an unsupported promise. Reserve records are not seeded with fake amounts.

## Production limitations

Webdev server containers have ephemeral writable filesystems and may run multiple instances. A SQLite file in the container is not durable production storage. Before any public financial use, move to a durable database or provide a verified persistent volume and single-writer/backup strategy. Also require independent security/legal/custody review, actual-chain deposit verification, reserve reconciliation, a trusted price source, and a payout adapter. `PAYOUT_PROVIDER` or `DEPOSIT_PROVIDER` text in the environment alone never enables financial operations.
