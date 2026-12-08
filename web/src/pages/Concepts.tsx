// The Concepts page: a grid of cards that show only each concept's heading.
// Clicking a card opens it in a panel with the full details body (Markdown, images).
import { useEffect, useMemo, useState } from 'react';
import { api, settled } from '../api';
import { navigate } from '../router';
import { DeleteButton, DocSection, TitleArea, useDoc } from '../components/Doc';
import type { ConceptCard, ConceptCardRow } from '../types';
import { notify } from '../util';

// created_at / updated_at are SQLite UTC timestamps ("YYYY-MM-DD HH:MM:SS").
function when(ts: string) {
  const d = new Date(ts.replace(' ', 'T') + 'Z');
  if (isNaN(+d)) return ts.slice(0, 10);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function Concepts({ initialId }: { initialId: number | null }) {
  const [items, setItems] = useState<ConceptCardRow[] | null>(null);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(initialId);

  const load = () => settled().then(() => api.get<ConceptCardRow[]>('/concept_cards')).then(setItems)
    .catch(e => { setItems(x => x ?? []); notify(`Could not load concepts: ${(e as Error).message}. If the server was running before this update, restart it.`); });
  useEffect(() => { load(); }, []);

  const closed = () => {
    setOpenId(null);
    if (initialId) navigate('concepts'); // it was opened from a #/concepts/:id link (e.g. search)
    else load(); // pick up a changed heading or word count
  };

  const cards = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items || []).filter(c => !needle || c.title.toLowerCase().includes(needle) || c.preview.toLowerCase().includes(needle));
  }, [items, q]);
  const n = items?.length ?? 0;

  return (
    <div className="anth">
      <header className="anth-head">
        <div className="anth-eyebrow">Concepts</div>
        <h2 className="anth-title">Ideas I've learned, <em>in my own words.</em></h2>
        <p className="anth-lede">{items === null ? ' ' : n === 0 ? 'A place for the things that finally clicked.' : `${n} ${n === 1 ? 'concept' : 'concepts'}.`}</p>
      </header>

      {n > 3 && (
        <div className="anth-toolbar">
          <div className="anth-search">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input aria-label="Search concepts" placeholder="Search concepts…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>
      )}

      {items === null ? <div className="empty">Loading…</div> : (
        <div className="cgrid">
          {!q.trim() && <NewCard onCreated={id => { setOpenId(id); load(); }} />}
          {cards.map((c, i) => (
            <button key={c.id} className="ccard" style={{ '--i': Math.min(i, 12) } as React.CSSProperties} onClick={() => setOpenId(c.id)}>
              <span className="ccard-num">{String(n - items.indexOf(c)).padStart(2, '0')}</span>
              <h3 className="ccard-title">{c.title || 'Untitled'}</h3>
              <span className="ccard-foot">
                <span>{c.words ? `${c.words} words` : 'No details yet'} · {when(c.updated_at)}</span>
                <span className="ccard-go" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
              </span>
            </button>
          ))}
          {n > 0 && !cards.length && <div className="cgrid-empty">Nothing matches “{q.trim()}”.</div>}
        </div>
      )}

      {openId !== null && <ConceptPanel key={openId} id={openId} onClose={closed} />}
    </div>
  );
}

function NewCard({ onCreated }: { onCreated: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const cancel = () => { setOpen(false); setTitle(''); };
  const create = async () => {
    const t = title.trim();
    if (!t) return;
    try { const { id } = await api.post<{ id: number }>('/concept_cards', { title: t }); cancel(); onCreated(id); }
    catch (e) { notify((e as Error).message); }
  };

  if (!open) {
    return (
      <button className="ccard ccard-new" onClick={() => setOpen(true)}>
        <span className="ccard-plus" aria-hidden="true">+</span>
        <span className="ccard-new-label">New concept</span>
      </button>
    );
  }
  return (
    <div className="ccard ccard-new open">
      <label htmlFor="nc-title">Heading</label>
      <input id="nc-title" autoFocus placeholder="e.g. Superposition" value={title} onChange={e => setTitle(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') create(); if (e.key === 'Escape') cancel(); }} />
      <div className="ccard-new-actions">
        <button className="anth-btn" onClick={create} disabled={!title.trim()}>Create</button>
        <button className="anth-btn ghost" onClick={cancel}>Cancel</button>
      </div>
    </div>
  );
}

/** One concept, opened over the grid: its heading and a Markdown details body. */
function ConceptPanel({ id, onClose }: { id: number; onClose: () => void }) {
  const { doc: c, missing, status, set, flush } = useDoc<ConceptCard>(`/concept_cards/${id}`);
  const close = () => { flush(); onClose(); };

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.lightbox')) return;
      const t = e.target as HTMLElement;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') return; // there, Esc just stops editing
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const remove = async () => { await api.del(`/concept_cards/${id}`); onClose(); };

  return (
    <div className="cpanel-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="cpanel anth" role="dialog" aria-modal="true" aria-label={c?.title || 'Concept'}>
        <div className="cpanel-top">
          <span className={'save-state' + (status === 'error' ? ' err' : '')} role="status">
            {status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved, retrying…' : c ? `Saved · added ${when(c.created_at)}` : ''}
          </span>
          <button className="cpanel-close" aria-label="Close" onClick={close}>×</button>
        </div>
        {missing ? <div className="empty">That concept no longer exists.</div>
          : !c ? <div className="empty">Loading…</div> : (
            <div className="anth-doc">
              <TitleArea label="Heading" value={c.title} onChange={v => set('title', v)} />
              <DocSection id="details" label="Details"
                hint={'Write about it here. Markdown works, and you can paste, drop or insert images.\n'}
                value={c.body_md} onChange={v => set('body_md', v)} />
              <DeleteButton label="Delete concept" onDelete={remove} />
            </div>
          )}
      </div>
    </div>
  );
}
