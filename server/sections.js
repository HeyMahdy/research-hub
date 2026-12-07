// Paper notes are a list of sections the user can add, rename, reorder and remove.
// Stored as JSON in papers.sections: [{ id, title, body }].
import { getSetting } from './db.js';

export const DEFAULT_TEMPLATE = [
  { id: 'summary', title: 'Summary' },
  { id: 'method', title: 'Method' },
  { id: 'results', title: 'Key results' },
  { id: 'limits', title: 'Limitations / open gaps' },
  { id: 'thoughts', title: 'My thoughts' },
  { id: 'quotes', title: 'Quotes & references' },
];

const bad = msg => Object.assign(new Error(msg), { status: 400 });

/** Validate a section list from the client (or the template, when withBody is false). */
export function cleanSections(v, withBody = true) {
  if (!Array.isArray(v)) throw bad('Sections must be a list');
  if (v.length > 100) throw bad('Too many sections');
  const seen = new Set();
  return v.map(s => {
    const id = String(s?.id ?? '').slice(0, 40);
    if (!id || seen.has(id)) throw bad('Each section needs a unique id');
    seen.add(id);
    const out = { id, title: String(s.title ?? '').slice(0, 200) };
    if (withBody) out.body = String(s.body ?? '');
    return out;
  });
}

/** Parse the stored JSON, tolerating anything malformed. */
export function sectionsOf(row) {
  try { const v = JSON.parse(row?.sections || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function template() {
  const t = getSetting('paper_template', null);
  return Array.isArray(t) ? t : DEFAULT_TEMPLATE;
}

/** Fresh, empty sections for a new paper, from the template. */
export function newSections() {
  return template().map(s => ({ id: s.id, title: s.title, body: '' }));
}
