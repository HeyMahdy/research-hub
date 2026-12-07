import { useEffect, useState } from 'react';
import { api, settled } from '../api';
import { navigate } from '../router';
import { ExpListItem } from '../components/Rows';
import { DeleteButton, DocSection, DocTop, LinksRow, Loading, NotFound, TitleArea, useDoc } from '../components/Doc';
import { EXP_STATUS, type ExpRow, type Experiment } from '../types';
import { notify } from '../util';

export function ExperimentList() {
  const [rows, setRows] = useState<ExpRow[] | null>(null);
  const [title, setTitle] = useState('');
  useEffect(() => { settled().then(() => api.get<ExpRow[]>('/experiments')).then(setRows); }, []);
  const add = async () => {
    const t = title.trim();
    if (!t) return;
    try { const { id } = await api.post<{ id: number }>('/experiments', { title: t }); navigate(`experiments/${id}`); }
    catch (e) { notify((e as Error).message); }
  };
  return (
    <>
      <h2>Experiments</h2>
      <div className="card">
        <div className="row">
          <div><label htmlFor="ne-title">New experiment title</label>
            <input id="ne-title" placeholder="e.g. Probe on text-stripped transcripts" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
          <button className="btn" onClick={add}>Add experiment</button>
        </div>
      </div>
      <div className="card" style={{ padding: '4px 20px' }}>
        {rows === null ? <div className="empty">Loading…</div> : rows.length ? rows.map(e => <ExpListItem key={e.id} e={e} />) : <div className="empty">No experiments yet.</div>}
      </div>
    </>
  );
}

const EXP_DOCS: [keyof Experiment & string, string, string][] = [
  ['details_md', 'Experiment details', 'Write everything here: model, layers, dataset, hypothesis, setup, seeds…\n\nTip: use ### for sub-headings and - for lists.'],
  ['results_md', 'Results', 'Paste or drop plots and screenshots here, and write what they show.\n\nTables work too:\n| layer | AUROC |\n|---|---|\n| 14 | 0.87 |'],
];

export function ExperimentDoc({ id }: { id: number }) {
  const { doc: e, missing, status, set, setLinks } = useDoc<Experiment>(`/experiments/${id}`);
  if (missing) return <NotFound what="experiment" back="experiments" />;
  if (!e) return <Loading />;
  const remove = async () => { await api.del(`/experiments/${id}`); navigate('experiments'); };
  return (
    <div className="doc">
      <DocTop back="All experiments" onBack={() => navigate('experiments')} status={status} />
      <TitleArea label="Experiment title" value={e.title} onChange={v => set('title', v)} />
      <div className="doc-meta">
        <span className="code" style={{ margin: 0 }}>{e.code}</span>
        <select className={`pill status-${e.status}`} aria-label="Status" value={e.status} onChange={ev => set('status', ev.target.value, true)}>
          {EXP_STATUS.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <input type="date" className="doc-date" aria-label="Date" value={e.date} onChange={ev => set('date', ev.target.value, true)} />
      </div>
      <LinksRow ownerType="experiment" ownerId={e.id} links={e.links} onChange={setLinks} placeholder="Paste a GitHub or notebook link…" />
      {EXP_DOCS.map(([k, label, hint]) => (
        <DocSection key={k} id={k} label={label} hint={hint} value={e[k] as string} onChange={v => set(k, v)} />
      ))}
      <DeleteButton label="Delete experiment" onDelete={remove} />
    </div>
  );
}
