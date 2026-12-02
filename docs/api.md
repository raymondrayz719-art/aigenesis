# API reference

All endpoints use same-origin JSON under `/api`. Protected requests authenticate with `webdev_app_session`. Mutating authenticated requests require an `x-csrf-token` returned by `GET /api/auth/session`. Client mutations also send an `Idempotency-Key` header; actual financial endpoints must persist and enforce the key before changing state.

## Identity

- `GET /api/auth/session` returns the authenticated user and CSRF token or a logged-out response.
- `POST /api/auth/login` creates an OAuth authorization URL and single-use state nonce when Manus OAuth is configured.
- `GET /api/auth/callback?code=…&state=…` validates state, exchanges the authorization code, resolves the identity, and sets the application session.
- `POST /api/auth/logout` revokes the current app-issued session and clears the cookie.
- `POST /api/auth/totp/setup`, `/confirm`, and `/verify` manage admin authenticator enrollment and step-up verification.

## User account and activity

- `GET /api/accounts/summary` returns server-calculated balance, available funds, simulation allocation, and internal simulated P/L.
- `GET /api/accounts/transactions` returns the user's journal history.
- `GET /api/wallet` returns enabled asset channels and explicit integration status.
- `GET /api/deposits` returns the authenticated user's deposit records. `POST /api/deposits` currently returns `503 deposit_provider_unavailable` and does not create or credit a deposit.
- `GET /api/passkeys/status` and `POST /api/passkeys/activate` inspect or activate a valid administrator-issued key.
- `GET` and `PUT /api/trading/config` read or validate a bot configuration. `POST /api/trading/start`, `/pause`, `/resume`, `/stop`, and `/emergency-stop` control only internal simulation.
- `GET /api/trading/monitor`, `/history`, and `/events` return simulation monitoring data; `/api/trading/stream` provides authenticated server-sent events.
- `GET /api/analytics/performance` returns internally calculated simulated results.
- `GET /api/withdrawals` returns own request history. `POST /api/withdrawals` validates amount syntax, asset/network/address syntax, and idempotency-key presence, then returns `503 payout_provider_unavailable` without recording a request. Account-balance and weekly/pending-request eligibility are not implemented in this disabled flow; they must be enforced before submissions are enabled.
- `GET /api/notifications` returns the user's notifications.

## Administrator API

Every `/api/admin/*` operation requires an administrator role and an active TOTP step-up session. Mutations also require CSRF validation and are written to audit records.

Read endpoints cover overview, users (`/users/:id` for detail), deposits, fee policy, passkeys, bots, withdrawals, payout reserves, audit logs, and security status. `POST /api/admin/fees` updates the integer-cent fee policy. `POST /api/admin/passkeys` generates a key and returns the plaintext once; `POST /api/admin/passkeys/:id/revoke` revokes an active key. Withdrawal rejection requires a reason and is audited. Approval always fails closed until a verified reserve, conversion service, custody integration, and payout adapter are available.

`GET /_app/health` is unauthenticated for hosting health checks. `GET /api/health` identifies simulation mode and warns that the local database is not durable production storage.
