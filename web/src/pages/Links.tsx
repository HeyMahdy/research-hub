import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Bookmark } from '../types';
import { linkName, notify, useTwice } from '../util';

const UNSORTED = 'Unsorted';
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const safeHref = (u: string) => (/^(https?|ftp|mailto|file):/i.test(u) ? u : undefined);
const catOf = (b: Bookmark) => b.category || UNSORTED;

type Draft = { url: string; title: string; category: string; note: string };
const EMPTY: Draft = { url: '', title: '', category: '', note: '' };

// Kept between visits, like the reading list.
const view = { q: '', filter: 'all' };

export default function Links() {
  const [items, setItems] = useState<Bookmark[] | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [q, setQ] = useState(view.q);
  const [filter, setFilter] = useState(view.filter);
  const load = () => api.get<Bookmark[]>('/bookmarks').then(setItems);
  useEffect(() => { load(); }, []);
  useEffect(() => { view.q = q; view.filter = filter; }, [q, filter]);

  const categories = useMemo(() => {
    const names = new Set((items || []).map(catOf));
    return [...names].sort((a, b) => (a === UNSORTED ? 1 : b === UNSORTED ? -1 : a.localeCompare(b)));
  }, [items]);
  const active = filter === 'all' || categories.includes(filter) ? filter : 'all';

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items || []).filter(b =>
      (active === 'all' || catOf(b) === active) &&
      (!needle || [b.title, b.url, b.note, b.category].some(s => s.toLowerCase().includes(needle))));
  }, [items, active, q]);

  const add = async () => {
    if (!draft.url.trim()) return;
    try {
      await api.post('/bookmarks', draft);
      setDraft(d => ({ ...EMPTY, category: d.category })); // keep the category for adding several in a row
      load();
    } catch (e) { notify((e as Error).message); }
  };
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft(d => ({ ...d, [k]: e.target.value }));
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') add(); };

  return (
    <>
      <h2>Links</h2>
      <div className="card">
        <div className="row">
          <div style={{ flex: '2 1 260px' }}><label htmlFor="nl-url">URL</label><input id="nl-url" placeholder="https://…" value={draft.url} onChange={set('url')} onKeyDown={onEnter} /></div>
          <div><label htmlFor="nl-title">Title</label><input id="nl-title" placeholder="Optional" value={draft.title} onChange={set('title')} onKeyDown={onEnter} /></div>
          <div style={{ flex: '0 1 170px' }}><label htmlFor="nl-cat">Category</label><input id="nl-cat" list="link-cats" placeholder="e.g. Tools" value={draft.category} onChange={set('category')} onKeyDown={onEnter} /></div>
          <button className="btn" onClick={add}>Add link</button>
        </div>
        <div className="field" style={{ margin: '12px 0 0' }}><label htmlFor="nl-note">Note</label><input id="nl-note" placeholder="Why it's worth keeping (optional)" value={draft.note} onChange={set('note')} onKeyDown={onEnter} /></div>
      </div>
      <datalist id="link-cats">{categories.filter(c => c !== UNSORTED).map(c => <option key={c} value={c} />)}</datalist>

      <div className="row" style={{ alignItems: 'center', marginBottom: 16 }}>
        <div style={{ flex: '1 1 260px' }}><input aria-label="Search links" placeholder="Search titles, URLs and notes…" value={q} onChange={e => setQ(e.target.value)} /></div>
        {categories.length > 0 && (
          <div className="filter" style={{ margin: 0, flex: '0 1 auto', flexWrap: 'wrap' }}>
            {['all', ...categories].map(c => (
              <button key={c} className={active === c ? 'on' : ''} onClick={() => setFilter(c)}>{c === 'all' ? 'All' : c}</button>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: '4px 20px' }}>
        {items === null ? <div className="empty">Loading…</div>
          : !items.length ? <div className="empty">No links yet. Add papers, repos, tools, talks — anything.</div>
          : rows.length ? rows.map(b => <LinkRow key={b.id} b={b} reload={load} />)
          : <div className="empty">No links match.</div>}
      </div>
    </>
  );
}

function LinkRow({ b, reload }: { b: Bookmark; reload: () => void }) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const [delLabel, delClick] = useTwice('Delete', async () => { await api.del(`/bookmarks/${b.id}`); reload(); }, 'Sure?');

  const save = async () => {
    if (!edit) return;
    try { await api.patch(`/bookmarks/${b.id}`, edit); setEdit(null); reload(); } catch (e) { notify((e as Error).message); }
  };

  if (edit) {
    const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setEdit({ ...edit, [k]: e.target.value });
    const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(null); };
    return (
      <div className="paper-row" style={{ display: 'block' }}>
        <div className="row">
          <div style={{ flex: '2 1 260px' }}><label>URL</label><input value={edit.url} onChange={set('url')} onKeyDown={key} autoFocus /></div>
          <div><label>Title</label><input value={edit.title} onChange={set('title')} onKeyDown={key} /></div>
          <div style={{ flex: '0 1 170px' }}><label>Category</label><input list="link-cats" value={edit.category} onChange={set('category')} onKeyDown={key} /></div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <div style={{ flex: '1 1 260px' }}><label>Note</label><input value={edit.note} onChange={set('note')} onKeyDown={key} /></div>
          <button className="btn" onClick={save}>Save</button>
          <button className="btn secondary" onClick={() => setEdit(null)}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="paper-row link-item">
      <div style={{ flex: 1, minWidth: 0 }}>
        <a className="title" style={{ fontSize: 15 }} href={safeHref(b.url)} target="_blank" rel="noopener noreferrer">{b.title || linkName(b.url)}</a>
        <div className="muted">{host(b.url)} · added {b.created_at.slice(0, 10)}</div>
        {b.note ? <div className="preview">{b.note}</div> : <div className="preview empty-note">No note</div>}
        <div className="link-item-tools">
          <button className="link-btn" onClick={() => navigator.clipboard?.writeText(b.url).then(() => notify('Link copied.'))}>Copy URL</button>
          <button className="link-btn" onClick={() => setEdit({ url: b.url, title: b.title, category: b.category, note: b.note })}>Edit</button>
          <button className="link-btn danger" onClick={delClick}>{delLabel}</button>
        </div>
      </div>
      <span className="pill status-parked" style={{ textTransform: 'none' }}>{catOf(b)}</span>
    </div>
  );
}
