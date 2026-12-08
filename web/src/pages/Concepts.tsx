// The Concepts page: short write-ups of ideas learned, shown as a grid of cards.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, settled } from '../api';
import { navigate } from '../router';
import { DeleteButton, DocSection, DocTop, Loading, NotFound, TitleArea, useDoc } from '../components/Doc';
import type { ConceptCard, ConceptCardRow } from '../types';
import { grow, notify } from '../util';

const UNSORTED = 'Uncategorized';
const catOf = (c: { category: string }) => c.category.trim() || UNSORTED;

// Warm accent colours, one per category (stable: picked from the name).
const HUES = ['#D97757', '#788C5D', '#6A9BCC', '#C46686', '#C9A227', '#5E8C7A', '#8E7CC3'];
function hueOf(category: string) {
  if (!category.trim()) return '#A8A29A';
  let h = 0;
  for (const ch of category.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

// created_at / updated_at are SQLite UTC timestamps ("YYYY-MM-DD HH:MM:SS").
function when(ts: string) {
  const d = new Date(ts.replace(' ', 'T') + 'Z');
  if (isNaN(+d)) return ts.slice(0, 10);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

// Kept between visits, like the reading list.
const view = { q: '', filter: 'all' };

export function Concepts() {
  const [items, setItems] = useState<ConceptCardRow[] | null>(null);
  const [q, setQ] = useState(view.q);
  const [filter, setFilter] = useState(view.filter);
  useEffect(() => {
    settled().then(() => api.get<ConceptCardRow[]>('/concept_cards')).then(setItems)
      .catch(e => { setItems([]); notify(`Could not load concepts: ${(e as Error).message}. If the server was running before this update, restart it.`); });
  }, []);
  useEffect(() => { view.q = q; view.filter = filter; }, [q, filter]);

  const categories = useMemo(() => {
    const names = new Set((items || []).map(catOf));
    return [...names].sort((a, b) => (a === UNSORTED ? 1 : b === UNSORTED ? -1 : a.localeCompare(b)));
  }, [items]);
  const active = filter === 'all' || categories.includes(filter) ? filter : 'all';

  const cards = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items || []).filter(c =>
      (active === 'all' || catOf(c) === active) &&
      (!needle || [c.title, c.summary, c.preview, c.category].some(s => s.toLowerCase().includes(needle))));
  }, [items, active, q]);

  const n = items?.length ?? 0;
  const realCats = categories.filter(c => c !== UNSORTED);

  return (
    <div className="anth">
      <header className="anth-head">
        <div className="anth-eyebrow">Concepts</div>
        <h2 className="anth-title">Ideas I've learned, <em>in my own words.</em></h2>
        <p className="anth-lede">
          {items === null ? ' ' : n === 0 ? 'A place for the things that finally clicked.'
            : `${n} ${n === 1 ? 'concept' : 'concepts'}${realCats.length ? ` across ${realCats.length} ${realCats.length === 1 ? 'topic' : 'topics'}` : ''}.`}
        </p>
      </header>

      {n > 0 && (
        <div className="anth-toolbar">
          <div className="anth-search">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input aria-label="Search concepts" placeholder="Search concepts…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          {categories.length > 1 && (
            <div className="anth-chips" role="group" aria-label="Filter by topic">
              {['all', ...categories].map(c => (
                <button key={c} className={active === c ? 'on' : ''} aria-pressed={active === c} onClick={() => setFilter(c)}>
                  {c !== 'all' && <i style={{ background: hueOf(c === UNSORTED ? '' : c) }} />}
                  {c === 'all' ? 'All' : c}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {items === null ? <div className="empty">Loading…</div> : (
        <div className="cgrid">
          {!q.trim() && <NewCard categories={realCats} defaultCategory={active !== 'all' && active !== UNSORTED ? active : ''} />}
          {cards.map((c, i) => <Card key={c.id} c={c} index={i} />)}
          {n > 0 && !cards.length && <div className="cgrid-empty">Nothing matches “{q.trim() || active}”.</div>}
        </div>
      )}
      <datalist id="concept-cats">{realCats.map(c => <option key={c} value={c} />)}</datalist>
    </div>
  );
}

function Card({ c, index }: { c: ConceptCardRow; index: number }) {
  const text = c.summary.trim() || c.preview;
  return (
    <a className="ccard" href={`#/concepts/${c.id}`} style={{ '--hue': hueOf(c.category), '--i': Math.min(index, 12) } as CSSProperties}>
      <div className="ccard-top">
        <span className="ccard-cat"><i />{catOf(c)}</span>
      </div>
      <h3 className="ccard-title">{c.title || 'Untitled'}</h3>
      {text ? <p className="ccard-text">{text}</p> : <p className="ccard-text faint">Not written yet. Open it and explain it to yourself.</p>}
      <div className="ccard-foot">
        <span>{when(c.updated_at)}{c.words ? ` · ${c.words} words` : ''}</span>
        <span className="ccard-go" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </span>
      </div>
    </a>
  );
}

function NewCard({ categories, defaultCategory }: { categories: string[]; defaultCategory: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(defaultCategory);
  useEffect(() => { if (!open) setCategory(defaultCategory); }, [defaultCategory, open]);

  const create = async () => {
    const t = title.trim();
    if (!t) return;
    try { const { id } = await api.post<{ id: number }>('/concept_cards', { title: t, category }); navigate(`concepts/${id}`); }
    catch (e) { notify((e as Error).message); }
  };
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter') create(); if (e.key === 'Escape') { setOpen(false); setTitle(''); } };

  if (!open) {
    return (
      <button className="ccard ccard-new" onClick={() => setOpen(true)}>
        <span className="ccard-plus" aria-hidden="true">+</span>
        <span className="ccard-new-label">New concept</span>
        <span className="ccard-new-hint">Something you just understood</span>
      </button>
    );
  }
  return (
    <div className="ccard ccard-new open">
      <label htmlFor="nc-title">Concept</label>
      <input id="nc-title" autoFocus placeholder="e.g. Superposition" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={key} />
      <label htmlFor="nc-cat">Topic</label>
      <input id="nc-cat" list="concept-cats" placeholder={categories[0] ? `e.g. ${categories[0]}` : 'e.g. Interpretability'} value={category} onChange={e => setCategory(e.target.value)} onKeyDown={key} />
      <div className="ccard-new-actions">
        <button className="anth-btn" onClick={create} disabled={!title.trim()}>Create</button>
        <button className="anth-btn ghost" onClick={() => { setOpen(false); setTitle(''); }}>Cancel</button>
      </div>
    </div>
  );
}

export function ConceptCardDoc({ id }: { id: number }) {
  const { doc: c, missing, status, set } = useDoc<ConceptCard>(`/concept_cards/${id}`);
  const sumRef = useRef<HTMLTextAreaElement>(null);
  const [cats, setCats] = useState<string[]>([]);
  useEffect(() => {
    api.get<ConceptCardRow[]>('/concept_cards').then(r => setCats([...new Set(r.map(x => x.category.trim()).filter(Boolean))].sort()));
  }, []);
  useLayoutEffect(() => grow(sumRef.current), [c?.summary]);
  if (missing) return <NotFound what="concept" back="concepts" />;
  if (!c) return <Loading />;
  const remove = async () => { await api.del(`/concept_cards/${id}`); navigate('concepts'); };
  return (
    <div className="doc anth anth-doc" style={{ '--hue': hueOf(c.category) } as CSSProperties}>
      <DocTop back="All concepts" onBack={() => navigate('concepts')} status={status} />
      <div className="anth-doc-cat">
        <i />
        <input className="meta-input" list="concept-cats" aria-label="Topic" placeholder="Add a topic…" size={Math.max(12, c.category.length + 2)}
          value={c.category} onChange={e => set('category', e.target.value)} />
        <datalist id="concept-cats">{cats.map(x => <option key={x} value={x} />)}</datalist>
      </div>
      <TitleArea label="Concept" value={c.title} onChange={v => set('title', v)} />
      <textarea ref={sumRef} className="anth-summary" rows={1} aria-label="Summary" placeholder="The idea in one or two sentences…"
        value={c.summary} onChange={e => set('summary', e.target.value)} />
      <div className="anth-doc-meta">Added {when(c.created_at)} · Updated {when(c.updated_at)}</div>
      <DocSection id="body" label="Explanation"
        hint={'Explain it like you were teaching it. The intuition, the math, an example, where it breaks down.\n'}
        value={c.body_md} onChange={v => set('body_md', v)} />
      <DeleteButton label="Delete concept" onDelete={remove} />
    </div>
  );
}
