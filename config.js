// Research Hub configuration — the ONE place to change the port or data folder.
// Environment variables RH_PORT / RH_DATA_DIR override these defaults
// (handy for `npm run dev`, which uses a separate dev-data folder).
import os from 'node:os';
import path from 'node:path';

const DEFAULT_PORT = 4321;
const DEFAULT_DATA_DIR = '~/ResearchHub/data';

function expandHome(p) {
  return p === '~' || p.startsWith('~/') || p.startsWith('~\\') ? path.join(os.homedir(), p.slice(1)) : p;
}

export const PORT = Number(process.env.RH_PORT) || DEFAULT_PORT;
export const HOST = '127.0.0.1'; // never reachable from the network
export const DATA_DIR = path.resolve(expandHome(process.env.RH_DATA_DIR || DEFAULT_DATA_DIR));
