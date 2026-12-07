// Research Hub server: one process, one port, bound to 127.0.0.1 only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PORT, HOST } from '../config.js';
import { paths } from './paths.js';
import { openDb, db, getSetting, setSetting } from './db.js';
import { api } from './api.js';
import { dailyBackup } from './backup.js';
import { importPrototype } from './convert.js';
import { SAMPLE } from './sample.js';
import { reindexAll } from './search.js';
import { log } from './log.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

process.on('uncaughtException', e => { log('Uncaught exception', e); process.exit(1); });
process.on('unhandledRejection', e => { log('Unhandled rejection', e); });

openDb();
log(`Research Hub starting. Data folder: ${paths.data}`);

// First run only: seed the prototype's sample content into an empty database.
const isEmpty = ['experiments', 'papers', 'findings', 'ideas', 'concepts'].every(t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n === 0);
if (!getSetting('seeded') && isEmpty) {
  await importPrototype(structuredClone(SAMPLE));
  log('Seeded sample data.');
}
setSetting('seeded', true);
if (db.prepare('SELECT COUNT(*) n FROM search_fts').get().n === 0) reindexAll();

// Daily backup: on startup, then re-checked every hour (the laptop may stay on for days).
const runBackup = () => dailyBackup().catch(e => log('Backup failed', e));
runBackup();
setInterval(runBackup, 60 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
// Only answer requests addressed to this machine (blocks DNS-rebinding from web pages).
app.use((req, res, next) => {
  const host = (req.headers.host || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return res.status(403).send('Forbidden');
  next();
});
app.use('/api', api);
app.use('/images', express.static(paths.images, { maxAge: '365d', immutable: true, index: false, fallthrough: false }));

if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST, { index: false, maxAge: '1h' }));
  app.get('/{*splat}', (req, res) => res.sendFile(path.join(DIST, 'index.html')));
} else {
  app.get('/', (req, res) => res.type('text').send('Research Hub API is running, but the frontend is not built. Run `npm run build` (or use `npm run dev`).'));
}

const server = app.listen(PORT, HOST, () => log(`Research Hub ready on http://localhost:${PORT}`));
server.on('error', e => {
  log(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use (is Research Hub already running?)` : 'Server error', e.code === 'EADDRINUSE' ? '' : e);
  process.exit(1);
});
const shutdown = () => { server.close(); try { db?.close(); } catch { /* */ } process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
