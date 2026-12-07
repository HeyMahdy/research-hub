import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';

export const paths = {
  data: DATA_DIR,
  db: path.join(DATA_DIR, 'research-hub.sqlite'),
  images: path.join(DATA_DIR, 'images'),
  backups: path.join(DATA_DIR, 'backups'),
  logs: path.join(DATA_DIR, 'logs'),
  tmp: path.join(DATA_DIR, 'tmp'),
};

export function ensureDirs() {
  for (const k of ['data', 'images', 'backups', 'logs', 'tmp']) fs.mkdirSync(paths[k], { recursive: true });
}
