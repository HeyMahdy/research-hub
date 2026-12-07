import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import AdmZip from 'adm-zip';
import { db, openDb, closeDb, removeDbFiles, isHubDatabase, setSetting } from './db.js';
import { paths } from './paths.js';
import { reindexAll } from './search.js';
import { log } from './log.js';

const KEEP_DAILY = 14;
const KEEP_SAFETY = 10;
const DAILY_RE = /^research-hub-\d{4}-\d{2}-\d{2}\.sqlite$/;
const SAFETY_RE = /^before-.*\.sqlite$/;

const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function prune(re, keep) {
  const files = fs.readdirSync(paths.backups).filter(f => re.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(paths.backups, f), { force: true });
}

/** Once a day: copy the database with SQLite's online backup API (safe while running). Keeps the last 14. */
export async function dailyBackup() {
  const file = path.join(paths.backups, `research-hub-${localDay()}.sqlite`);
  if (fs.existsSync(file)) return;
  await db.backup(file + '.part');
  fs.renameSync(file + '.part', file);
  prune(DAILY_RE, KEEP_DAILY);
  log('Daily backup written:', file);
}

/** A copy taken right before a restore / import / reset, so nothing is ever lost. */
export async function safetyBackup(reason) {
  const file = path.join(paths.backups, `before-${reason}-${stamp()}.sqlite`);
  await db.backup(file);
  prune(SAFETY_RE, KEEP_SAFETY);
  return file;
}

/** Streams a zip: research-hub.sqlite + images/ */
export async function exportZip(res) {
  const tmp = path.join(paths.tmp, `export-${Date.now()}.sqlite`);
  await db.backup(tmp);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="research-hub-backup-${localDay()}.zip"`);
  const zip = new ZipArchive({ zlib: { level: 6 } });
  zip.on('warning', e => log('zip warning', e));
  zip.on('error', e => { log('zip error', e); res.destroy(e); });
  res.on('close', () => fs.rmSync(tmp, { force: true }));
  zip.pipe(res);
  zip.file(tmp, { name: 'research-hub.sqlite' });
  zip.directory(paths.images, 'images');
  await zip.finalize();
}

const SAFE_IMAGE = /^[\w.-]+\.(png|jpe?g|webp|gif|avif)$/i;

/** Restores from an exported zip. Images are added (never deleted); the database is replaced. */
export async function restoreZip(zipFile) {
  let zip;
  try { zip = new AdmZip(zipFile); } catch { throw Object.assign(new Error('That file is not a zip.'), { status: 400 }); }
  const entries = zip.getEntries();
  const dbEntry = entries.find(e => e.entryName === 'research-hub.sqlite') || entries.find(e => !e.isDirectory && /^[^/]+\.sqlite$/.test(e.entryName));
  if (!dbEntry) throw Object.assign(new Error('No research-hub.sqlite found in the zip.'), { status: 400 });

  const tmpDb = path.join(paths.tmp, `restore-${Date.now()}.sqlite`);
  fs.writeFileSync(tmpDb, dbEntry.getData());
  if (!isHubDatabase(tmpDb)) { fs.rmSync(tmpDb, { force: true }); throw Object.assign(new Error('The database in that zip is not a Research Hub database.'), { status: 400 }); }

  const safety = await safetyBackup('restore');
  let images = 0;
  for (const e of entries) {
    const m = /^images\/([^/]+)$/.exec(e.entryName);
    if (!e.isDirectory && m && SAFE_IMAGE.test(m[1])) { fs.writeFileSync(path.join(paths.images, m[1]), e.getData()); images++; }
  }
  closeDb();
  removeDbFiles();
  fs.renameSync(tmpDb, paths.db);
  openDb();              // runs migrations, so older backups are upgraded
  setSetting('seeded', true);
  reindexAll();
  log(`Restored from zip (${images} images). Previous database saved as ${safety}`);
  return { images, safety: path.basename(safety) };
}
