PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS permissions (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_name TEXT NOT NULL REFERENCES roles(name),
  permission_name TEXT NOT NULL REFERENCES permissions(name),
  PRIMARY KEY (role_name, permission_name)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  open_id TEXT NOT NULL UNIQUE,
  email TEXT,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'user' REFERENCES roles(name),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1)),
  totp_secret_ciphertext TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role_created ON users(role, created_at);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions(user_id, expires_at);
CREATE TABLE IF NOT EXISTS user_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  verification_type TEXT NOT NULL,
  status TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  decimals INTEGER NOT NULL CHECK (decimals BETWEEN 0 AND 18),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS networks (
  id TEXT PRIMARY KEY,
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  name TEXT NOT NULL,
  chain_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  UNIQUE(asset_symbol, name)
);
CREATE TABLE IF NOT EXISTS deposit_addresses (
  id TEXT PRIMARY KEY,
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  network_id TEXT NOT NULL REFERENCES networks(id),
  address TEXT NOT NULL,
  provider_reference TEXT,
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deposits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  network_id TEXT NOT NULL REFERENCES networks(id),
  tx_hash TEXT,
  gross_minor INTEGER NOT NULL CHECK (gross_minor > 0),
  fee_minor INTEGER NOT NULL CHECK (fee_minor >= 0),
  credit_minor INTEGER NOT NULL CHECK (credit_minor >= 0),
  confirmations INTEGER NOT NULL DEFAULT 0 CHECK (confirmations >= 0),
  required_confirmations INTEGER NOT NULL DEFAULT 1 CHECK (required_confirmations > 0),
  status TEXT NOT NULL CHECK (status IN ('pending','confirming','credited','failed')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, idempotency_key),
  UNIQUE(network_id, tx_hash)
);
CREATE INDEX IF NOT EXISTS idx_deposits_user_created ON deposits(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_status_created ON deposits(status, created_at);
CREATE TABLE IF NOT EXISTS deposit_confirmations (
  id TEXT PRIMARY KEY,
  deposit_id TEXT NOT NULL REFERENCES deposits(id),
  confirmation_count INTEGER NOT NULL CHECK (confirmation_count >= 0),
  provider_reference TEXT NOT NULL,
  observed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deposit_allocations (
  id TEXT PRIMARY KEY,
  deposit_id TEXT NOT NULL REFERENCES deposits(id),
  allocation_type TEXT NOT NULL CHECK (allocation_type IN ('main','fee')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  created_at TEXT NOT NULL,
  UNIQUE(deposit_id, allocation_type)
);

CREATE TABLE IF NOT EXISTS financial_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  account_type TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL,
  UNIQUE(user_id, account_type, currency)
);
CREATE TABLE IF NOT EXISTS account_transactions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  source_type TEXT NOT NULL,
  source_id TEXT,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS financial_ledger (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES account_transactions(id),
  account_id TEXT NOT NULL REFERENCES financial_accounts(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor != 0),
  memo TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_account_created ON financial_ledger(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_transaction ON financial_ledger(transaction_id);
CREATE TABLE IF NOT EXISTS fee_transactions (
  id TEXT PRIMARY KEY,
  deposit_id TEXT NOT NULL UNIQUE REFERENCES deposits(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  status TEXT NOT NULL CHECK (status IN ('recorded','settled','failed')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payout_reserves (
  id TEXT PRIMARY KEY,
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  network_id TEXT NOT NULL REFERENCES networks(id),
  confirmed_units INTEGER NOT NULL CHECK (confirmed_units >= 0),
  reserved_units INTEGER NOT NULL DEFAULT 0 CHECK (reserved_units >= 0),
  provider_reference TEXT NOT NULL,
  reconciled_at TEXT NOT NULL,
  UNIQUE(asset_symbol, network_id, provider_reference)
);
CREATE TABLE IF NOT EXISTS wallet_reconciliations (
  id TEXT PRIMARY KEY,
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  network_id TEXT NOT NULL REFERENCES networks(id),
  observed_units INTEGER NOT NULL CHECK (observed_units >= 0),
  ledger_units INTEGER NOT NULL CHECK (ledger_units >= 0),
  difference_units INTEGER NOT NULL,
  provider_reference TEXT NOT NULL,
  reconciled_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_passkeys (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  key_salt TEXT NOT NULL,
  assigned_user_id TEXT REFERENCES users(id),
  expires_at TEXT,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','expired','exhausted')),
  issued_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bot_activations (
  id TEXT PRIMARY KEY,
  passkey_id TEXT NOT NULL REFERENCES bot_passkeys(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  activated_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_activations_user ON bot_activations(user_id, activated_at DESC);
CREATE TABLE IF NOT EXISTS bot_configurations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  pair TEXT NOT NULL DEFAULT 'BTC/USD',
  timeframe TEXT NOT NULL DEFAULT '1m',
  duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 1 AND 1440),
  risk_bps INTEGER NOT NULL DEFAULT 100 CHECK (risk_bps BETWEEN 1 AND 10000),
  stop_loss_bps INTEGER NOT NULL DEFAULT 100 CHECK (stop_loss_bps BETWEEN 1 AND 10000),
  take_profit_bps INTEGER NOT NULL DEFAULT 200 CHECK (take_profit_bps BETWEEN 1 AND 10000),
  max_open_positions INTEGER NOT NULL DEFAULT 1 CHECK (max_open_positions BETWEEN 1 AND 10),
  daily_loss_limit_cents INTEGER NOT NULL DEFAULT 0 CHECK (daily_loss_limit_cents >= 0),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bot_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  configuration_id TEXT NOT NULL REFERENCES bot_configurations(id),
  state TEXT NOT NULL CHECK (state IN ('active','paused','stopped','error','expired')),
  started_at TEXT NOT NULL,
  stopped_at TEXT,
  allocated_cents INTEGER NOT NULL CHECK (allocated_cents >= 0),
  last_tick_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bot_sessions_user_state ON bot_sessions(user_id, state);
CREATE TABLE IF NOT EXISTS trading_positions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES bot_sessions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  pair TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('long','short')),
  entry_price_micros INTEGER NOT NULL CHECK (entry_price_micros > 0),
  exit_price_micros INTEGER,
  allocation_cents INTEGER NOT NULL CHECK (allocation_cents >= 0),
  pnl_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opened_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_positions_user_status ON trading_positions(user_id, status, opened_at DESC);
CREATE TABLE IF NOT EXISTS trading_orders (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES trading_positions(id),
  order_type TEXT NOT NULL,
  status TEXT NOT NULL,
  simulated_price_micros INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trading_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  session_id TEXT REFERENCES bot_sessions(id),
  event_type TEXT NOT NULL,
  detail TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trading_events_user_created ON trading_events(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS trading_results (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL UNIQUE REFERENCES trading_positions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  pnl_cents INTEGER NOT NULL,
  result_type TEXT NOT NULL CHECK (result_type IN ('profit','loss','flat')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  network_id TEXT NOT NULL REFERENCES networks(id),
  destination_address TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_review','approved','rejected','processing','completed','failed')),
  idempotency_key TEXT NOT NULL UNIQUE,
  reviewed_by TEXT REFERENCES users(id),
  rejection_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created ON withdrawal_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawal_requests(status, created_at);
CREATE TABLE IF NOT EXISTS withdrawal_approvals (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES withdrawal_requests(id),
  admin_user_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payout_transactions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE REFERENCES withdrawal_requests(id),
  asset_symbol TEXT NOT NULL REFERENCES assets(symbol),
  network_id TEXT NOT NULL REFERENCES networks(id),
  amount_units INTEGER NOT NULL CHECK (amount_units > 0),
  tx_hash TEXT,
  status TEXT NOT NULL CHECK (status IN ('processing','completed','failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payout_attempts (
  id TEXT PRIMARY KEY,
  payout_id TEXT NOT NULL REFERENCES payout_transactions(id),
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  provider_reference TEXT,
  status TEXT NOT NULL,
  error_code TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(payout_id, attempt_number)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_actions (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  actor_open_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  outcome TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON audit_logs(actor_user_id, created_at DESC);

INSERT OR IGNORE INTO roles(name, description) VALUES ('user','Standard account access'),('admin','Privileged operations access');
INSERT OR IGNORE INTO permissions(name, description) VALUES
 ('account:read','Read own account'),('account:write','Submit allowed account requests'),
 ('admin:read','Read administrative records'),('admin:write','Perform audited administrative operations'),
 ('finance:audit','Read finance/audit restricted records');
INSERT OR IGNORE INTO role_permissions(role_name, permission_name) VALUES
 ('user','account:read'),('user','account:write'),('admin','account:read'),('admin','account:write'),
 ('admin','admin:read'),('admin','admin:write'),('admin','finance:audit');
INSERT OR IGNORE INTO assets(symbol,name,decimals,enabled) VALUES
 ('BTC','Bitcoin',8,0),('ETH','Ethereum',18,0),('USDC','USD Coin',6,0);
INSERT OR IGNORE INTO networks(id,asset_symbol,name,chain_id,enabled) VALUES
 ('bitcoin-mainnet','BTC','Bitcoin','bitcoin',0),('ethereum-mainnet','ETH','Ethereum','1',0),
 ('ethereum-usdc','USDC','Ethereum','1',0),('polygon-usdc','USDC','Polygon','137',0);
INSERT OR IGNORE INTO system_settings(key,value,updated_at) VALUES
 ('deposit_fee_cents','400',strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 ('deposit_provider_enabled','false',strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 ('payout_provider_enabled','false',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
