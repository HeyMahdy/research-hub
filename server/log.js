// Tiny logger: writes to <data>/logs/server.log (rotated at 5 MB) and to stdout.
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './paths.js';

const MAX = 5 * 1024 * 1024;
let file;

function rotate() {
  try {
    if (fs.statSync(file).size > MAX) fs.renameSync(file, file + '.1');
  } catch { /* no file yet */ }
}

export function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(a => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
  process.stdout.write(line);
  if (!file) { file = path.join(paths.logs, 'server.log'); rotate(); }
  try { fs.appendFileSync(file, line); } catch { /* ignore */ }
}
setInterval(() => file && rotate(), 60 * 60 * 1000).unref();
