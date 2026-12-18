import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { navigate } from '../router';

export function Lightbox() {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setSrc((e as CustomEvent<string>).detail);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setSrc(null); };
    window.addEventListener('rh:lightbox', on);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('rh:lightbox', on); window.removeEventListener('keydown', key); };
  }, []);
  if (!src) return null;
  return (
    <div className="lightbox" onClick={() => setSrc(null)} role="dialog" aria-label="Image">
      <img src={src} alt="" />
    </div>
  );
}

type Hit = { kind: string; id: number; title: string; snippet: string };
const KIND: Record<string, [string, (id: number) => string]> = {
  experiment: ['Experiment', id => `experiments/${id}`],
  paper: ['Paper', id => `reading/${id}`],
  finding: ['Finding', id => `findings/${id}`],
  idea: ['Idea', () => 'ideas'],
  note: ['Note', id => `notes/${id}`],
  bookmark: ['Link', () => 'links'],
  concept_card: ['Concept', id => `concepts/${id}`],
  lit_sheet: ['Lit review', id => `review/${id}`],
  todo: ['To-do', () => 'todos'],
  hour_log: ['Hours', () => 'hours'],
};

function Snippet({ text }: { text: string }) {
  // \u0001 … \u0002 mark matches (from SQLite's snippet()).
  const parts = text.replace(/\s+/g, ' ').split(/(\u0001[^\u0002]*\u0002)/);
  return <>{parts.map((p, i) => p.startsWith('\u0001') ? <mark key={i}>{p.slice(1, -1)}</mark> : <Fragment key={i}>{p}</Fragment>)}</>;
}

export function SearchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setQ(''); setHits([]); setSel(0); setTimeout(() => inputRef.current?.focus()); } }, [open]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(() => {
      if (!q.trim()) { setHits([]); return; }
      api.get<Hit[]>('/search?q=' + encodeURIComponent(q)).then(h => { if (alive) { setHits(h); setSel(0); } });
    }, 100);
    return () => { alive = false; clearTimeout(t); };
  }, [q, open]);

  if (!open) return null;
  const go = (h: Hit) => { onClose(); navigate(KIND[h.kind][1](h.id)); };
  return (
    <div className="search-backdrop" onMouseDown={onClose}>
      <div className="search-box" onMouseDown={e => e.stopPropagation()} role="dialog" aria-label="Search">
        <input ref={inputRef} placeholder="Search experiments, papers, findings, ideas and notes…" value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(hits.length - 1, s + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
            else if (e.key === 'Enter' && hits[sel]) go(hits[sel]);
          }} />
        {q.trim() && (
          <div className="search-results">
            {hits.length ? hits.map((h, i) => (
              <div key={h.kind + h.id} className={'search-hit' + (i === sel ? ' on' : '')} onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
                <div><span className="search-kind">{KIND[h.kind][0]}</span><span className="title">{h.title}</span></div>
                {h.snippet && <div className="muted"><Snippet text={h.snippet} /></div>}
              </div>
            )) : <div className="empty" style={{ padding: '12px 16px' }}>Nothing found.</div>}
          </div>
        )}
      </div>
    </div>
  );
}
