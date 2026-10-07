-- Cover image: a blob (png/jpeg/webp). cover_custom = 1 when the teacher uploaded it,
-- 0 when it was captured automatically from cover_version_id.
ALTER TABLE lessons ADD COLUMN cover_hash TEXT;
ALTER TABLE lessons ADD COLUMN cover_type TEXT;
ALTER TABLE lessons ADD COLUMN cover_custom INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lessons ADD COLUMN cover_version_id TEXT;

-- Autosaved, not-yet-saved editor contents. draft_key is a lesson id, or 'new' for an unsaved lesson.
CREATE TABLE lesson_drafts (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  draft_key    TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',
  html         TEXT NOT NULL,
  display_mode TEXT NOT NULL DEFAULT 'responsive',
  base_version_id TEXT,
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, draft_key)
);
