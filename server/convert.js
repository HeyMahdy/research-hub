// Imports the prototype's JSON backup (localStorage data) into SQLite, replacing everything.
// Also used to seed the sample data. Inline data-URL images become real files.
import { db, setSetting } from './db.js';
import { saveDataUrl } from './images.js';
import { reindexAll } from './search.js';
import { DEFAULT_TEMPLATE } from './sections.js';

const today = () => new Date().toISOString().slice(0, 10);
const str = v => (v == null ? '' : String(v));
const EXP_STATUS = ['planned', 'running', 'done', 'parked'];
const PAPER_STATUS = ['toread', 'reading', 'read'];
const CONCEPT_TYPES = ['concept', 'paper', 'finding'];

// The same upgrades the prototype applies to older saved shapes.
function fixExp(e) {
  if (e.details == null) {
    const meta = [['Model', e.model], ['Layers', e.layers], ['Dataset', e.dataset]].filter(x => x[1]).map(x => `- **${x[0]}:** ${x[1]}`).join('\n');
    e.details = [meta, e.hypothesis && `### Hypothesis\n${e.hypothesis}`, e.setup && `### Setup\n${e.setup}`, e.notes && `### Notes\n${e.notes}`].filter(Boolean).join('\n\n');
  }
  if (e.resultsMd == null) {
    const rows = (e.results || []).map(r => `| ${r.metric} | ${r.setting} | ${r.value} | ${r.note || ''} |`);
    e.resultsMd = [rows.length && `| Metric | Setting | Value | Note |\n|---|---|---|---|\n${rows.join('\n')}`, e.takeaway && `**Takeaway:** ${e.takeaway}`].filter(Boolean).join('\n\n');
  }
  e.links = e.links || [];
  return e;
}
function fixPaper(p) {
  p.sections = p.sections || { summary: p.notes || '' };
  p.links = p.links || (p.link ? [p.link] : []);
  return p;
}
function fixFinding(f) {
  if (f.title == null) f.title = f.text || '';
  f.body = f.body || ''; f.links = f.links || [];
  return f;
}

export function looksLikePrototype(d) {
  return d && typeof d === 'object' && Array.isArray(d.experiments) && Array.isArray(d.papers);
}

export async function importPrototype(data) {
  if (!looksLikePrototype(data)) throw Object.assign(new Error('That is not a prototype backup (no experiments / papers found).'), { status: 400 });

  // 1. Images first (async): img:<id> -> /images/<file>
  const imageUrl = {};
  for (const [id, url] of Object.entries(data.images || {})) {
    try { imageUrl[id] = (await saveDataUrl(url, `prototype-${id}`)).url; } catch { /* skip broken image */ }
  }
  const fixMd = t => str(t).replace(/\]\(img:(\w+)\)/g, (m, id) => (imageUrl[id] ? `](${imageUrl[id]})` : m));

  // 2. Everything else in one transaction.
  db.transaction(() => {
    for (const t of ['hour_logs', 'hour_milestones', 'todos', 'lit_rows', 'lit_sheets', 'concept_refs', 'concept_links', 'concepts', 'links', 'findings', 'experiments', 'papers', 'ideas', 'bookmarks', 'concept_cards']) db.prepare(`DELETE FROM ${t}`).run();
    db.prepare("DELETE FROM settings WHERE key IN ('question', 'map_camera')").run();

    if (data.question != null) setSetting('question', str(data.question));
    if (data.mapCam && isFinite(data.mapCam.k)) setSetting('map_camera', { x: +data.mapCam.x || 0, y: +data.mapCam.y || 0, k: +data.mapCam.k || 1 });

    const addLinks = (type, id, list) => (list || []).forEach((u, i) => {
      if (u) db.prepare('INSERT INTO links(owner_type, owner_id, url, position) VALUES (?, ?, ?, ?)').run(type, id, str(u), i);
    });

    const usedCodes = new Set();
    for (const raw of data.experiments) {
      const e = fixExp({ ...raw });
      let code = str(e.code) || `EXP-${String(e.id).padStart(3, '0')}`;
      while (usedCodes.has(code)) code += '-b';
      usedCodes.add(code);
      db.prepare('INSERT INTO experiments(id, code, title, status, date, details_md, results_md) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(e.id, code, str(e.title), EXP_STATUS.includes(e.status) ? e.status : 'planned', str(e.date) || today(), fixMd(e.details), fixMd(e.resultsMd));
      addLinks('experiment', e.id, e.links);
    }

    for (const raw of data.papers) {
      const p = fixPaper({ ...raw }), s = p.sections;
      const sections = DEFAULT_TEMPLATE.map(t => ({ id: t.id, title: t.title, body: fixMd(s[t.id]) }));
      db.prepare('INSERT INTO papers(id, title, venue, year, status, tags, sections) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(p.id, str(p.title), str(p.venue), str(p.year), PAPER_STATUS.includes(p.status) ? p.status : 'toread', str(p.tags),
          JSON.stringify(sections));
      addLinks('paper', p.id, p.links);
    }

    const expIds = new Set(data.experiments.map(e => e.id));
    for (const raw of data.findings || []) {
      const f = fixFinding({ ...raw });
      db.prepare('INSERT INTO findings(id, title, body_md, experiment_id, tags, date) VALUES (?, ?, ?, ?, ?, ?)')
        .run(f.id, str(f.title), fixMd(f.body), expIds.has(f.expId) ? f.expId : null, str(f.tags), str(f.date) || today());
      addLinks('finding', f.id, f.links);
    }

    for (const i of data.ideas || []) db.prepare('INSERT INTO ideas(id, text, date) VALUES (?, ?, ?)').run(i.id, str(i.text), str(i.date) || today());

    const concepts = data.concepts || [];
    concepts.forEach((c, i) => {
      if (c.x == null || c.y == null) { // same fallback layout as the prototype
        const a = i / Math.max(concepts.length, 1) * 2 * Math.PI - Math.PI / 2;
        c = { ...c, x: Math.round(420 + 300 * Math.cos(a)), y: Math.round(300 + 220 * Math.sin(a)) };
      }
      db.prepare('INSERT INTO concepts(id, name, type, x, y, body) VALUES (?, ?, ?, ?, ?, ?)')
        .run(c.id, str(c.name), CONCEPT_TYPES.includes(c.type) ? c.type : 'concept', +c.x, +c.y, str(c.body));
    });
    const cids = new Set(concepts.map(c => c.id));
    for (const l of data.links || []) {
      if (cids.has(l.from) && cids.has(l.to)) db.prepare('INSERT INTO concept_links(id, from_id, to_id, label) VALUES (?, ?, ?, ?)').run(l.id, l.from, l.to, str(l.label));
    }
  })();
  reindexAll();
}
