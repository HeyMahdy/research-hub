// Notes: many free-form Markdown pages, shown as a grid of cards. Each card opens its own page.
import { useEffect, useMemo, useState } from 'react';
import { api, settled } from '../api';
import { navigate } from '../router';
import { DeleteButton, DocSection, DocTop, Loading, NotFound, TitleArea, useDoc } from '../components/Doc';
import type { Note, NoteRow } from '../types';
import { notify, shortDate } from '../util';

// Kept between visits, like the reading list.
const view = { q: '' };

export function NotesList() {
  const [items, setItems] = useState<NoteRow[] | null>(null);
  const [q, setQ] = useState(view.q);
  useEffect(() => {
    settled().then(() => api.get<NoteRow[]>('/notes')).then(setItems)
      .catch(e => { setItems([]); notify(`Could not load notes: ${(e as Error).message}. If the server was running before this update, restart it.`); });
  }, []);
  useEffect(() => { view.q = q; }, [q]);

  const cards = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items || []).filter(n => !needle || n.title.toLowerCase().includes(needle) || n.preview.toLowerCase().includes(needle));
  }, [items, q]);
  const n = items?.length ?? 0;

  const create = async () => {
    try { const { id } = await api.post<{ id: number }>('/notes', {}); navigate(`notes/${id}`); }
    catch (e) { notify((e as Error).message); }
  };

  return (
    <div className="anth">
      <header className="anth-head">
        <div className="anth-eyebrow">Notes</div>
        <h2 className="anth-title">Notes, <em>half-thoughts and scraps.</em></h2>
        <p className="anth-lede">{items === null ? ' ' : n === 0 ? 'Nothing written yet. Start a note and dump anything in it.' : `${n} ${n === 1 ? 'note' : 'notes'}.`}</p>
      </header>

      {n > 3 && (
        <div className="anth-toolbar">
          <div className="anth-search">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input aria-label="Search notes" placeholder="Search notes…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>
      )}

      {items === null ? <div className="empty">Loading…</div> : (
        <div className="cgrid">
          {!q.trim() && (
            <button className="ccard ccard-new" onClick={create}>
              <span className="ccard-plus" aria-hidden="true">+</span>
              <span className="ccard-new-label">New note</span>
            </button>
          )}
          {cards.map((note, i) => (
            <a key={note.id} className="ccard" href={`#/notes/${note.id}`} style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
              <h3 className={'ccard-title' + (note.title ? '' : ' untitled')}>{note.title || 'Untitled note'}</h3>
              {note.preview ? <p className="ccard-preview">{note.preview}</p> : <p className="ccard-preview faint">Empty</p>}
              <span className="ccard-foot">
                <span>{note.words ? `${note.words} words` : 'No text yet'} · {shortDate(note.updated_at)}</span>
                <span className="ccard-go" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
              </span>
            </a>
          ))}
          {n > 0 && !cards.length && <div className="cgrid-empty">Nothing matches “{q.trim()}”.</div>}
        </div>
      )}
    </div>
  );
}

/** One note on its own page: a heading and a Markdown body (images by paste, drop or Insert image). */
export function NoteDoc({ id }: { id: number }) {
  const { doc: note, missing, status, set } = useDoc<Note>(`/notes/${id}`);
  if (missing) return <NotFound what="note" back="notes" />;
  if (!note) return <Loading />;
  const remove = async () => { await api.del(`/notes/${id}`); navigate('notes'); };
  return (
    <div className="doc anth anth-doc anth-page">
      <DocTop back="All notes" onBack={() => navigate('notes')} status={status} />
      <TitleArea label="Note title" placeholder="Untitled note" value={note.title} onChange={v => set('title', v)} />
      <div className="anth-doc-meta">Created {shortDate(note.created_at)} · Updated {shortDate(note.updated_at)}</div>
      <DocSection id="body" label="Note"
        heading={<></>}
        hint={'Write anything here: half-thoughts, snippets, links, todo lists.\nMarkdown, $maths$, - [ ] tasks and pasted images all work.'}
        value={note.body_md} onChange={v => set('body_md', v)} />
      <DeleteButton label="Delete note" onDelete={remove} />
    </div>
  );
}
