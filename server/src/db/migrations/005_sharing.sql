-- Sharing a lesson with specific users.
CREATE TABLE lesson_shares (
  lesson_id  TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK (permission IN ('view', 'edit')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (lesson_id, user_id)
);
CREATE INDEX lesson_shares_user ON lesson_shares(user_id);

-- Public, present-only links (no sign-in). One active link per lesson or plan; turning it off deletes the row.
CREATE TABLE share_links (
  token       TEXT PRIMARY KEY,
  lesson_id   TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  playlist_id TEXT REFERENCES playlists(id) ON DELETE CASCADE,
  created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER,
  CHECK ((lesson_id IS NULL) <> (playlist_id IS NULL))
);
CREATE UNIQUE INDEX share_links_lesson ON share_links(lesson_id) WHERE lesson_id IS NOT NULL;
CREATE UNIQUE INDEX share_links_playlist ON share_links(playlist_id) WHERE playlist_id IS NOT NULL;

-- School library: lessons the owner published for every teacher to view and copy.
ALTER TABLE lessons ADD COLUMN school_shared_at INTEGER;
CREATE INDEX lessons_school ON lessons(school_shared_at) WHERE school_shared_at IS NOT NULL;

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at    INTEGER
);
CREATE INDEX notifications_user ON notifications(user_id, created_at);
