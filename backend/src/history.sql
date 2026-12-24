PRAGMA busy_timeout=3000;
PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY, source TEXT, number INTEGER, subject TEXT,
  mailbox TEXT, label TEXT, customer TEXT, stamp INTEGER,
  original TEXT, local TEXT, seen TEXT);
CREATE INDEX IF NOT EXISTS recent ON cases(stamp DESC);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, parent TEXT REFERENCES cases(id), kind TEXT,
  sender TEXT, stamp INTEGER, text TEXT, mid TEXT, seen TEXT);
CREATE INDEX IF NOT EXISTS thread ON messages(parent, stamp);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, parent TEXT REFERENCES messages(id),
  name TEXT, size INTEGER, data BLOB, seen TEXT);
CREATE INDEX IF NOT EXISTS file_group ON files(parent);
CREATE TABLE IF NOT EXISTS imports (
  source TEXT PRIMARY KEY, stamp INTEGER, missing INTEGER);
