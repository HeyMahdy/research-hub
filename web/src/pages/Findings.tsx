import { useEffect, useState } from 'react';
import { api, settled } from '../api';
import { navigate } from '../router';
import { FindingListItem } from '../components/Rows';
import { DeleteButton, DocSection, DocTop, LinksRow, Loading, NotFound, TitleArea, useDoc } from '../components/Doc';
import type { ExpRow, Finding, FindingRow } from '../types';
import { notify } from '../util';

function useExperiments() {
  const [exps, setExps] = useState<ExpRow[]>([]);
  useEffect(() => { api.get<ExpRow[]>('/experiments').then(r => setExps([...r].reverse())); }, []);
  return exps;
}

export function FindingList() {
  const [rows, setRows] = useState<FindingRow[] | null>(null);
  const exps = useExperiments();
  const [title, setTitle] = useState(''), [exp, setExp] = useState(''), [tags, setTags] = useState('');
  useEffect(() => { settled().then(() => api.get<FindingRow[]>('/findings')).then(setRows); }, []);
  const add = async () => {
    const t = title.trim();
    if (!t) return;
    try { const { id } = await api.post<{ id: number }>('/findings', { title: t, experiment_id: exp || null, tags }); navigate(`findings/${id}`); }
    catch (e) { notify((e as Error).message); }
  };
  return (
    <>
      <h2>Findings</h2>
      <div className="card">
        <div className="field"><label htmlFor="nf-text">New finding (one-line claim)</label>
          <input id="nf-text" placeholder="e.g. The probe still works after removing the refusal direction" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
        <div className="row">
          <div><label htmlFor="nf-exp">From experiment</label>
            <select id="nf-exp" value={exp} onChange={e => setExp(e.target.value)}><option value="">None</option>
              {exps.map(e => <option key={e.id} value={e.id}>{e.code} · {e.title}</option>)}</select></div>
          <div><label htmlFor="nf-tags">Tags (comma separated)</label><input id="nf-tags" placeholder="e.g. probes, confound" value={tags} onChange={e => setTags(e.target.value)} /></div>
          <button className="btn" onClick={add}>Add finding</button>
        </div>
      </div>
      <div className="card" style={{ padding: '4px 20px' }}>
        {rows === null ? <div className="empty">Loading…</div> : rows.length ? rows.map(f => <FindingListItem key={f.id} f={f} />) : <div className="empty">No findings yet.</div>}
      </div>
    </>
  );
}

export function FindingDoc({ id }: { id: number }) {
  const { doc: f, missing, status, set, setLinks } = useDoc<Finding>(`/findings/${id}`);
  const exps = useExperiments();
  if (missing) return <NotFound what="finding" back="findings" />;
  if (!f) return <Loading />;
  const e = exps.find(x => x.id === f.experiment_id);
  const remove = async () => { await api.del(`/findings/${id}`); navigate('findings'); };
  return (
    <div className="doc">
      <DocTop back="All findings" onBack={() => navigate('findings')} status={status} />
      <TitleArea label="Finding" value={f.title} onChange={v => set('title', v)} />
      <div className="doc-meta">
        <input type="date" className="doc-date" aria-label="Date" value={f.date} onChange={ev => set('date', ev.target.value, true)} />
        <select className="meta-select" aria-label="Linked experiment" value={f.experiment_id ?? ''} onChange={ev => set('experiment_id', Number(ev.target.value) || null, true)}>
          <option value="">No experiment</option>
          {exps.map(x => <option key={x.id} value={x.id}>{x.code} · {x.title}</option>)}
        </select>
        {e && <a href={`#/experiments/${e.id}`} style={{ fontSize: 13 }}>Open {e.code} ↗</a>}
        <input className="meta-input" aria-label="Tags" placeholder="add tags…" size={Math.max(10, f.tags.length + 2)} value={f.tags} onChange={ev => set('tags', ev.target.value)} />
      </div>
      <LinksRow ownerType="finding" ownerId={f.id} links={f.links} onChange={setLinks} placeholder="Paste a link (notebook, plot, paper)…" />
      <DocSection id="body" label="Evidence & notes" hint="What shows this is true? Paste plots, write the numbers, note caveats and how sure you are." value={f.body_md} onChange={v => set('body_md', v)} />
      <DeleteButton label="Delete finding" onDelete={remove} />
    </div>
  );
}
