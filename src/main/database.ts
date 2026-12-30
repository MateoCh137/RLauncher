import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    salt BLOB NOT NULL,
    hash BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS remembered_session (
    slot INTEGER PRIMARY KEY CHECK (slot = 1),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS folders (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    PRIMARY KEY (user_id, path)
  );
  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    platform TEXT NOT NULL,
    format TEXT NOT NULL,
    title_id TEXT,
    title TEXT NOT NULL,
    version TEXT,
    disc_key TEXT NOT NULL,
    evidence TEXT NOT NULL,
    accent TEXT,
    cover TEXT,
    backdrop TEXT,
    preset TEXT NOT NULL DEFAULT 'auto',
    favorite INTEGER NOT NULL DEFAULT 0,
    play_seconds INTEGER NOT NULL DEFAULT 0,
    last_played_at INTEGER,
    UNIQUE (user_id, path)
  );
  CREATE TABLE IF NOT EXISTS download_folders (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    path TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS downloads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    catalog_id TEXT,
    folder TEXT NOT NULL,
    file_name TEXT,
    sha256 TEXT,
    validator TEXT,
    total_bytes INTEGER,
    state TEXT NOT NULL,
    error TEXT,
    game_id INTEGER REFERENCES games(id) ON DELETE SET NULL
  );
`

const MIGRATIONS = [
  'BEGIN; ALTER TABLE games ADD COLUMN installed INTEGER NOT NULL DEFAULT 0; PRAGMA user_version = 1; COMMIT;',
]

function migrate(db: DatabaseSync): void {
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  for (const migration of MIGRATIONS.slice(version)) db.exec(migration)
}

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.exec(SCHEMA)
  migrate(db)
  return db
}
