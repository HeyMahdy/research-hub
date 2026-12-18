// Keeps the FTS5 index (search_fts) in sync with the content tables.
import { db } from './db.js';
import { sectionsOf } from './sections.js';

function rowFor(kind, id) {
  if (kind === 'experiment') {
    const e = db.prepare('SELECT * FROM experiments WHERE id = ?').get(id);
    return e && { title: `${e.code} ${e.title}`, tags: '', body: `${e.details_md}\n${e.results_md}` };
  }
  if (kind === 'paper') {
    const p = db.prepare('SELECT * FROM papers WHERE id = ?').get(id);
    return p && { title: p.title, tags: p.tags, body: [p.venue, p.year, ...sectionsOf(p).flatMap(s => [s.title, s.body])].join('\n') };
  }
  if (kind === 'finding') {
    const f = db.prepare('SELECT * FROM findings WHERE id = ?').get(id);
    return f && { title: f.title, tags: f.tags, body: f.body_md };
  }
  if (kind === 'note') {
    const n = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    return n && { title: n.title || 'Untitled note', tags: '', body: n.body_md };
  }
  if (kind === 'idea') {
    const i = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
    return i && { title: i.text, tags: '', body: '' };
  }
  if (kind === 'todo') {
    const t = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
    return t && { title: t.text, tags: t.done ? 'done' : '', body: t.due };
  }
  if (kind === 'hour_log') {
    const h = db.prepare('SELECT * FROM hour_logs WHERE id = ?').get(id);
    return h && { title: h.worked_on || `Session ${h.date}`, tags: '', body: `${h.date}\n${h.learned}` };
  }
  if (kind === 'bookmark') {
    const b = db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(id);
    return b && { title: b.title || b.url, tags: b.category, body: `${b.url}\n${b.note}` };
  }
  if (kind === 'concept_card') {
    const c = db.prepare('SELECT * FROM concept_cards WHERE id = ?').get(id);
    return c && { title: c.title, tags: c.category, body: `${c.summary}\n${c.body_md}` };
  }
  if (kind === 'lit_sheet') {
    const sh = db.prepare('SELECT * FROM lit_sheets WHERE id = ?').get(id);
    if (!sh) return null;
    const rows = db.prepare('SELECT * FROM lit_rows WHERE sheet_id = ?').all(id);
    const cells = r => { try { return Object.values(JSON.parse(r.cells || '{}')).join('\n'); } catch { return ''; } };
    let cols = [];
    try { cols = JSON.parse(sh.columns).map(c => c.name); } catch { /* ignore */ }
    return { title: sh.name || 'Untitled sheet', tags: '', body: [...cols, ...rows.flatMap(r => [r.paper, cells(r)])].join('\n') };
  }
  return null;
}

export function reindex(kind, id) {
  db.prepare('DELETE FROM search_fts WHERE kind = ? AND ref_id = ?').run(kind, id);
  const r = rowFor(kind, id);
  if (r) db.prepare('INSERT INTO search_fts(kind, ref_id, title, tags, body) VALUES (?, ?, ?, ?, ?)').run(kind, id, r.title, r.tags, r.body);
}

export function unindex(kind, id) {
  db.prepare('DELETE FROM search_fts WHERE kind = ? AND ref_id = ?').run(kind, id);
}

export function reindexAll() {
  db.transaction(() => {
    db.prepare('DELETE FROM search_fts').run();
    for (const [kind, table] of [['experiment', 'experiments'], ['paper', 'papers'], ['finding', 'findings'], ['idea', 'ideas'], ['bookmark', 'bookmarks'], ['concept_card', 'concept_cards'], ['note', 'notes'], ['lit_sheet', 'lit_sheets'], ['todo', 'todos'], ['hour_log', 'hour_logs']]) {
      for (const { id } of db.prepare(`SELECT id FROM ${table}`).all()) reindex(kind, id);
    }
  })();
}

/** Turn what the user typed into a safe FTS5 query: every word must match, as a prefix. */
export function ftsQuery(q) {
  const words = String(q || '').match(/[\p{L}\p{N}_]+/gu) || [];
  return words.length ? words.map(w => `"${w}"*`).join(' ') : null;
}
