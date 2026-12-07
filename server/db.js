import fs from 'node:fs';
import Database from 'better-sqlite3';
import { paths, ensureDirs } from './paths.js';
import { MIGRATIONS } from './migrations.js';

// Live binding: modules that `import { db }` always see the current connection,
// even after a restore re-opens the file.
export let db = null;

export function openDb() {
  ensureDirs();
  db = new Database(paths.db);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

export function closeDb() {
  if (db) { db.close(); db = null; }
}

/** Check a SQLite file looks like a Research Hub database (used before restoring). */
export function isHubDatabase(file) {
  let d;
  try {
    d = new Database(file, { readonly: true, fileMustExist: true });
    const t = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('experiments','papers','concepts')").all();
    return t.length === 3;
  } catch { return false; } finally { d?.close(); }
}

function migrate(d) {
  const version = d.pragma('user_version', { simple: true });
  for (let i = version; i < MIGRATIONS.length; i++) {
    d.transaction(() => {
      d.exec(MIGRATIONS[i]);
      d.pragma(`user_version = ${i + 1}`);
    })();
  }
}

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

export function removeDbFiles() {
  for (const f of [paths.db, paths.db + '-wal', paths.db + '-shm']) fs.rmSync(f, { force: true });
}
