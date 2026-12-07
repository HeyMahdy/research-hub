// Windows only: keeps the server running (Task Scheduler cannot restart a crashed process by itself).
// macOS (launchd KeepAlive) and Linux (systemd Restart=always) don't need this.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { paths, ensureDirs } from './paths.js';

ensureDirs();
const server = path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.js');
const logFile = path.join(paths.logs, 'service.log');
fs.writeFileSync(path.join(paths.data, 'supervisor.pid'), String(process.pid));

let child, delay = 2000, stopping = false;
function start() {
  const started = Date.now();
  const out = fs.openSync(logFile, 'a');
  child = spawn(process.execPath, [server], { stdio: ['ignore', out, out], windowsHide: true, env: process.env });
  child.on('exit', code => {
    fs.closeSync(out);
    if (stopping) return;
    delay = Date.now() - started > 60000 ? 2000 : Math.min(delay * 2, 60000); // back off if it keeps crashing
    fs.appendFileSync(logFile, `[supervisor] server exited (${code}); restarting in ${delay / 1000}s\n`);
    setTimeout(start, delay);
  });
}
const stop = () => { stopping = true; child?.kill(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
start();
