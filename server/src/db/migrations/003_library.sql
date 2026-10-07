-- Folders: at most two levels (a root folder and its subfolders), enforced in code.
CREATE TABLE folders (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id  TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX folders_owner ON folders(owner_id, parent_id);

ALTER TABLE lessons ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
CREATE INDEX lessons_folder ON lessons(folder_id);

CREATE TABLE lesson_levels (
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  level     TEXT NOT NULL,
  PRIMARY KEY (lesson_id, level)
);
CREATE INDEX lesson_levels_level ON lesson_levels(level);

CREATE TABLE lesson_skills (
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  skill     TEXT NOT NULL,
  PRIMARY KEY (lesson_id, skill)
);
CREATE INDEX lesson_skills_skill ON lesson_skills(skill);

CREATE TABLE lesson_tags (
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  tag       TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (lesson_id, tag)
);
CREATE INDEX lesson_tags_tag ON lesson_tags(tag);

-- Per user (not per lesson) so it keeps working once lessons are shared.
CREATE TABLE lesson_favorites (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id  TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);

-- Full-text index over title, description and tags. remove_diacritics lets "tieng viet" find "tiếng Việt".
CREATE VIRTUAL TABLE lessons_fts USING fts5(
  lesson_id UNINDEXED,
  title,
  description,
  tags,
  tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO lessons_fts (lesson_id, title, description, tags) SELECT id, title, description, '' FROM lessons;
