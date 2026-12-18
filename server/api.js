// JSON REST API under /api
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { db, getSetting, setSetting } from './db.js';
import { paths } from './paths.js';
import { reindex, unindex, ftsQuery } from './search.js';
import { saveImage } from './images.js';
import { exportZip, restoreZip, safetyBackup } from './backup.js';
import { importPrototype } from './convert.js';
import { SAMPLE } from './sample.js';
import { log } from './log.js';
import { cleanSections, newSections, sectionsOf, template } from './sections.js';

export const api = express.Router();
api.use(express.json({ limit: '300mb' })); // prototype backups carry images as data URLs

const fail = (status, message) => Object.assign(new Error(message), { status });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const intId = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw fail(400, 'Bad id'); return n; };

/* ---------- document types (experiment / paper / finding) ---------- */
const DOCS = {
  experiment: {
    table: 'experiments',
    fields: ['title', 'status', 'date', 'details_md', 'results_md'],
    enums: { status: ['planned', 'running', 'done', 'parked'] },
  },
  paper: {
    table: 'papers',
    fields: ['title', 'venue', 'year', 'status', 'tags', 'sections'],
    enums: { status: ['toread', 'reading', 'read'] },
  },
  finding: {
    table: 'findings',
    fields: ['title', 'body_md', 'experiment_id', 'tags', 'date'],
    enums: {},
  },
  note: {
    table: 'notes',
    fields: ['title', 'body_md'],
    enums: {},
  },
  concept_card: {
    table: 'concept_cards',
    fields: ['title', 'summary', 'category', 'body_md'],
    enums: {},
  },
};

function linksOf(type, id) {
  return db.prepare('SELECT id, url FROM links WHERE owner_type = ? AND owner_id = ? ORDER BY position, id').all(type, id);
}
function linkCount(type, id) {
  return db.prepare('SELECT COUNT(*) n FROM links WHERE owner_type = ? AND owner_id = ?').get(type, id).n;
}
function plainLine(md, skip = /^#/) {
  const line = String(md || '').split('\n').find(l => l.trim() && !skip.test(l)) || '';
  return line.replace(/^[\s>*#-]+/, '').replace(/^\[[ xX]\]\s*/, '').replace(/\*\*|`|\$/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
}
const mdToText = md => String(md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s*)?/gm, '').replace(/[#*`>$|]/g, '').replace(/\s+/g, ' ').trim();
const words = p => sectionsOf(p).map(s => s.body).join(' ').split(/\s+/).filter(Boolean).length;
// List preview: the first section that has something written in it.
const paperPreview = p => mdToText(sectionsOf(p).find(s => String(s.body || '').trim())?.body);

function nextExperimentCode() {
  const rows = db.prepare('SELECT code FROM experiments').all();
  const max = rows.reduce((m, r) => Math.max(m, Number(/(\d+)/.exec(r.code)?.[1] || 0)), 0);
  return 'EXP-' + String(max + 1).padStart(3, '0');
}

export function createExperiment(title) {
  const r = db.prepare('INSERT INTO experiments(code, title, status, date) VALUES (?, ?, ?, ?)').run(nextExperimentCode(), title, 'planned', today());
  const id = Number(r.lastInsertRowid);
  reindex('experiment', id);
  return id;
}

/* list rows */
function experimentRow(e) {
  return { id: e.id, code: e.code, title: e.title, status: e.status, date: e.date, links: linkCount('experiment', e.id), preview: plainLine(e.details_md).slice(0, 90) };
}
function findingRow(f) {
  return {
    id: f.id, title: f.title, date: f.date, tags: f.tags, experiment_id: f.experiment_id, experiment_code: f.experiment_code || null,
    preview: plainLine(f.body_md, /^(#|!\[|\|)/),
  };
}
function paperRow(p) {
  return { id: p.id, title: p.title, venue: p.venue, year: p.year, status: p.status, tags: p.tags, words: words(p), preview: paperPreview(p).slice(0, 400) };
}
const FINDING_SELECT = 'SELECT f.*, e.code AS experiment_code FROM findings f LEFT JOIN experiments e ON e.id = f.experiment_id';

api.get('/health', (req, res) => res.json({ ok: true, dataDir: paths.data }));

/* ---------- dashboard & settings ---------- */
api.get('/dashboard', (req, res) => {
  const n = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
  res.json({
    question: getSetting('question', ''),
    counts: { experiments: n('experiments'), findings: n('findings'), papers: n('papers'), papersRead: db.prepare("SELECT COUNT(*) n FROM papers WHERE status = 'read'").get().n, ideas: n('ideas') },
    experiments: db.prepare('SELECT * FROM experiments ORDER BY id DESC LIMIT 4').all().map(experimentRow),
    findings: db.prepare(`${FINDING_SELECT} ORDER BY f.id DESC LIMIT 3`).all().map(findingRow),
  });
});

const SETTING_KEYS = ['question', 'map_camera', 'paper_template'];
api.get('/settings/paper_template', (req, res) => res.json({ value: template() }));
api.get('/settings/:key', (req, res) => res.json({ value: getSetting(req.params.key) }));
api.put('/settings/:key', (req, res) => {
  if (!SETTING_KEYS.includes(req.params.key)) throw fail(400, 'Unknown setting');
  // Headings that new papers start with (no bodies).
  setSetting(req.params.key, req.params.key === 'paper_template' ? cleanSections(req.body.value, false) : req.body.value);
  res.json({ ok: true });
});

/* ---------- experiments ---------- */
api.get('/experiments', (req, res) => {
  res.json(db.prepare('SELECT * FROM experiments ORDER BY id DESC').all().map(experimentRow));
});
api.post('/experiments', (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title) throw fail(400, 'Title required');
  res.json({ id: createExperiment(title) });
});

/* ---------- papers (with FTS search + status filter) ---------- */
api.get('/papers', (req, res) => {
  const q = ftsQuery(req.query.q);
  const status = DOCS.paper.enums.status.includes(req.query.status) ? req.query.status : null;
  let sql = 'SELECT p.* FROM papers p', args = [];
  const where = [];
  if (q) { where.push("p.id IN (SELECT ref_id FROM search_fts WHERE search_fts MATCH ? AND kind = 'paper')"); args.push(q); }
  if (status) { where.push('p.status = ?'); args.push(status); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  res.json(db.prepare(sql + ' ORDER BY p.id DESC').all(...args).map(paperRow));
});
api.post('/papers', (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title) throw fail(400, 'Title required');
  const r = db.prepare('INSERT INTO papers(title, venue, year, sections) VALUES (?, ?, ?, ?)')
    .run(title, String(req.body.venue || '').trim(), String(req.body.year || '').trim(), JSON.stringify(newSections()));
  const id = Number(r.lastInsertRowid);
  reindex('paper', id);
  res.json({ id });
});

/* ---------- findings ---------- */
api.get('/findings', (req, res) => {
  res.json(db.prepare(`${FINDING_SELECT} ORDER BY f.id DESC`).all().map(findingRow));
});
api.post('/findings', (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title) throw fail(400, 'Claim required');
  const exp = req.body.experiment_id ? intId(req.body.experiment_id) : null;
  const r = db.prepare('INSERT INTO findings(title, experiment_id, tags, date) VALUES (?, ?, ?, ?)').run(title, exp, String(req.body.tags || '').trim(), today());
  const id = Number(r.lastInsertRowid);
  reindex('finding', id);
  res.json({ id });
});

/* ---------- concept cards (the Concepts page) ---------- */
api.get('/concept_cards', (req, res) => {
  res.json(db.prepare('SELECT * FROM concept_cards ORDER BY updated_at DESC, id DESC').all().map(c => ({
    id: c.id, title: c.title, summary: c.summary, category: c.category, created_at: c.created_at, updated_at: c.updated_at,
    preview: mdToText(c.body_md).slice(0, 240),
    words: String(c.body_md).split(/\s+/).filter(Boolean).length,
  })));
});
api.post('/concept_cards', (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title) throw fail(400, 'Name required');
  const r = db.prepare('INSERT INTO concept_cards(title, category) VALUES (?, ?)').run(title, String(req.body.category || '').trim());
  const id = Number(r.lastInsertRowid);
  reindex('concept_card', id);
  res.json({ id });
});

/* ---------- generic document read / update / delete ---------- */
for (const [type, cfg] of Object.entries(DOCS)) {
  const base = `/${cfg.table}/:id`;
  api.get(base, (req, res) => {
    const row = db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(intId(req.params.id));
    if (!row) throw fail(404, 'Not found');
    if (type === 'paper') {
      for (const k of ['summary_md', 'method_md', 'results_md', 'limits_md', 'thoughts_md', 'quotes_md']) delete row[k]; // legacy, unused
      row.sections = sectionsOf(row);
    }
    res.json({ ...row, links: linksOf(type, row.id) });
  });
  api.patch(base, (req, res) => {
    const id = intId(req.params.id);
    const sets = [], args = [];
    for (const f of cfg.fields) {
      if (!(f in req.body)) continue;
      let v = req.body[f];
      if (f === 'experiment_id') v = v ? intId(v) : null;
      else if (f === 'sections') v = JSON.stringify(cleanSections(v));
      else v = String(v ?? '');
      if (cfg.enums[f] && !cfg.enums[f].includes(v)) throw fail(400, `Bad ${f}`);
      sets.push(`${f} = ?`); args.push(v);
    }
    if (!sets.length) return res.json({ ok: true });
    const r = db.prepare(`UPDATE ${cfg.table} SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...args, id);
    if (!r.changes) throw fail(404, 'Not found');
    reindex(type, id);
    res.json({ ok: true });
  });
  api.delete(base, (req, res) => {
    const id = intId(req.params.id);
    db.transaction(() => {
      db.prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).run(id);
      db.prepare('DELETE FROM links WHERE owner_type = ? AND owner_id = ?').run(type, id);
      db.prepare('DELETE FROM concept_refs WHERE ref_type = ? AND ref_id = ?').run(type, id);
      unindex(type, id);
    })();
    res.json({ ok: true });
  });
}

/* ---------- links ---------- */
api.post('/links', (req, res) => {
  const { owner_type } = req.body;
  if (!['experiment', 'paper', 'finding'].includes(owner_type)) throw fail(400, 'Bad owner_type'); // what the links table allows
  const owner_id = intId(req.body.owner_id);
  let url = String(req.body.url || '').trim();
  if (!url) throw fail(400, 'URL required');
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 p FROM links WHERE owner_type = ? AND owner_id = ?').get(owner_type, owner_id).p;
  const r = db.prepare('INSERT INTO links(owner_type, owner_id, url, position) VALUES (?, ?, ?, ?)').run(owner_type, owner_id, url, pos);
  res.json({ id: Number(r.lastInsertRowid), url });
});
api.delete('/links/:id', (req, res) => {
  db.prepare('DELETE FROM links WHERE id = ?').run(intId(req.params.id));
  res.json({ ok: true });
});

/* ---------- ideas ---------- */
api.get('/ideas', (req, res) => res.json(db.prepare('SELECT * FROM ideas ORDER BY id DESC').all()));
api.post('/ideas', (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) throw fail(400, 'Text required');
  const r = db.prepare('INSERT INTO ideas(text, date) VALUES (?, ?)').run(text, today());
  reindex('idea', Number(r.lastInsertRowid));
  res.json({ id: Number(r.lastInsertRowid) });
});
api.delete('/ideas/:id', (req, res) => {
  const id = intId(req.params.id);
  db.prepare('DELETE FROM ideas WHERE id = ?').run(id);
  unindex('idea', id);
  res.json({ ok: true });
});
api.post('/ideas/:id/experiment', (req, res) => {
  const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(intId(req.params.id));
  if (!idea) throw fail(404, 'Not found');
  res.json({ id: createExperiment(idea.text) });
});

/* ---------- to-do list ---------- */
const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;
const cleanDue = v => { const d = String(v ?? '').trim(); if (d && !DUE_RE.test(d)) throw fail(400, 'Bad date'); return d; };
const todoOut = t => ({ ...t, done: !!t.done });
// Open tasks first (soonest due, undated last, then oldest first); done tasks most recently finished first.
api.get('/todos', (req, res) => res.json(db.prepare(`SELECT * FROM todos ORDER BY done,
  CASE WHEN done THEN '' WHEN due = '' THEN '9999' ELSE due END, done_at DESC, id`).all().map(todoOut)));
api.post('/todos', (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 2000);
  if (!text) throw fail(400, 'Text required');
  const r = db.prepare('INSERT INTO todos(text, due) VALUES (?, ?)').run(text, cleanDue(req.body.due));
  const id = Number(r.lastInsertRowid);
  reindex('todo', id);
  res.json(todoOut(db.prepare('SELECT * FROM todos WHERE id = ?').get(id)));
});
api.patch('/todos/:id', (req, res) => {
  const id = intId(req.params.id), sets = [], args = [];
  if ('text' in req.body) { const t = String(req.body.text ?? '').trim().slice(0, 2000); if (!t) throw fail(400, 'Text required'); sets.push('text = ?'); args.push(t); }
  if ('due' in req.body) { sets.push('due = ?'); args.push(cleanDue(req.body.due)); }
  if ('done' in req.body) { sets.push("done = ?, done_at = CASE WHEN ? THEN COALESCE(done_at, datetime('now')) END"); const d = req.body.done ? 1 : 0; args.push(d, d); }
  if (sets.length && !db.prepare(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`).run(...args, id).changes) throw fail(404, 'Not found');
  reindex('todo', id);
  res.json(todoOut(db.prepare('SELECT * FROM todos WHERE id = ?').get(id)));
});
api.delete('/todos/:id', (req, res) => {
  const id = intId(req.params.id);
  db.prepare('DELETE FROM todos WHERE id = ?').run(id);
  unindex('todo', id);
  res.json({ ok: true });
});
api.post('/todos/clear-done', (req, res) => {
  const ids = db.prepare('SELECT id FROM todos WHERE done').all().map(r => r.id);
  db.transaction(() => { db.prepare('DELETE FROM todos WHERE done').run(); ids.forEach(id => unindex('todo', id)); })();
  res.json({ ok: true, removed: ids.length });
});

/* ---------- research hours log ---------- */
const MILESTONE_STEP = 50; // hours
const hourDate = v => { const d = String(v ?? '').trim(); if (!DUE_RE.test(d) || d > today()) throw fail(400, d > today() ? 'Date is in the future' : 'Bad date'); return d; };
const hourMinutes = v => { const m = Math.round(Number(v)); if (!Number.isFinite(m) || m <= 0 || m > 24 * 60) throw fail(400, 'Minutes must be between 1 and 1440'); return m; };
const hourText = v => String(v ?? '').trim().slice(0, 5000);

// Work produced between two local dates (from exclusive, to inclusive; from = null means no lower bound).
function workBetween(from, to) {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  const range = col => `${col} > COALESCE(?, '') AND ${col} <= ?`;
  const made = t => n(`SELECT COUNT(*) n FROM ${t} WHERE ${range("date(created_at, 'localtime')")}`, from, to);
  return {
    experiments: made('experiments'), findings: made('findings'), papers: made('papers'),
    concepts: made('concept_cards'), notes: made('notes'),
    ideas: n(`SELECT COUNT(*) n FROM ideas WHERE ${range('date')}`, from, to),
    tasks: n(`SELECT COUNT(*) n FROM todos WHERE done_at IS NOT NULL AND ${range("date(done_at, 'localtime')")}`, from, to),
  };
}

// Entries newest first, plus one block per MILESTONE_STEP hours: when it was reached, how long it took,
// what was produced along the way, and the reflection written for it. The last block is the one in progress.
api.get('/hours', (req, res) => {
  const asc = db.prepare('SELECT * FROM hour_logs ORDER BY date, id').all();
  const reflections = Object.fromEntries(db.prepare('SELECT hours, reflection FROM hour_milestones').all().map(r => [r.hours, r.reflection]));
  const step = MILESTONE_STEP * 60;
  const blocks = [];
  let total = 0, cur = { minutes: 0, sessions: 0, start: asc[0]?.date ?? null, crossedBy: null };
  let prevEnd = null; // date the previous milestone was reached
  for (const e of asc) {
    const before = total;
    total += e.minutes; cur.minutes += e.minutes; cur.sessions++;
    // One entry can cross more than one milestone (rare, but keep the numbers right).
    for (let k = Math.floor(before / step) + 1; k * step <= total; k++) {
      blocks.push({ hours: k * MILESTONE_STEP, reached: e.date, start: cur.start, sessions: cur.sessions, entryId: e.id,
        work: workBetween(prevEnd ?? dayBefore(cur.start), e.date), reflection: reflections[k * MILESTONE_STEP] ?? '' });
      prevEnd = e.date;
      cur = { minutes: total - k * step, sessions: total - k * step > 0 ? 1 : 0, start: e.date };
    }
  }
  const next = (Math.floor(total / step) + 1) * MILESTONE_STEP;
  const current = { hours: next, reached: null, start: cur.start ?? null, sessions: cur.sessions, minutesIn: total % step,
    work: asc.length ? workBetween(prevEnd ?? dayBefore(cur.start), today()) : null, reflection: reflections[next] ?? '' };
  res.json({ step: MILESTONE_STEP, totalMinutes: total, entries: asc.reverse(), milestones: blocks, current });
});
function dayBefore(d) {
  if (!d) return null;
  const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() - 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
api.post('/hours', (req, res) => {
  const r = db.prepare('INSERT INTO hour_logs(date, minutes, worked_on, learned) VALUES (?, ?, ?, ?)')
    .run(hourDate(req.body.date), hourMinutes(req.body.minutes), hourText(req.body.worked_on), hourText(req.body.learned));
  const id = Number(r.lastInsertRowid);
  reindex('hour_log', id);
  res.json(db.prepare('SELECT * FROM hour_logs WHERE id = ?').get(id));
});
api.patch('/hours/:id', (req, res) => {
  const id = intId(req.params.id), sets = [], args = [];
  if ('date' in req.body) { sets.push('date = ?'); args.push(hourDate(req.body.date)); }
  if ('minutes' in req.body) { sets.push('minutes = ?'); args.push(hourMinutes(req.body.minutes)); }
  for (const k of ['worked_on', 'learned']) if (k in req.body) { sets.push(`${k} = ?`); args.push(hourText(req.body[k])); }
  if (sets.length && !db.prepare(`UPDATE hour_logs SET ${sets.join(', ')} WHERE id = ?`).run(...args, id).changes) throw fail(404, 'Not found');
  reindex('hour_log', id);
  res.json(db.prepare('SELECT * FROM hour_logs WHERE id = ?').get(id));
});
api.delete('/hours/:id', (req, res) => {
  const id = intId(req.params.id);
  db.prepare('DELETE FROM hour_logs WHERE id = ?').run(id);
  unindex('hour_log', id);
  res.json({ ok: true });
});
api.put('/hours/milestones/:hours', (req, res) => {
  const h = intId(req.params.hours);
  if (h % MILESTONE_STEP) throw fail(400, 'Not a milestone');
  db.prepare(`INSERT INTO hour_milestones(hours, reflection) VALUES (?, ?)
    ON CONFLICT(hours) DO UPDATE SET reflection = excluded.reflection, updated_at = datetime('now')`).run(h, String(req.body.reflection ?? '').slice(0, 50000));
  res.json({ ok: true });
});

/* ---------- bookmarks (the Links page) ---------- */
// Only web/mail/file links are kept as-is; anything else is treated as a bare address (so no javascript: hrefs).
const normUrl = v => {
  const u = String(v ?? '').trim();
  if (!u || /^(https?|ftp|mailto|file):/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) throw fail(400, 'Unsupported link type');
  return 'https://' + u;
};
const BOOKMARK_FIELDS = { url: normUrl, title: v => String(v ?? '').trim(), category: v => String(v ?? '').trim(), note: v => String(v ?? '').trim() };
api.get('/bookmarks', (req, res) => res.json(db.prepare('SELECT * FROM bookmarks ORDER BY id DESC').all()));
api.post('/bookmarks', (req, res) => {
  const url = normUrl(req.body.url);
  if (!url) throw fail(400, 'URL required');
  const f = BOOKMARK_FIELDS;
  const r = db.prepare('INSERT INTO bookmarks(url, title, category, note) VALUES (?, ?, ?, ?)')
    .run(url, f.title(req.body.title), f.category(req.body.category), f.note(req.body.note));
  const id = Number(r.lastInsertRowid);
  reindex('bookmark', id);
  res.json(db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(id));
});
api.patch('/bookmarks/:id', (req, res) => {
  const id = intId(req.params.id), sets = [], args = [];
  for (const [k, clean] of Object.entries(BOOKMARK_FIELDS)) {
    if (!(k in req.body)) continue;
    const v = clean(req.body[k]);
    if (k === 'url' && !v) throw fail(400, 'URL required');
    sets.push(`${k} = ?`); args.push(v);
  }
  if (sets.length && !db.prepare(`UPDATE bookmarks SET ${sets.join(', ')} WHERE id = ?`).run(...args, id).changes) throw fail(404, 'Not found');
  reindex('bookmark', id);
  res.json({ ok: true });
});
api.delete('/bookmarks/:id', (req, res) => {
  const id = intId(req.params.id);
  db.prepare('DELETE FROM bookmarks WHERE id = ?').run(id);
  unindex('bookmark', id);
  res.json({ ok: true });
});

/* ---------- notes (many Markdown pages; read/update/delete via the generic document routes) ---------- */
api.get('/notes', (req, res) => {
  res.json(db.prepare('SELECT * FROM notes ORDER BY updated_at DESC, id DESC').all().map(n => ({
    id: n.id, title: n.title, created_at: n.created_at, updated_at: n.updated_at,
    preview: mdToText(n.body_md).slice(0, 300),
    words: String(n.body_md).split(/\s+/).filter(Boolean).length,
  })));
});
api.post('/notes', (req, res) => {
  const r = db.prepare('INSERT INTO notes(title) VALUES (?)').run(String(req.body.title || '').trim());
  const id = Number(r.lastInsertRowid);
  reindex('note', id);
  res.json({ id });
});

/* ---------- literature review sheets ---------- */
const parse = (v, fb) => { try { return JSON.parse(v); } catch { return fb; } };
const cleanColumns = v => (Array.isArray(v) ? v : []).slice(0, 100).map(c => ({
  id: String(c?.id || '').slice(0, 40), name: String(c?.name ?? '').slice(0, 200),
  ...(Number.isFinite(c?.width) ? { width: Math.round(Math.min(1200, Math.max(60, c.width))) } : {}),
})).filter(c => c.id);
const cleanCells = v => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).slice(0, 100)
  .map(([k, x]) => [String(k).slice(0, 40), String(x ?? '')]).filter(([, x]) => x !== ''));
const sheetRow = r => ({ id: r.id, paper: r.paper, cells: parse(r.cells, {}), position: r.position });
const touchSheet = id => { db.prepare("UPDATE lit_sheets SET updated_at = datetime('now') WHERE id = ?").run(id); reindex('lit_sheet', id); };
const sheetOfRow = id => { const r = db.prepare('SELECT sheet_id FROM lit_rows WHERE id = ?').get(id); if (!r) throw fail(404, 'Not found'); return r.sheet_id; };

api.get('/lit/sheets', (req, res) => {
  res.json(db.prepare('SELECT id, name, position FROM lit_sheets ORDER BY position, id').all());
});
api.post('/lit/sheets', (req, res) => {
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 p FROM lit_sheets').get().p;
  const name = String(req.body.name || '').trim() || `Sheet ${pos + 1}`;
  const r = db.prepare('INSERT INTO lit_sheets(name, columns, position) VALUES (?, ?, ?)').run(name, '[]', pos);
  const id = Number(r.lastInsertRowid);
  reindex('lit_sheet', id);
  res.json({ id, name, position: pos });
});
api.get('/lit/sheets/:id', (req, res) => {
  const id = intId(req.params.id);
  const sh = db.prepare('SELECT * FROM lit_sheets WHERE id = ?').get(id);
  if (!sh) throw fail(404, 'Not found');
  res.json({ id: sh.id, name: sh.name, columns: parse(sh.columns, []),
    rows: db.prepare('SELECT * FROM lit_rows WHERE sheet_id = ? ORDER BY position, id').all(id).map(sheetRow) });
});
api.patch('/lit/sheets/:id', (req, res) => {
  const id = intId(req.params.id), sets = [], args = [];
  if ('name' in req.body) { sets.push('name = ?'); args.push(String(req.body.name ?? '').trim().slice(0, 200)); }
  if ('columns' in req.body) { sets.push('columns = ?'); args.push(JSON.stringify(cleanColumns(req.body.columns))); }
  if (sets.length && !db.prepare(`UPDATE lit_sheets SET ${sets.join(', ')} WHERE id = ?`).run(...args, id).changes) throw fail(404, 'Not found');
  touchSheet(id);
  res.json({ ok: true });
});
api.delete('/lit/sheets/:id', (req, res) => {
  const id = intId(req.params.id);
  db.prepare('DELETE FROM lit_sheets WHERE id = ?').run(id); // rows cascade
  unindex('lit_sheet', id);
  res.json({ ok: true });
});
/** Add rows (one, or several when pasting). Body: { rows: [{ paper, cells }] } */
api.post('/lit/sheets/:id/rows', (req, res) => {
  const sid = intId(req.params.id);
  if (!db.prepare('SELECT 1 FROM lit_sheets WHERE id = ?').get(sid)) throw fail(404, 'Not found');
  const list = (Array.isArray(req.body.rows) ? req.body.rows : [req.body]).slice(0, 2000);
  let pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 p FROM lit_rows WHERE sheet_id = ?').get(sid).p;
  const ins = db.prepare('INSERT INTO lit_rows(sheet_id, paper, cells, position) VALUES (?, ?, ?, ?)');
  const out = db.transaction(() => list.map(r => {
    const x = ins.run(sid, String(r?.paper ?? ''), JSON.stringify(cleanCells(r?.cells)), pos++);
    return sheetRow(db.prepare('SELECT * FROM lit_rows WHERE id = ?').get(x.lastInsertRowid));
  }))();
  touchSheet(sid);
  res.json(out);
});
api.post('/lit/sheets/:id/order', (req, res) => {
  const sid = intId(req.params.id), st = db.prepare('UPDATE lit_rows SET position = ? WHERE id = ? AND sheet_id = ?');
  db.transaction(() => (Array.isArray(req.body.ids) ? req.body.ids : []).forEach((rid, i) => st.run(i, intId(rid), sid)))();
  res.json({ ok: true });
});
api.patch('/lit/rows/:id', (req, res) => {
  const id = intId(req.params.id), sid = sheetOfRow(id), sets = [], args = [];
  if ('paper' in req.body) { sets.push('paper = ?'); args.push(String(req.body.paper ?? '')); }
  if ('cells' in req.body) { sets.push('cells = ?'); args.push(JSON.stringify(cleanCells(req.body.cells))); }
  if (sets.length) db.prepare(`UPDATE lit_rows SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
  touchSheet(sid);
  res.json({ ok: true });
});
api.delete('/lit/rows/:id', (req, res) => {
  const id = intId(req.params.id), sid = sheetOfRow(id);
  db.prepare('DELETE FROM lit_rows WHERE id = ?').run(id);
  touchSheet(sid);
  res.json({ ok: true });
});

/* ---------- images ---------- */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
api.post('/images', upload.single('file'), async (req, res) => {
  if (!req.file) throw fail(400, 'No file');
  const name = Buffer.from(req.file.originalname || 'image', 'latin1').toString('utf8');
  res.json(await saveImage(req.file.buffer, name));
});

/* ---------- concept map ---------- */
const TYPES = ['concept', 'paper', 'finding'];
// Must match COLORS in web/src/pages/ConceptMap.tsx.
const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
const colorOf = v => { if (v == null || v === '') return null; if (!COLORS.includes(v)) throw fail(400, 'Bad colour'); return v; };
const REF_TABLE = { experiment: 'experiments', paper: 'papers', finding: 'findings' };

api.get('/map', (req, res) => {
  const refs = db.prepare('SELECT * FROM concept_refs').all().map(r => {
    const row = db.prepare(`SELECT * FROM ${REF_TABLE[r.ref_type]} WHERE id = ?`).get(r.ref_id);
    return row && { ...r, label: r.ref_type === 'experiment' ? `${row.code} · ${row.title}` : row.title };
  }).filter(Boolean);
  res.json({
    concepts: db.prepare('SELECT * FROM concepts ORDER BY id').all(),
    links: db.prepare('SELECT * FROM concept_links ORDER BY id').all(),
    refs,
    camera: getSetting('map_camera', { x: 40, y: 40, k: 1 }),
  });
});
api.post('/concepts', (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw fail(400, 'Name required');
  const type = TYPES.includes(req.body.type) ? req.body.type : 'concept';
  const r = db.prepare('INSERT INTO concepts(name, type, x, y) VALUES (?, ?, ?, ?)').run(name, type, Number(req.body.x) || 0, Number(req.body.y) || 0);
  res.json(db.prepare('SELECT * FROM concepts WHERE id = ?').get(r.lastInsertRowid));
});
api.patch('/concepts/:id', (req, res) => {
  const id = intId(req.params.id), b = req.body;
  if ('name' in b) { const n = String(b.name).trim(); if (n) db.prepare('UPDATE concepts SET name = ? WHERE id = ?').run(n, id); }
  if ('type' in b) { if (!TYPES.includes(b.type)) throw fail(400, 'Bad type'); db.prepare('UPDATE concepts SET type = ? WHERE id = ?').run(b.type, id); }
  // Box size: null resets to auto (fit the name); numbers are clamped to sane bounds.
  const size = (v, lo, hi) => (v == null ? null : isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, Number(v)))) : undefined);
  if ('w' in b) { const w = size(b.w, 60, 1200); if (w !== undefined) db.prepare('UPDATE concepts SET w = ? WHERE id = ?').run(w, id); }
  if ('h' in b) { const h = size(b.h, 32, 900); if (h !== undefined) db.prepare('UPDATE concepts SET h = ? WHERE id = ?').run(h, id); }
  if ('color' in b) db.prepare('UPDATE concepts SET color = ? WHERE id = ?').run(colorOf(b.color), id);
  if ('body' in b) db.prepare('UPDATE concepts SET body = ? WHERE id = ?').run(String(b.body ?? ''), id);
  if (isFinite(b.x) && isFinite(b.y)) db.prepare('UPDATE concepts SET x = ?, y = ? WHERE id = ?').run(Math.round(b.x), Math.round(b.y), id);
  res.json({ ok: true });
});
api.post('/concepts/positions', (req, res) => {
  const list = Array.isArray(req.body) ? req.body : [];
  const st = db.prepare('UPDATE concepts SET x = ?, y = ? WHERE id = ?');
  db.transaction(() => list.forEach(p => { if (isFinite(p.x) && isFinite(p.y)) st.run(Math.round(p.x), Math.round(p.y), intId(p.id)); }))();
  res.json({ ok: true });
});
api.post('/concepts/color', (req, res) => {
  const color = colorOf(req.body.color), ids = (req.body.ids || []).map(intId);
  const st = db.prepare('UPDATE concepts SET color = ? WHERE id = ?');
  db.transaction(() => ids.forEach(id => st.run(color, id)))();
  res.json({ ok: true });
});
api.post('/concepts/delete', (req, res) => {
  const ids = (req.body.ids || []).map(intId);
  const st = db.prepare('DELETE FROM concepts WHERE id = ?');
  db.transaction(() => ids.forEach(id => st.run(id)))(); // links & refs cascade
  res.json({ ok: true });
});
api.post('/concept-links', (req, res) => {
  const from = intId(req.body.from_id), to = intId(req.body.to_id);
  if (from === to) throw fail(400, 'Pick two different concepts.');
  const r = db.prepare('INSERT INTO concept_links(from_id, to_id, label) VALUES (?, ?, ?)').run(from, to, String(req.body.label || '').trim());
  res.json(db.prepare('SELECT * FROM concept_links WHERE id = ?').get(r.lastInsertRowid));
});
api.patch('/concept-links/:id', (req, res) => {
  db.prepare('UPDATE concept_links SET label = ? WHERE id = ?').run(String(req.body.label || '').trim(), intId(req.params.id));
  res.json({ ok: true });
});
api.delete('/concept-links/:id', (req, res) => {
  db.prepare('DELETE FROM concept_links WHERE id = ?').run(intId(req.params.id));
  res.json({ ok: true });
});
api.post('/concept-refs', (req, res) => {
  const { ref_type } = req.body;
  if (!REF_TABLE[ref_type]) throw fail(400, 'Bad ref_type');
  db.prepare('INSERT OR IGNORE INTO concept_refs(concept_id, ref_type, ref_id) VALUES (?, ?, ?)').run(intId(req.body.concept_id), ref_type, intId(req.body.ref_id));
  res.json({ ok: true });
});
api.post('/concept-refs/delete', (req, res) => {
  db.prepare('DELETE FROM concept_refs WHERE concept_id = ? AND ref_type = ? AND ref_id = ?').run(intId(req.body.concept_id), req.body.ref_type, intId(req.body.ref_id));
  res.json({ ok: true });
});
/** Small list of everything a concept can link to (for the side panel's picker). */
api.get('/refs', (req, res) => {
  res.json({
    experiment: db.prepare("SELECT id, code || ' · ' || title AS label FROM experiments ORDER BY id DESC").all(),
    paper: db.prepare('SELECT id, title AS label FROM papers ORDER BY id DESC').all(),
    finding: db.prepare('SELECT id, title AS label FROM findings ORDER BY id DESC').all(),
  });
});

/* ---------- global search ---------- */
api.get('/search', (req, res) => {
  const q = ftsQuery(req.query.q);
  if (!q) return res.json([]);
  const rows = db.prepare(`
    SELECT kind, ref_id, title, snippet(search_fts, 4, '\u0001', '\u0002', '…', 12) AS snip
    FROM search_fts WHERE search_fts MATCH ? ORDER BY bm25(search_fts, 10.0, 5.0, 1.0) LIMIT 30`).all(q);
  res.json(rows.map(r => ({ kind: r.kind, id: r.ref_id, title: r.title, snippet: r.snip })));
});

/* ---------- backup / restore ---------- */
api.get('/export', async (req, res) => { await exportZip(res); });

const zipUpload = multer({ dest: paths.tmp, limits: { fileSize: 4 * 1024 * 1024 * 1024 } });
api.post('/import', zipUpload.single('file'), async (req, res) => {
  if (!req.file) throw fail(400, 'No file');
  try { res.json(await restoreZip(req.file.path)); } finally { fs.rmSync(req.file.path, { force: true }); }
});
api.post('/import-prototype', async (req, res) => {
  const safety = await safetyBackup('prototype-import');
  await importPrototype(req.body);
  setSetting('seeded', true);
  log('Imported prototype JSON backup. Previous database saved as', safety);
  res.json({ ok: true, safety: path.basename(safety) });
});
api.post('/reset-sample', async (req, res) => {
  const safety = await safetyBackup('reset');
  await importPrototype(structuredClone(SAMPLE));
  res.json({ ok: true, safety: path.basename(safety) });
});

api.use((req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
api.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) log('API error', req.method, req.originalUrl, err);
  res.status(status).json({ error: err.message || 'Server error' });
});
