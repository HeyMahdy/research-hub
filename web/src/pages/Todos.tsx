import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Todo } from '../types';

type Filter = 'open' | 'done' | 'all';

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function dueLabel(due: string, today: string): [string, string] {
  if (!due) return ['', ''];
  if (due < today) return ['Overdue · ' + due, 'overdue'];
  if (due === today) return ['Today', 'today'];
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  if (due === localDay(tomorrow)) return ['Tomorrow', ''];
  return [due, ''];
}

function TodoItem({ t, today, onChange, onDelete }: {
  t: Todo; today: string; onChange: (patch: Partial<Todo>) => void; onDelete: () => void;
}) {
  const [text, setText] = useState(t.text);
  const [editDue, setEditDue] = useState(false);
  useEffect(() => setText(t.text), [t.text]);
  const commit = () => { const v = text.trim(); if (!v) setText(t.text); else if (v !== t.text) onChange({ text: v }); };
  const [label, cls] = dueLabel(t.due, today);
  return (
    <div className={'todo' + (t.done ? ' done' : '')}>
      <input type="checkbox" checked={t.done} aria-label={t.done ? 'Mark as not done' : 'Mark as done'} onChange={e => onChange({ done: e.target.checked })} />
      <input className="todo-text" value={text} aria-label="Task" onChange={e => setText(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(t.text); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); } }} />
      {editDue || !t.due
        ? <input type="date" className={'todo-due-input' + (t.due || editDue ? '' : ' empty-due')} value={t.due} aria-label="Due date" autoFocus={editDue}
            onChange={e => onChange({ due: e.target.value })} onBlur={() => setEditDue(false)} />
        : <button className={'todo-due ' + (t.done ? '' : cls)} title="Change due date" onClick={() => setEditDue(true)}>{label}</button>}
      <button className="todo-del" aria-label="Delete task" title="Delete" onClick={onDelete}>×</button>
    </div>
  );
}

export default function Todos() {
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [error, setError] = useState('');
  const today = localDay();

  const load = () => api.get<Todo[]>('/todos').then(setTodos).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  const run = (p: Promise<unknown>) => p.then(() => setError('')).catch(e => setError(e.message)).finally(load);
  const add = () => {
    const t = text.trim(); if (!t) return;
    setText(''); setDue('');
    run(api.post('/todos', { text: t, due }));
  };
  const change = (id: number, patch: Partial<Todo>) => {
    setTodos(ts => ts && ts.map(x => (x.id === id ? { ...x, ...patch } : x)));
    run(api.patch(`/todos/${id}`, patch));
  };
  const remove = (id: number) => {
    setTodos(ts => ts && ts.filter(x => x.id !== id));
    run(api.del(`/todos/${id}`));
  };
  const clearDone = () => run(api.post('/todos/clear-done'));

  const open = todos?.filter(t => !t.done) ?? [];
  const done = todos?.filter(t => t.done) ?? [];
  const shown = filter === 'open' ? open : filter === 'done' ? done : [...open, ...done];
  const overdue = open.filter(t => t.due && t.due < today).length;

  return (
    <>
      <h2>To-do</h2>
      <div className="card"><div className="row">
        <div style={{ flex: '3 1 300px' }}><label htmlFor="nt-text">New task</label>
          <input id="nt-text" placeholder="Something to get done…" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
        <div style={{ flex: '0 0 170px' }}><label htmlFor="nt-due">Due (optional)</label>
          <input id="nt-due" type="date" value={due} onChange={e => setDue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} /></div>
        <button className="btn" onClick={add} disabled={!text.trim()}>Add task</button>
      </div></div>
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="todo-bar">
        <div className="filter" role="tablist">
          {([['open', `Open · ${open.length}`], ['done', `Done · ${done.length}`], ['all', 'All']] as [Filter, string][]).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
        {overdue > 0 && <span className="todo-overdue-count">{overdue} overdue</span>}
        {done.length > 0 && filter !== 'open' && <button className="btn small secondary" onClick={clearDone}>Clear done</button>}
      </div>
      <div className="card">
        {todos === null ? <div className="empty">Loading…</div> : shown.length ? shown.map(t => (
          <TodoItem key={t.id} t={t} today={today} onChange={p => change(t.id, p)} onDelete={() => remove(t.id)} />
        )) : <div className="empty">{filter === 'done' ? 'Nothing finished yet.' : filter === 'open' && done.length ? 'All done. Nice.' : 'No tasks yet.'}</div>}
      </div>
    </>
  );
}
