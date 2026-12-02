ALTER TABLE bot_configurations ADD COLUMN max_drawdown_bps INTEGER NOT NULL DEFAULT 2000 CHECK (max_drawdown_bps BETWEEN 1 AND 10000);
ALTER TABLE bot_sessions ADD COLUMN peak_equity_cents INTEGER NOT NULL DEFAULT 0 CHECK (peak_equity_cents >= 0);
