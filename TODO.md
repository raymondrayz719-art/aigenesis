# AI Genesis Pro — Outcome Checklist

Criteria below retain the requested behavior while applying the approved test-mode boundary. Mark an outcome complete only when its behavior is implemented and supported by checks or other direct evidence.

## Identity, roles, and account security — In progress; OAuth provider readiness and non-loopback callback origin pass API and public Preview checks; authenticated account sign-in remains unverified
- Implement user authentication and administrator authentication using the approved identity provider; resolve application users and permissions on the backend. Every sensitive endpoint enforces authorization server-side.
- Provide user-facing login, registration/identity onboarding, account settings, and security settings. Do not invent email verification or authentication success when provider data/configuration is unavailable.
- Implement role-based permissions, protected sessions, secure secret handling, rate limiting, input validation/sanitization, and CSRF protections where applicable.
- Require administrator two-factor authentication; do not allow public self-promotion to an administrative role.
- Securely generate passkeys, store hashes where appropriate, protect against reuse/unauthorized activation, and audit sensitive access and changes.

## Ledger, account balances, deposits, and fees — In progress; integer-cent ledger, $4 fee allocation, and forced atomic rollback checks pass; genuine receipt processing remains disabled
- Show current balance, available balance, trading allocation/amount allocated, account gains and losses, withdrawal requests, and account transaction history.
- Use a proper transactional ledger. Never modify financial balances through arbitrary frontend updates; never allow ordinary users to edit balances. Every account balance change has journal/ledger entries, UUID references, timestamps, constraints, and audit evidence.
- Use integer base units or appropriate fixed-precision decimal types; never use floating-point arithmetic for cryptocurrency accounting. Do not hardcode financial balances.
- Deposit flow accepts cryptocurrency, network, and amount; shows the deposit address and payment instructions and the fee before payment only when the receiving-wallet infrastructure is configured.
- Verify blockchain transaction, network, asset, amount, confirmations, and duplicate transaction prevention before credit. Every deposit has a unique transaction reference and is credited only once. Track pending, confirming, credited, and failed statuses; provide receipts and history.
- The configurable fixed platform fee defaults to $4. For a $54 received deposit, account allocation is $50 and fee allocation is $4. Record the $4 fee separately. Credit the $50 only after successful verification. If wallet infrastructure cannot automatically split, record main-wallet allocation and separate fee-wallet settlement.
- Keep the fee wallet inaccessible to ordinary administrators; transactions remain available to authorized finance/audit roles. Never put private wallet keys in frontend code.
- Never fabricate a successful blockchain verification, credit unverified deposits, or process duplicate blockchain deposits. If real providers/addresses are not configured, report deposits unavailable rather than showing a fake address or confirmation.

## Passkey issue and activation — In progress; domain/API logic is tested, authenticated administrator click-through remains unverified
- Administrators can generate and issue passkeys, bind them to users, configure expiration, revoke them, limit activation usage, and view activation history.
- Users can enter a passkey, activate the bot, view activation status and expiration, and access bot configuration only after valid activation.
- Reject expired, revoked, reused, unauthorized, or over-limit keys; record key management and activation events.

## Bot configuration and internal simulation — In progress; tests cover risk-bounded exit P/L, timeframe mapping, expired-session recovery, drawdown stop, and worker-failure allocation reconciliation; production durability/recovery remains out of scope
- After activation, provide current account balance; trading amount; currency pair; timeframe; duration; risk per trade; stop loss; take profit; maximum open positions; daily loss limit; and Start, Pause, Resume, and Stop controls.
- Enforce allocation <= available account balance on the backend, plus position sizing, per-trade risk, stop-loss/take-profit, maximum daily loss, maximum drawdown, and maximum open positions.
- Bot states include inactive, active, paused, stopped, error, and expired. START begins market-data processing and eligible decisions; PAUSE prevents new entries but monitors existing positions under configured rules; RESUME restores normal operation; STOP prevents new entries and applies the configured policy to existing positions; EMERGENCY STOP immediately disables new decisions.
- Build a modular initial Scalping strategy and support configured cryptocurrency markets (up to the top 10 configured markets), multiple pairs and timeframes, entry/exit calculations, position sizing, and risk controls.
- The engine does not place real orders on external exchanges. Label all market feed, calculations, positions, profits and losses as internal simulation; never claim verified exchange executions or cryptocurrency already earned/held in a user's wallet. Clearly explain performance calculation and how real withdrawals would be funded.
- The worker operates independently of a user's browser being open. Record trading calculations with event records and preserve operational state sufficiently to recover or report interruption.

## Monitoring, analytics, and trading records — In progress; authenticated event streams and simulated performance records are implemented
- Display account balance, available balance, allocated amount, current profit/loss, total/winning/losing positions, win rate, session duration, and bot status.
- Live execution events show timestamp and relevant account/session reference, including market data received, condition detected, entry satisfied, internal position opened/updated/closed, stop-loss/take-profit reached, account balance updated, pause/resume/stop, and risk limit reached.
- Provide Account Performance, Trading History, Open Positions, Closed Positions, and clear notifications. Use WebSockets or another reliable realtime mechanism.
- Present calculations as account performance only, not external exchange executions.

## Withdrawals, reserve controls, and payouts — Intentionally fail-closed in this test-mode build; user submission, approval, and real payout stay disabled
- Users can request withdrawals using displayed balance subject to disclosed payout rules and actual available payout funds. Enforce one request per user per rolling seven days; a pending request blocks another request; display the next eligible withdrawal date.
- Validate destination wallet address, cryptocurrency, network, requested amount, eligibility, idempotency, and actual available payout reserve. Prevent duplicate requests and payouts.
- Track user balances separately from actual cryptocurrency held, available payout reserves, pending payout reservations, completed payouts, and failed payouts. Never send a payout exceeding actual available funds.
- Workflow: user submits; request is recorded for admin review; admin approves/rejects; approved requests enter payout processing; blockchain transaction is monitored; request becomes completed only after confirmed payment. Statuses: pending review, approved, rejected, processing, completed, failed.
- Administrators review requests and user account history, approve/reject with reasons, inspect payout status/transaction hashes, and review failed transactions. An administrator cannot approve their own withdrawal. Overrides must be authorized and audited.
- If the payout wallet lacks funds, prevent payout and explain why. Do not describe internally calculated gains as crypto already earned or held. In this project, real payout sending stays disabled until custody, reserve verification, credentials, and controls are configured; never fabricate a transaction hash or successful payout.
- Rejected requests follow a documented reservation-release policy; failed payouts enter recovery handling; completed payouts have blockchain transaction hashes; daily reconciliation compares actual assets with recorded obligations.

## Administration, operations, and audit — In progress; core protected review surfaces exist, full finance/reconciliation workflows are not configured
- Provide protected admin overview, user/deposit/wallet/fee/passkey/bot/trading/withdrawal/payout-reserve/report/notification/role/audit/security workflows.
- Keep all administrative actions and sensitive financial events in append-only audit records; administrators cannot silently alter financial records.
- Provide wallet reconciliation and separate authorized finance/audit visibility for fee-wallet activity.

## Interface and API — In progress; responsive signed-out UI, route manifest, and API health are verified; authenticated page review remains
- Build a responsive professional dark fintech interface: near-black background, charcoal surfaces, metallic-gold accent, white/muted-gray text, clean typography, clear spacing, restrained borders, minimal decorative icons, no gradients, no generic AI-generated dashboard styling.
- User pages include login, registration, email verification/provider-identity status, dashboard, wallet, deposit, deposit history, bot activation, bot configuration, live monitor, analysis/performance, trading history, withdrawals, notifications, account settings, and security settings.
- Admin pages include admin login, overview, user management, deposit management, wallet management, fee configuration, passkey management, bot monitoring, trading configuration, withdrawal management, payout reserve monitoring, reports, notifications, administrator roles, audit logs, and security controls.
- Organize REST APIs by functional domain for auth, users, accounts, deposits, wallets, fees, passkeys, bot, trading, market, analytics, withdrawals, payouts, admin, and notifications. Apply authentication, role authorization, input validation, centralized errors, rate limiting, idempotency keys, and structured logging.

## Quality, documentation, and deployment — In progress; 24-test suite, production build, public Preview callback/health/route checks, and prior desktop/mobile signed-out captures pass; authenticated workflow review and checkpoint remain
- Automated tests cover registration/authentication and role authorization; deposit verification, fixed $4 allocation, idempotency and crediting; passkey activation/expiry/revocation; allocation limits and bot state transitions/results; seven-day withdrawal rule, duplicate prevention, approval/rejection, reserve and payout idempotency; blockchain confirmation and audit logging.
- Failure checks cover incorrect network, wrong amount, duplicate transaction hash, expired passkey, insufficient account balance/payout reserve, invalid wallet address, failed chain transaction, database interruption, and worker interruption.
- Deliver source, database schema/migrations, working auth, user/admin workflows, financial ledger, passkey management, internal bot engine, live monitoring, withdrawal management, and a payout adapter boundary; list integrations that need external credentials.
- Document environment variables, architecture, API, deployment, migrations, backup and recovery, known bugs, and remaining configuration. Keep `PROJECT_STATUS.md` updated after phases with completed tasks, changed files, tests executed, known bugs, remaining work, and configuration required.
- Use test mode. Keep real payouts disabled until custody, payout funding, legal obligations, security, and financial controls have been independently reviewed. Production must not rely on an ephemeral SQLite file; durable production storage or a database migration is required.
