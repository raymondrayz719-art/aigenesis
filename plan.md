# AI Genesis Pro — Implementation Plan

## Approved scope

Build a test-mode full-stack financial application using React, JavaScript, Node.js, Express, and `better-sqlite3`, with a responsive user/admin interface and backend-owned state. No real custody, deposits, exchange orders, or payouts will be claimed or enabled without genuine external integrations. All trading performance in this build is explicitly internal simulation, not exchange execution or cryptocurrency held for a user.

## Architecture and implementation

- **Web client:** React + Vite, reusable components and route-level screens; all browser requests use relative `/api/...` paths for Preview proxy compatibility. Server-sent events (SSE) provide live event monitoring.
- **Application server:** Express serves the API and, in production, the built client. Domain modules handle identity/authorization, ledger/accounts, deposits/fees, passkeys, simulated trading, withdrawals/payout controls, notifications, and audit events. Validation, role checks, idempotency, and financial constraints are enforced on the server.
- **Persistence:** `better-sqlite3` with versioned SQL migrations, foreign keys, indexed UUID identifiers, and SQLite transactions. Monetary amounts use integer base units; the default platform fee is 400 USD cents and is configurable. Financial changes are represented by journal entries rather than client-side balance edits.
- **Authentication:** Use Manus OAuth as the identity provider (the Webdev default when no provider is specified), then resolve identity to application user/admin roles. Preserve Preview's `webdev_app_session` compatibility, validate Preview JWTs per platform requirements, and fail closed if required OAuth/session configuration is absent. Admin role provisioning uses explicit server-side configuration; no public self-promotion. Administrator TOTP is part of the security workflow.
- **Deposit/payout boundary:** Deposit instructions remain unavailable until an actual address and blockchain verification provider are configured; no pending/unconfirmed transaction is described as verified or credited. Withdrawal requests are reviewable, but approval/processing must check a separately recorded actual reserve and real payout integration; real payout sending is disabled in this project. Unconfigured provider surfaces report that status explicitly.
- **Internal trading:** A persistent server-side worker simulates market ticks and strategy decisions while the server runs. Its sample feed, positions, P/L, and events are visibly marked **SIMULATED** and not represented as exchange orders, real profit, or owned crypto. Backend risk limits constrain allocations; simulation results are journaled and recoverable from SQLite.
- **Quality and handoff:** Automated tests cover core domain rules and negative/idempotency cases. Include `.env.example`, migrations, architecture/API notes, deployment notes, and a status log. No credentials are committed.

## Key limitations and safe defaults

`better-sqlite3` is the requested database and will be used for development/test mode. The Webdev production container has an ephemeral filesystem; a SQLite file on that filesystem is not durable across replacement and is not shared across instances. Therefore the application must not be advertised as production-ready for real customer funds. Before a live financial launch, move to a durable transactional database or provide a verified persistent volume, and independently review custody, legal, security, reconciliation, and payout controls.

No blockchain provider, wallet custody integration, email delivery, or actual payout API is configured. The system must not fabricate verification, balances, market observations, or payouts. Market values in the initial build are generated test data and labelled as such.

## Project structure

```text
src/client/               React routes, page components, browser API helper, styles
src/server/               Express API, OAuth/session/MFA, SQLite, ledger, passkeys,
                          simulation worker, admin/audit routes, validation, HTTP helpers
migrations/               numbered SQLite schema and forward-only risk-control migrations
public/                    route manifest and custom AG mark served by Vite/production build
tests/                     Vitest domain and authenticated API/security boundaries
docs/                       architecture, API, deployment and backup/recovery notes
```

## Design

**Alternative styles (tail-probability sample):** Institutional account terminal (0.08); archival ledger room (0.06); pared-back exchange console (0.04). **Chosen:** institutional account terminal, consistent with the supplied dark-charcoal and metallic-gold direction.

- **Design movement:** restrained institutional fintech terminal, emphasizing statements, control surfaces, and durable records rather than a promotional trading aesthetic.
- **Core principles:** precise financial language; obvious simulated/unconfigured states; legible hierarchy; visible provenance for every sensitive action.
- **Color philosophy:** near-black and charcoal establish focus, warm white and muted gray carry dense information, and a single metallic-gold accent marks active navigation and primary controls without implying gains.
- **Layout paradigm:** persistent left rail with a wide, asymmetric account workspace; ledger tables and activity feed take precedence over centered card grids.
- **Signature elements:** a compact AG ledger-mark; fine gold rule for selected/active states; mono-spaced timestamps, amounts, and event references.
- **Interaction philosophy:** deliberate, reversible controls; destructive/financial actions show clear impact and server response; risk and simulation labels remain in view.
- **Animation:** restrained 140–180 ms opacity/position transitions; no animated profit counters, flashing, gradient, or motion that can imply a market signal.
- **Typography:** system sans/Inter-style fallbacks for headings and body; a system monospace stack for balances, references, and timestamps; amounts use tabular numerals.
- **Brand essence:** a transparent account-and-simulation workspace for users who need auditable controls; precise, sober, accountable.
- **Brand voice:** headlines state the account state, not a promise. Examples: “Account activity” and “Simulation only — no exchange orders are placed.”
- **Wordmark/logo:** custom AG monogram inside a thin open-corner ledger frame, paired with the AI Genesis Pro wordmark.
- **Signature brand color:** muted metallic gold (#C6A35B), reserved for focus and actions.

## Delivery workflow

Implement the approved scope in incremental modules: project/toolchain and schema; OAuth identity/session and roles; ledger/deposit and fee rules; passkeys; simulated bot/risk/event stream; withdrawal review and disabled payout adapter; interface and admin operations; documentation and automated checks. Keep `TODO.md` and `PROJECT_STATUS.md` synchronized with evidence and unresolved integrations. Configure the Webdev runtime and project diagnostics before the first application-code batch, then declare the actual development command and verify the route manifest and health endpoint.
