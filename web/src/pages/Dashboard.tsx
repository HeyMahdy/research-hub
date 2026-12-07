import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, settled, trackSave } from '../api';
import { ExpListItem, FindingListItem } from '../components/Rows';
import type { ExpRow, FindingRow } from '../types';
import { grow } from '../util';

type Dash = { question: string; counts: { experiments: number; findings: number; papers: number; papersRead: number; ideas: number }; experiments: ExpRow[]; findings: FindingRow[] };

export default function Dashboard() {
  const [d, setD] = useState<Dash | null>(null);
  const [q, setQ] = useState('');
  const timer = useRef<number>(undefined);
  const qRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { settled().then(() => api.get<Dash>('/dashboard')).then(x => { setD(x); setQ(x.question || ''); }); }, []);
  useLayoutEffect(() => grow(qRef.current), [q, d]);

  const saveQ = (v: string, now = false) => {
    clearTimeout(timer.current);
    const go = () => trackSave(api.put('/settings/question', { value: v }));
    if (now) go(); else timer.current = window.setTimeout(go, 500);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!d) return <h2>Dashboard</h2>;
  const c = d.counts;
  return (
    <>
      <h2>Dashboard</h2>
      <div className="hero">
        <label htmlFor="q">Current research question</label>
        <textarea id="q" ref={qRef} value={q} onChange={e => { setQ(e.target.value); saveQ(e.target.value); }} onBlur={e => saveQ(e.target.value, true)} />
      </div>
      <div className="stats">
        <a className="stat" href="#/experiments"><b>{c.experiments}</b>Experiments</a>
        <a className="stat" href="#/findings"><b>{c.findings}</b>Findings</a>
        <a className="stat" href="#/reading"><b>{c.papersRead} / {c.papers}</b>Papers read</a>
        <a className="stat" href="#/ideas"><b>{c.ideas}</b>Ideas</a>
      </div>
      <div className="cols">
        <div className="card" style={{ flexGrow: 2 }}>
          <h3>Recent experiments</h3>
          {d.experiments.length ? d.experiments.map(e => <ExpListItem key={e.id} e={e} />) : <div className="empty">No experiments yet.</div>}
        </div>
        <div className="card">
          <h3>Recent findings</h3>
          {d.findings.length ? d.findings.map(f => <FindingListItem key={f.id} f={f} />) : <div className="empty">No findings yet. Add one from an experiment or the Findings page.</div>}
        </div>
      </div>
    </>
  );
}
