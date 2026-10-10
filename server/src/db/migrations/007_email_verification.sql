-- Sign-up by invitation link was removed: drop any leftover invitations.
DELETE FROM auth_tokens WHERE kind = 'invite';
-- "Invite only" becomes "closed" (only administrators add accounts).
UPDATE settings SET value = 'closed' WHERE key = 'registration_mode' AND value = 'invite';

-- When the address was confirmed (code at sign-up, or a set-password link sent by email).
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;
-- Accounts that existed before this feature are treated as confirmed.
UPDATE users SET email_verified_at = created_at;

-- Sign-ups waiting for their 6-digit email code. The account is only created once the code is entered.
CREATE TABLE pending_signups (
  email         TEXT PRIMARY KEY COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  code_hash     TEXT NOT NULL,     -- HMAC of the code; the code itself is never stored
  attempts      INTEGER NOT NULL DEFAULT 0,
  code_expires_at INTEGER NOT NULL,
  last_sent_at  INTEGER NOT NULL,
  sends_window_start INTEGER NOT NULL,
  sends_in_window INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  ip            TEXT
);
