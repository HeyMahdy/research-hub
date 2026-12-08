import { useEffect, useRef, useState } from 'react';

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function grow(t: HTMLTextAreaElement | null) {
  if (!t) return;
  t.style.height = 'auto';
  t.style.height = t.scrollHeight + 2 + 'px';
}

export const splitTags = (t: string) => (t || '').split(',').map(x => x.trim()).filter(Boolean);

export const wordCount = (texts: string[]) => texts.join(' ').split(/\s+/).filter(Boolean).length;

/** Friendly name for a link chip. */
export function linkName(u: string) {
  try {
    const x = new URL(u);
    const host = x.hostname.replace(/^www\./, '');
    if (host.includes('github')) return 'GitHub: ' + x.pathname.split('/').filter(Boolean).slice(0, 2).join('/');
    if (host.includes('colab')) return 'Colab notebook';
    if (/\.ipynb$/i.test(x.pathname)) return 'Notebook';
    const ax = /arxiv\.org$/.test(host) && /\/(?:abs|pdf|html)\/([\w.\-/]+?)(?:v\d+)?(?:\.pdf)?$/.exec(x.pathname);
    if (ax) return 'arXiv ' + ax[1];
    if (/\.pdf$/i.test(x.pathname)) return 'PDF · ' + host;
    return host;
  } catch {
    return u;
  }
}

/** Calls fn after `ms` of quiet. */
export function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Two-click confirmation like the prototype's twice(): returns [label, onClick]. */
export function useTwice(label: string, fn: () => void, armedLabel = 'Click again to confirm'): [string, () => void] {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [armed ? armedLabel : label, () => {
    if (armed) { clearTimeout(timer.current); setArmed(false); fn(); return; }
    setArmed(true);
    timer.current = window.setTimeout(() => setArmed(false), 3000);
  }];
}

export function openLightbox(src: string) {
  window.dispatchEvent(new CustomEvent('rh:lightbox', { detail: src }));
}
export function notify(text: string) {
  window.dispatchEvent(new CustomEvent('rh:notice', { detail: text }));
}

/** A SQLite UTC timestamp ("YYYY-MM-DD HH:MM:SS") as a short local date, e.g. "Dec 8" (year added if not this year). */
export function shortDate(ts: string) {
  const d = new Date(ts.replace(' ', 'T') + 'Z');
  if (isNaN(+d)) return ts.slice(0, 10);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
