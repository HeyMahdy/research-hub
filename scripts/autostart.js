#!/usr/bin/env node
// Start Research Hub automatically at login, in the background, restarting if it crashes.
//   npm run autostart:install | autostart:uninstall | autostart:status
// Linux: systemd user service · macOS: LaunchAgent · Windows: Task Scheduler (at logon, hidden)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PORT, DATA_DIR } from '../config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath; // absolute path, so it works without nvm/PATH at login
const SERVER = path.join(ROOT, 'server', 'index.js');
const LOGS = path.join(DATA_DIR, 'logs');
const NAME = 'research-hub';
const action = process.argv[2];

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });
const sh = (cmd, args) => { const r = run(cmd, args, { stdio: 'inherit' }); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`); };
// Pass through RH_DATA_DIR / RH_PORT only if the user set them when installing.
const extraEnv = Object.fromEntries(['RH_DATA_DIR', 'RH_PORT'].filter(k => process.env[k]).map(k => [k, k === 'RH_DATA_DIR' ? DATA_DIR : process.env[k]]));

async function health() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function waitHealthy(ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const h = await health(); if (h) return h; await new Promise(r => setTimeout(r, 500)); }
  return null;
}
function ensureBuilt() {
  if (fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) return;
  console.log('Frontend not built yet: running `npm run build`…');
  sh(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build']);
}

/* ---------------- Linux: systemd user service ---------------- */
const linux = {
  unitPath: path.join(os.homedir(), '.config', 'systemd', 'user', `${NAME}.service`),
  install() {
    const env = { NODE_ENV: 'production', ...extraEnv };
    const unit = `[Unit]
Description=Research Hub (local research notes on http://localhost:${PORT})

[Service]
Type=simple
WorkingDirectory=${ROOT}
ExecStart="${NODE}" "${SERVER}"
${Object.entries(env).map(([k, v]) => `Environment="${k}=${v}"`).join('\n')}
Restart=always
RestartSec=3
StandardOutput=append:${path.join(LOGS, 'service.log')}
StandardError=append:${path.join(LOGS, 'service.log')}

[Install]
WantedBy=default.target
`;
    fs.mkdirSync(path.dirname(this.unitPath), { recursive: true });
    fs.writeFileSync(this.unitPath, unit);
    sh('systemctl', ['--user', 'daemon-reload']);
    sh('systemctl', ['--user', 'enable', `${NAME}.service`]);
    sh('systemctl', ['--user', 'restart', `${NAME}.service`]);
    console.log(`Installed ${this.unitPath}`);
  },
  uninstall() {
    run('systemctl', ['--user', 'disable', '--now', `${NAME}.service`], { stdio: 'inherit' });
    fs.rmSync(this.unitPath, { force: true });
    run('systemctl', ['--user', 'daemon-reload']);
    console.log('Removed the systemd user service.');
  },
  status() {
    if (!fs.existsSync(this.unitPath)) return console.log('Autostart: not installed.');
    const enabled = run('systemctl', ['--user', 'is-enabled', `${NAME}.service`]).stdout.trim();
    const active = run('systemctl', ['--user', 'is-active', `${NAME}.service`]).stdout.trim();
    console.log(`Autostart: installed (${this.unitPath})\n  enabled at login: ${enabled}\n  running now:      ${active}`);
  },
};

/* ---------------- macOS: LaunchAgent ---------------- */
const LABEL = 'com.researchhub.server';
const mac = {
  plistPath: path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`),
  domain: () => `gui/${process.getuid()}`,
  install() {
    const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const env = { NODE_ENV: 'production', ...extraEnv };
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${x(NODE)}</string><string>${x(SERVER)}</string></array>
  <key>WorkingDirectory</key><string>${x(ROOT)}</string>
  <key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${x(v)}</string>`).join('')}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>${x(path.join(LOGS, 'service.log'))}</string>
  <key>StandardErrorPath</key><string>${x(path.join(LOGS, 'service.log'))}</string>
</dict>
</plist>
`;
    fs.mkdirSync(path.dirname(this.plistPath), { recursive: true });
    run('launchctl', ['bootout', `${this.domain()}/${LABEL}`]);
    fs.writeFileSync(this.plistPath, plist);
    sh('launchctl', ['bootstrap', this.domain(), this.plistPath]);
    console.log(`Installed ${this.plistPath}`);
  },
  uninstall() {
    run('launchctl', ['bootout', `${this.domain()}/${LABEL}`], { stdio: 'inherit' });
    fs.rmSync(this.plistPath, { force: true });
    console.log('Removed the LaunchAgent.');
  },
  status() {
    if (!fs.existsSync(this.plistPath)) return console.log('Autostart: not installed.');
    const r = run('launchctl', ['print', `${this.domain()}/${LABEL}`]);
    const state = /state = (\w+)/.exec(r.stdout || '')?.[1] || 'not loaded';
    console.log(`Autostart: installed (${this.plistPath})\n  launchd state: ${state}`);
  },
};

/* ---------------- Windows: Task Scheduler at logon, hidden ---------------- */
const TASK = 'ResearchHub';
const win = {
  dir: path.join(process.env.LOCALAPPDATA || os.homedir(), 'ResearchHub'),
  get vbs() { return path.join(this.dir, 'start-hidden.vbs'); },
  install() {
    fs.mkdirSync(this.dir, { recursive: true });
    const q = s => String(s).replace(/"/g, '""');
    // supervisor.js restarts the server if it crashes; wscript runs it with no window.
    const envLines = Object.entries({ NODE_ENV: 'production', ...extraEnv }).map(([k, v]) => `env("${k}") = "${q(v)}"`).join('\r\n');
    fs.writeFileSync(this.vbs, [
      'Set sh = CreateObject("WScript.Shell")',
      'Set env = sh.Environment("Process")',
      envLines,
      `sh.CurrentDirectory = "${q(ROOT)}"`,
      `sh.Run """${q(NODE)}"" ""${q(path.join(ROOT, 'server', 'supervisor.js'))}""", 0, False`,
      '',
    ].join('\r\n'));
    sh('schtasks', ['/Create', '/F', '/TN', TASK, '/SC', 'ONLOGON', '/RL', 'LIMITED', '/TR', `wscript.exe "${this.vbs}"`]);
    sh('schtasks', ['/Run', '/TN', TASK]);
    console.log(`Installed scheduled task "${TASK}"`);
  },
  uninstall() {
    run('schtasks', ['/End', '/TN', TASK]);
    run('schtasks', ['/Delete', '/F', '/TN', TASK], { stdio: 'inherit' });
    const pidFile = path.join(DATA_DIR, 'supervisor.pid');
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGTERM'); } catch { /* not running */ }
    fs.rmSync(pidFile, { force: true });
    fs.rmSync(this.dir, { recursive: true, force: true });
    console.log('Removed the scheduled task.');
  },
  status() {
    const r = run('schtasks', ['/Query', '/TN', TASK, '/FO', 'LIST']);
    if (r.status !== 0) return console.log('Autostart: not installed.');
    console.log('Autostart: installed (Task Scheduler, at logon, hidden)\n' + r.stdout.split('\n').filter(l => /Status|Next Run|Task To Run/i.test(l)).map(l => '  ' + l.trim()).join('\n'));
  },
};

const impl = { linux, darwin: mac, win32: win }[process.platform];
if (!impl) { console.error(`Autostart is not supported on ${process.platform}. Run \`npm start\` instead.`); process.exit(1); }

try {
  if (action === 'install') {
    ensureBuilt();
    fs.mkdirSync(LOGS, { recursive: true });
    impl.install();
    const h = await waitHealthy();
    console.log(h ? `\nResearch Hub is running: http://localhost:${PORT}\nData folder: ${h.dataDir}\nLogs: ${LOGS}` : `\nInstalled, but the server did not answer yet. Check the logs in ${LOGS}`);
  } else if (action === 'uninstall') {
    impl.uninstall();
  } else if (action === 'status') {
    impl.status();
    const h = await health();
    console.log(h ? `  server: answering on http://localhost:${PORT} (data: ${h.dataDir})` : `  server: NOT answering on http://localhost:${PORT}`);
    console.log(`  logs:   ${LOGS}`);
  } else {
    console.log('Usage: node scripts/autostart.js install | uninstall | status');
    process.exit(1);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
