import { useEffect, useState } from 'react';
import { api } from '../api';
import { navigate } from '../router';
import type { Idea } from '../types';

export default function Ideas() {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [text, setText] = useState('');
  const load = () => api.get<Idea[]>('/ideas').then(setIdeas);
  useEffect(() => { load(); }, []);
  const add = async () => { const t = text.trim(); if (!t) return; await api.post('/ideas', { text: t }); setText(''); load(); };
  const del = async (id: number) => { await api.del(`/ideas/${id}`); load(); };
  const toExp = async (id: number) => { const r = await api.post<{ id: number }>(`/ideas/${id}/experiment`); navigate(`experiments/${r.id}`); };
  return (
    <>
      <h2>Ideas</h2>
      <div className="card"><div className="row">
        <div style={{ flex: '3 1 300px' }}><label htmlFor="ni-text">New idea</label>
          <input id="ni-text" placeholder="A question worth testing…" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
        <button className="btn" onClick={add}>Add idea</button>
      </div></div>
      <div className="card">
        {ideas === null ? <div className="empty">Loading…</div> : ideas.length ? ideas.map(i => (
          <div className="list-item" key={i.id}>
            <div><div>{i.text}</div><div className="muted">{i.date}</div></div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button className="btn small secondary" onClick={() => toExp(i.id)}>Turn into experiment</button>
              <button className="btn small danger" onClick={() => del(i.id)}>Delete</button>
            </div>
          </div>
        )) : <div className="empty">No ideas yet.</div>}
      </div>
    </>
  );
}
