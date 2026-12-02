-- Migration 003: Email/password authentication
-- Replaces Manus OAuth with self-contained email+password auth

ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0,1));

-- Make email unique for email/password auth
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(email) WHERE email IS NOT NULL;

INSERT INTO schema_migrations(version, applied_at) VALUES(3, datetime('now'));
