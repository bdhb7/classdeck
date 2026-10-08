ALTER TABLE users ADD COLUMN avatar_hash TEXT;
ALTER TABLE users ADD COLUMN avatar_type TEXT;

-- One-time tokens sent by link: invitations to join, and password (re)set links.
-- Only a SHA-256 of the token is stored; the link itself is shown/emailed once.
CREATE TABLE auth_tokens (
  token_hash TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('invite', 'reset')),
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,  -- reset: whose password
  email      TEXT COLLATE NOCASE,                         -- invite: optional, locks the invitation to this address
  role       TEXT CHECK (role IN ('admin', 'teacher')),   -- invite: role of the new account
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);
CREATE INDEX auth_tokens_kind ON auth_tokens(kind, created_at);
