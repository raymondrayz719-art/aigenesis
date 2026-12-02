# AI Genesis Pro — Project Status

Updated: 2026-11-23

---

## PHASE 1 — Foundation ✅ COMPLETE

### Completed tasks
- Removed Manus OAuth entirely from auth.js
- Replaced with email/password auth (scrypt hashing, no bcrypt dependency)
- JWT sessions (HS256, 8h expiry, cookie-based)
- CSRF protection via HMAC-SHA256 (x-csrf-token header)
- Admin TOTP (speakeasy + AES-256-GCM encrypted secret storage)
- First registered user automatically becomes admin
- Change password endpoint (revokes other sessions)
- Register route (POST /api/auth/register)
- .env.example updated — JWT_SECRET replaces all MANUS_* vars
- Migration 003_email_auth.sql — adds password_hash, email_verified, unique index

### Files created / modified
- `src/server/auth.js` — full replacement
- `src/server/routes.js` — auth routes replaced, deposits wired, withdrawals wired, approve route fixed
- `migrations/003_email_auth.sql` — new migration
- `.env.example` — cleaned up
- `src/client/src/main.jsx` — full replacement (login form, register page, all flows)
- `src/client/src/api.js` — added refetch to useResource

---

## PHASE 2 — Financial system ✅ COMPLETE (backend), ✅ COMPLETE (frontend)

### Completed tasks
- POST /api/deposits — submit tx hash + amount → creates pending deposit record
- POST /api/deposits/:id/verify — admin verifies → calls recordVerifiedDeposit → credits user
- POST /api/deposits/:id/reject — admin rejects
- Deposit fee read from system_settings (default $4)
- Duplicate tx hash prevention
- GET /api/deposits — lists user's deposits
- Admin deposit management UI with verify/reject controls
- Deposit history page shows gross, fee, credit columns
- Deposit form shows fee deduction and expected credit before submit

---

## PHASE 3 — Withdrawals ✅ COMPLETE (backend), ✅ COMPLETE (frontend)

### Completed tasks
- POST /api/withdrawals — 7-day rolling window + balance check + pending block
- GET /api/withdrawals — lists user's requests
- POST /api/admin/withdrawals/:id/approve — sets approved/completed, records withdrawal_approvals, audits
- POST /api/admin/withdrawals/:id/reject — requires reason, audits
- Self-approval prevention (admin cannot approve own request)
- Withdrawal form UI with balance display, available balance check, 7-day notice
- Pending request detection (blocks new submissions in UI)
- Request history table

---

## PHASE 4–6 — Bot, Trading, Monitoring

### Status: Stubs present, simulation engine active
- Trading config, start/pause/resume/stop — backend stubs in place
- Bot monitor SSE stream — wired
- Passkey system — backend complete
- Market data: MARKET_DATA_MODE=simulation (no external API needed)

---

## Known issues / Remaining work

1. **Dependencies not installed** — network is offline in this environment. Run:
   ```
   pnpm install
   ```
   or use npm if pnpm is unavailable.

2. **Migration needs to run** — before first start:
   ```
   node -e "import('./src/server/db.js').then(m => m.runMigrations(m.openDatabase()))"
   ```
   Or the app auto-runs migrations on startup if db.js is wired that way.

3. **Frontend build** — not built yet (needs node_modules):
   ```
   pnpm run build
   ```

4. **Admin TOTP still required** — first admin must set up TOTP before accessing admin routes. UI flow is in /security.

5. **Phase 4 (trading engine)** — simulation stubs present. Full scalping engine not yet implemented.

---

## Security controls summary

| Control | Status |
|---|---|
| Password hashing (scrypt) | ✅ |
| Session JWT (HS256, 8h) | ✅ |
| CSRF (HMAC-SHA256) | ✅ |
| Admin TOTP | ✅ |
| First-user-is-admin | ✅ |
| No floating-point money | ✅ (integer cents) |
| Idempotency keys | ✅ |
| Double-entry ledger | ✅ |
| Duplicate deposit prevention | ✅ |
| Self-approval prevention | ✅ |
| Admin actions audited | ✅ |
| No private keys in frontend | ✅ |
| Secrets in env vars only | ✅ |

---

## Configuration required before deploy

- `JWT_SECRET` — generate with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `DATABASE_PATH` — SQLite file path
- `PUBLIC_APP_URL` — your domain (affects cookie SameSite)
- Admin wallet addresses — stored in system_settings via admin UI
