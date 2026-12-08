// The shared "document" page pieces used by experiments, papers and findings.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api, trackSave, uploadImage } from '../api';
import { renderMarkdown, toggleTask } from '../markdown';
import { grow, linkName, notify, openLightbox, useTwice } from '../util';
import { navigate } from '../router';

export type Link = { id: number; url: string };
type SaveStatus = 'saved' | 'saving' | 'error';

/** Loads a document and autosaves field changes (debounced). Flushes on navigation and page close. */
export function useDoc<T extends { links: Link[] }>(path: string) {
  const [doc, setDoc] = useState<T | null>(null);
  const [missing, setMissing] = useState(false);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const pending = useRef<Record<string, unknown>>({});
  const timer = useRef<number>(undefined);
  const pathRef = useRef(path);

  const flush = useCallback((keepalive = false) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const body = pending.current;
    if (!Object.keys(body).length) return;
    pending.current = {};
    const target = pathRef.current;
    setStatus('saving');
    trackSave(api.patch(target, body, { keepalive }))
      .then(() => { if (!Object.keys(pending.current).length) setStatus('saved'); })
      .catch(() => {
        pending.current = { ...body, ...pending.current };
        setStatus('error');
        timer.current = window.setTimeout(() => flush(), 3000);
      });
  }, []);

  useEffect(() => {
    pathRef.current = path;
    let alive = true;
    setDoc(null); setMissing(false); setStatus('saved');
    api.get<T>(path).then(d => alive && setDoc(d)).catch(() => alive && setMissing(true));
    const onUnload = () => flush(true);
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    return () => {
      alive = false;
      flush(true); // navigating away: save now
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
    };
  }, [path, flush]);

  const set = useCallback((field: string, value: unknown, immediate = false) => {
    setDoc(d => (d ? { ...d, [field]: value } : d));
    pending.current[field] = value;
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush(), immediate ? 0 : 600);
  }, [flush]);

  const setLinks = useCallback((links: Link[]) => setDoc(d => (d ? { ...d, links } : d)), []);
  return { doc, missing, status, set, setLinks, flush };
}

export function DocTop({ back, onBack, status }: { back: string; onBack: () => void; status: SaveStatus }) {
  return (
    <div className="doc-top">
      <button className="back" onClick={onBack}>← {back}</button>
      <span className={'save-state' + (status === 'error' ? ' err' : '')} role="status">
        {status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved, retrying…' : 'Saved'}
      </span>
    </div>
  );
}

export function TitleArea({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => grow(ref.current), [value]);
  useEffect(() => {
    const on = () => grow(ref.current);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return (
    <textarea ref={ref} className="doc-title doc-title-area" aria-label={label} placeholder={placeholder} rows={1} value={value}
      onChange={e => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
  );
}

export function LinksRow({ ownerType, ownerId, links, onChange, placeholder }:
  { ownerType: string; ownerId: number; links: Link[]; onChange: (l: Link[]) => void; placeholder: string }) {
  const [url, setUrl] = useState('');
  const add = async () => {
    const u = url.trim();
    if (!u) return;
    try {
      const l = await api.post<Link>('/links', { owner_type: ownerType, owner_id: ownerId, url: u });
      onChange([...links, l]);
      setUrl('');
    } catch (e) { notify((e as Error).message); }
  };
  const remove = async (id: number) => {
    await api.del(`/links/${id}`);
    onChange(links.filter(l => l.id !== id));
  };
  return (
    <div className="doc-links">
      {links.map(l => (
        <span className="link-chip" key={l.id}>
          <a href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>{linkName(l.url)} ↗</a>
          <button aria-label="Remove link" onClick={() => remove(l.id)}>×</button>
        </span>
      ))}
      <span className="link-add">
        <input aria-label="Add a link" placeholder={placeholder} value={url} onChange={e => setUrl(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') add(); }} />
        <button className="btn small secondary" onClick={add}>Add link</button>
      </span>
    </div>
  );
}

let uploadSeq = 0;

/** A heading followed by Markdown: click to edit in place, click outside to see it rendered. */
export function DocSection({ id, label, hint, value, onChange, heading }:
  { id: string; label: string; hint: string; value: string; onChange: (v: string) => void; heading?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  useLayoutEffect(() => { if (editing) grow(taRef.current); }, [editing, value]);
  useEffect(() => {
    if (!editing) return;
    const t = taRef.current;
    if (t) { t.focus(); t.selectionStart = t.selectionEnd = t.value.length; }
    const outside = (e: PointerEvent) => {
      if (sectionRef.current && !sectionRef.current.contains(e.target as Node)) setEditing(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [editing]);

  const insertImages = async (files: File[]) => {
    const imgs = files.filter(f => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const t = taRef.current;
    let pos = t && editing ? t.selectionStart : valueRef.current.length;
    const holders = imgs.map(f => {
      const name = (f.name || 'image').replace(/[[\]]/g, '') || 'image';
      return { f, name, holder: `![Uploading ${name}…](uploading:${++uploadSeq})` };
    });
    const snippet = holders.map(h => `\n${h.holder}\n`).join('');
    const v = valueRef.current;
    onChange(v.slice(0, pos) + snippet + v.slice(pos));
    pos += snippet.length;
    requestAnimationFrame(() => { if (taRef.current) taRef.current.selectionStart = taRef.current.selectionEnd = pos; });
    for (const h of holders) {
      try {
        const { url } = await uploadImage(h.f);
        onChange(valueRef.current.replace(h.holder, `![${h.name}](${url})`));
      } catch (e) {
        onChange(valueRef.current.replace(h.holder + '\n', '').replace(h.holder, ''));
        notify(`Could not upload ${h.name}: ${(e as Error).message}`);
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); insertImages(files); }
  };
  const onDrop = (e: React.DragEvent) => {
    const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    insertImages(files);
  };

  const onViewClick = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('a')) return;
    if (el instanceof HTMLImageElement) { openLightbox(el.src); return; }
    if (el instanceof HTMLInputElement && el.classList.contains('task')) {
      onChange(toggleTask(value, Number(el.dataset.line)));
      return;
    }
    if (window.getSelection()?.toString()) return; // selecting text to copy, not editing
    setEditing(true);
  };

  return (
    <section className="doc-section" id={`s-${id}`} ref={sectionRef} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
      {heading ?? <h3 className="doc-h">{label}</h3>}
      {editing ? (
        <>
          <textarea ref={taRef} className="doc-edit" placeholder={hint} value={value}
            onChange={e => onChange(e.target.value)} onPaste={onPaste}
            onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }} />
          <div className="muted doc-help">
            Markdown · paste or drop images · click outside to finish
            <button className="link-btn" onMouseDown={e => e.preventDefault()} onClick={() => fileRef.current?.click()}>Insert image</button>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden
              onChange={e => { insertImages([...(e.target.files || [])]); e.target.value = ''; }} />
          </div>
        </>
      ) : value.trim() ? (
        <div className="prose doc-view" title="Click to edit" onClick={onViewClick}
          dangerouslySetInnerHTML={{ __html: renderMarkdown(value) }} />
      ) : (
        <div className="empty-note doc-view" onClick={() => setEditing(true)}>{hint.split('\n')[0]}</div>
      )}
    </section>
  );
}

export function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  const [text, click] = useTwice(label, onDelete);
  return <div style={{ marginTop: 40 }}><button className="btn small danger" onClick={click}>{text}</button></div>;
}

export function NotFound({ what, back }: { what: string; back: string }) {
  return (
    <div className="doc">
      <button className="back" onClick={() => navigate(back)}>← Back</button>
      <div className="empty">That {what} no longer exists.</div>
    </div>
  );
}

export function Loading() { return <div className="doc"><div className="empty">Loading…</div></div>; }

export function Tags({ tags }: { tags: string }) {
  const list = (tags || '').split(',').map(t => t.trim()).filter(Boolean);
  return list.length ? <div>{list.map((t, i) => <span className="tag" key={i}>{t}</span>)}</div> : null;
}

export function Pill({ status, children }: { status: string; children?: ReactNode }) {
  return <span className={`pill status-${status}`}>{children ?? status}</span>;
}
