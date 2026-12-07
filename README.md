# Research Hub

A personal, fully local research hub for mechanistic interpretability and AI safety notes: experiments, papers, findings, ideas and a concept map.

- Runs on **http://localhost:4321**, bound to `127.0.0.1` only, so nothing is reachable from the network.
- All data is in **one folder**, `~/ResearchHub/data` by default:

  ```
  ~/ResearchHub/data/
    research-hub.sqlite     ← all text and structure (SQLite, with FTS5 search)
    images/                 ← pasted / dropped images as real files
    backups/                ← automatic daily copies (last 14) + safety copies
    logs/                   ← server.log, service.log
  ```
- Works offline: fonts, KaTeX, highlight.js and everything else are bundled. Nothing loads from a CDN.

## Setup

Needs Node.js 20 or newer (LTS).

```bash
npm install
npm run build      # builds the frontend into dist/
npm start          # serves app + API on http://localhost:4321
```

Development (hot reload): `npm run dev`, then open http://localhost:5173.
Dev mode uses its own `./dev-data` folder and port 4322, so it never touches your real notes
and doesn't clash with the background service.

### Changing the port or the data folder

Edit `config.js` (`DEFAULT_PORT`, `DEFAULT_DATA_DIR`). That is the only place.
After changing either, run `npm run autostart:install` again.
(For one-off runs you can also set `RH_PORT` / `RH_DATA_DIR`.)

## Start automatically at login

```bash
npm run autostart:install     # set up + start now
npm run autostart:status      # is it installed, enabled and answering?
npm run autostart:uninstall   # remove it
```

What it sets up:

| OS | Mechanism | Restarts on crash |
|---|---|---|
| Linux | systemd **user** service `~/.config/systemd/user/research-hub.service` (starts when you log in) | `Restart=always` |
| macOS | LaunchAgent `~/Library/LaunchAgents/com.researchhub.server.plist` | `KeepAlive` |
| Windows | Task Scheduler task `ResearchHub`, "at logon", run hidden through `wscript` | `server/supervisor.js` |

The service runs the Node binary you installed it with, by absolute path. If you upgrade or switch Node
(for example with nvm), run `npm run autostart:install` again. Do the same, after `npm run build`, whenever you
update the app's code. Logs go to `<data>/logs/`.

On Linux, useful commands are `systemctl --user status research-hub` and `journalctl --user -u research-hub`.

## Backup and restore

- **Automatic:** once a day (on startup, and checked hourly while running) the database is copied into
  `data/backups/research-hub-YYYY-MM-DD.sqlite` using SQLite's online backup API, which is safe while the app runs.
  The last 14 are kept.
- **Manual, simplest:** copy the whole `~/ResearchHub/data` folder.
- **In the app:** *Backup / restore* in the sidebar:
  - **Download backup (.zip)**: the database plus the `images/` folder.
  - **Restore from a backup zip**: replaces the current data. Images in the zip are added to `images/`.
  - **Import from the prototype**: paste the JSON from the old `research-hub.html` *Backup / restore* page
    (or choose a saved `.json`). Inline images (`data.images`, referenced as `img:<id>`) become real files in `images/`.

  Restore, import and "Reset to sample data" all save a copy of the current database first, as
  `data/backups/before-…sqlite`.

### Restoring a daily backup by hand

```bash
npm run autostart:uninstall        # or stop the server
cp ~/ResearchHub/data/backups/research-hub-2026-12-07.sqlite ~/ResearchHub/data/research-hub.sqlite
rm -f ~/ResearchHub/data/research-hub.sqlite-wal ~/ResearchHub/data/research-hub.sqlite-shm
npm run autostart:install
```

## Using it

- **Ctrl/⌘ K** searches across experiments, papers, findings, ideas and notes.
- **Notes** is a single free-form Markdown scratchpad for dumping random text. It autosaves and is kept when you
  reset to sample data.
- Documents (experiments, papers, findings) autosave as you type. Click any section to edit it as Markdown;
  click outside to see it rendered. Paste, drop or "Insert image" adds pictures. `$…$` and `$$…$$` give maths,
  and `- [ ]` gives task lists that you can tick in read mode.
- Concept map controls:
  - Pan: drag empty space, Space+drag or middle-drag.
  - Zoom: scroll wheel or pinch.
  - Add a concept: double-click empty space.
  - Connect two concepts: drag the ○ handle onto another concept.
  - Select several: Shift+click, or Shift+drag a box.
  - Delete the selection: the Delete key, with a confirmation.

## Project layout

```
config.js            port + data folder (the one place to change them)
server/              Express + better-sqlite3
  index.js           startup, seeding, daily backup, static files
  api.js             REST API under /api
  db.js, migrations.js   connection + schema migrations (PRAGMA user_version)
  search.js          FTS5 index
  images.js          image uploads (sharp: max 2000px, PNG stays PNG)
  backup.js          daily backup, zip export/restore
  convert.js         prototype JSON import (also used for the sample data)
  supervisor.js      Windows-only restart loop
web/                 Vite + React + TypeScript frontend
scripts/autostart.js autostart install/uninstall/status
```

Schema changes go in `server/migrations.js` as a new entry at the end. They run automatically on startup,
so upgrading never loses data.
