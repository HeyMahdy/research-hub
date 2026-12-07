import { useEffect, useRef, useState } from 'react';
import { api, settled } from '../api';
import { navigate } from '../router';
import { PaperListItem } from '../components/Rows';
import { DeleteButton, DocSection, DocTop, LinksRow, Loading, NotFound, TitleArea, useDoc } from '../components/Doc';
import { PAPER_STATUS, type Paper, type PaperRow, type PaperSection } from '../types';
import { notify, useDebounced, useTwice, wordCount } from '../util';

// Kept between visits, like the prototype's view state.
const view = { q: '', filter: 'all' };

export function ReadingList() {
  const [title, setTitle] = useState(''), [venue, setVenue] = useState(''), [year, setYear] = useState('');
  const [q, setQ] = useState(view.q);
  const [filter, setFilter] = useState(view.filter);
  const [rows, setRows] = useState<PaperRow[] | null>(null);
  const dq = useDebounced(q, 120);

  useEffect(() => {
    view.q = dq; view.filter = filter;
    let alive = true;
    const params = new URLSearchParams();
    if (dq.trim()) params.set('q', dq);
    if (filter !== 'all') params.set('status', filter);
    settled().then(() => api.get<PaperRow[]>('/papers?' + params)).then(r => alive && setRows(r));
    return () => { alive = false; };
  }, [dq, filter]);

  const add = async () => {
    const t = title.trim();
    if (!t) return;
    try { const { id } = await api.post<{ id: number }>('/papers', { title: t, venue, year }); navigate(`reading/${id}`); }
    catch (e) { notify((e as Error).message); }
  };
  return (
    <>
      <h2>Reading list</h2>
      <div className="card">
        <div className="row">
          <div style={{ flex: '2 1 260px' }}><label htmlFor="np-title">Paper title</label><input id="np-title" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
          <div><label htmlFor="np-venue">Authors / venue</label><input id="np-venue" placeholder="e.g. Arditi et al." value={venue} onChange={e => setVenue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
          <div style={{ flex: '0 1 100px' }}><label htmlFor="np-year">Year</label><input id="np-year" placeholder="2026" value={year} onChange={e => setYear(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
          <button className="btn" onClick={add}>Add paper</button>
        </div>
      </div>
      <div className="row" style={{ alignItems: 'center', marginBottom: 16 }}>
        <div style={{ flex: '1 1 260px' }}><input aria-label="Search papers" placeholder="Search titles, tags and your notes…" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div className="filter" style={{ margin: 0, flex: '0 0 auto' }}>
          {[['all', 'All'], ...Object.entries(PAPER_STATUS)].map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="card" style={{ padding: '4px 20px' }}>
        {rows === null ? <div className="empty">Loading…</div> : rows.length ? rows.map(p => <PaperListItem key={p.id} p={p} />) : <div className="empty">No papers match.</div>}
      </div>
    </>
  );
}

// Hints for the built-in sections; any section you add gets the generic one.
const HINTS: Record<string, string> = {
  summary: 'What is the paper about, and what does it claim? A few sentences in your own words.',
  method: 'How did they test it? Models, datasets, techniques.',
  results: 'The main findings and numbers worth remembering.',
  limits: 'What did they not solve? This is where your paper ideas come from.',
  thoughts: 'How it connects to your work, what you disagree with, ideas it gave you.',
  quotes: 'Short quotes with page numbers, and papers it cites that you should read.',
};
const GENERIC_HINT = 'Click to write…';
const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function SectionHeading({ title, editing, setEditing, onRename, onUp, onDown, onRemove, hasBody }: {
  title: string; editing: boolean; setEditing: (v: boolean) => void; onRename: (t: string) => void;
  onUp?: () => void; onDown?: () => void; onRemove: () => void; hasBody: boolean;
}) {
  const [draft, setDraft] = useState(title);
  const [delText, delClick] = useTwice('Delete', onRemove, 'Delete with its notes?');
  useEffect(() => { if (editing) setDraft(title); }, [editing, title]);
  const commit = () => { onRename(draft.trim()); setEditing(false); };
  return (
    <div className="sec-head">
      {editing ? (
        <input className="sec-title-input" aria-label="Section heading" autoFocus value={draft} placeholder="Section heading"
          onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }} />
      ) : (
        <h3 className={'doc-h' + (title ? '' : ' untitled')} onDoubleClick={() => setEditing(true)}>{title || 'Untitled section'}</h3>
      )}
      {!editing && (
        <span className="sec-tools">
          <button title="Rename" aria-label="Rename section" onClick={() => setEditing(true)}>✎</button>
          <button title="Move up" aria-label="Move section up" disabled={!onUp} onClick={onUp}>↑</button>
          <button title="Move down" aria-label="Move section down" disabled={!onDown} onClick={onDown}>↓</button>
          <button title="Delete section" aria-label="Delete section" className={'danger' + (delText !== 'Delete' ? ' armed' : '')}
            onClick={hasBody ? delClick : onRemove}>{hasBody && delText !== 'Delete' ? delText : '×'}</button>
        </span>
      )}
    </div>
  );
}

export function PaperDoc({ id }: { id: number }) {
  const { doc: p, missing, status, set, setLinks } = useDoc<Paper>(`/papers/${id}`);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  // Latest sections, so async updates (image uploads) never overwrite newer edits.
  const secRef = useRef<PaperSection[]>([]);
  if (p) secRef.current = p.sections;
  if (missing) return <NotFound what="paper" back="reading" />;
  if (!p) return <Loading />;

  const save = (next: PaperSection[], immediate = false) => { secRef.current = next; set('sections', next, immediate); };
  const patch = (sid: string, change: Partial<PaperSection>, immediate = false) =>
    save(secRef.current.map(s => (s.id === sid ? { ...s, ...change } : s)), immediate);
  const move = (i: number, d: number) => {
    const next = [...secRef.current];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    save(next, true);
  };
  const addSection = () => {
    const sid = newId();
    save([...secRef.current, { id: sid, title: newTitle.trim(), body: '' }], true);
    setNewTitle('');
    if (!newTitle.trim()) setRenaming(sid);
    requestAnimationFrame(() => document.getElementById(`s-${sid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const saveTemplate = async () => {
    try {
      await api.put('/settings/paper_template', { value: secRef.current.map(s => ({ id: s.id, title: s.title })) });
      notify('New papers will start with these sections.');
    } catch (e) { notify((e as Error).message); }
  };

  const words = wordCount(p.sections.map(s => s.body));
  const remove = async () => { await api.del(`/papers/${id}`); navigate('reading'); };
  return (
    <div className="doc">
      <DocTop back="Reading list" onBack={() => navigate('reading')} status={status} />
      <TitleArea label="Paper title" value={p.title} onChange={v => set('title', v)} />
      <div className="doc-meta">
        <input className="meta-input" aria-label="Authors / venue" placeholder="Authors / venue" size={Math.max(12, p.venue.length + 2)} value={p.venue} onChange={e => set('venue', e.target.value)} />
        <input className="meta-input" style={{ width: 64 }} aria-label="Year" placeholder="Year" value={p.year} onChange={e => set('year', e.target.value)} />
        <select className={`pill status-${p.status}`} aria-label="Status" value={p.status} onChange={e => set('status', e.target.value, true)}>
          {Object.entries(PAPER_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input className="meta-input" aria-label="Tags" placeholder="add tags…" size={Math.max(10, p.tags.length + 2)} value={p.tags} onChange={e => set('tags', e.target.value)} />
        <span className="muted">{words} words</span>
      </div>
      <LinksRow ownerType="paper" ownerId={p.id} links={p.links} onChange={setLinks} placeholder="Paste an arXiv, PDF or code link…" />
      {p.sections.length > 1 && (
        <div className="doc-toc" role="navigation" aria-label="Sections">
          {p.sections.map(s => (
            <a key={s.id} href={`#s-${s.id}`} onClick={e => { e.preventDefault(); document.getElementById(`s-${s.id}`)?.scrollIntoView({ behavior: 'smooth' }); }}>{s.title || 'Untitled section'}</a>
          ))}
        </div>
      )}
      {p.sections.map((s, i) => (
        <DocSection key={s.id} id={s.id} label={s.title} hint={HINTS[s.id] ?? GENERIC_HINT} value={s.body}
          onChange={v => patch(s.id, { body: v })}
          heading={
            <SectionHeading title={s.title} hasBody={!!s.body.trim()}
              editing={renaming === s.id} setEditing={v => setRenaming(v ? s.id : null)}
              onRename={t => patch(s.id, { title: t }, true)}
              onUp={i > 0 ? () => move(i, -1) : undefined}
              onDown={i < p.sections.length - 1 ? () => move(i, 1) : undefined}
              onRemove={() => save(secRef.current.filter(x => x.id !== s.id), true)} />
          } />
      ))}
      {!p.sections.length && <div className="empty-note" style={{ marginTop: 28 }}>No sections. Add one below.</div>}
      <div className="sec-add">
        <input aria-label="New section heading" placeholder="New section heading, e.g. Related work" value={newTitle}
          onChange={e => setNewTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addSection(); }} />
        <button className="btn small secondary" onClick={addSection}>Add section</button>
        <button className="link-btn" title="New papers will start with these headings (empty)" onClick={saveTemplate}>Use these headings for new papers</button>
      </div>
      <DeleteButton label="Delete paper" onDelete={remove} />
    </div>
  );
}
