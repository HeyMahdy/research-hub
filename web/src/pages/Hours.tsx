import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, settled, trackSave } from '../api';
import type { HourEntry, HourMilestone, HoursData, HourWork } from '../types';
import { grow } from '../util';

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 864e5);

/** "1.5", "1:30", "90m", "1h 30m", "2h" → minutes (null if unreadable). A bare number is hours. */
export function parseDuration(s: string): number | null {
  const v = s.trim().toLowerCase();
  if (!v) return null;
  let m: RegExpMatchArray | null;
  if ((m = v.match(/^(\d+):([0-5]?\d)$/))) return +m[1] * 60 + +m[2];
  if ((m = v.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/)) && (m[1] || m[2])) return Math.round((+(m[1] || 0)) * 60 + +(m[2] || 0));
  if (/^\d*\.?\d+$/.test(v)) return Math.round(parseFloat(v) * 60);
  return null;
}
const fmtDur = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`; };
const fmtHours = (min: number) => { const h = min / 60; return (Number.isInteger(h) ? h : h.toFixed(1)) + ' h'; };
const durInput = (min: number) => (min % 60 ? fmtDur(min) : String(min / 60));

const WORK: [keyof HourWork, string, string][] = [
  ['experiments', 'experiment', 'experiments'], ['findings', 'finding', 'findings'], ['papers', 'paper added', 'papers added'],
  ['concepts', 'concept', 'concepts'], ['notes', 'note', 'notes'], ['ideas', 'idea', 'ideas'], ['tasks', 'task done', 'tasks done'],
];
function WorkChips({ w }: { w: HourWork | null }) {
  const items = w ? WORK.filter(([k]) => w[k] > 0) : [];
  if (!items.length) return <div className="muted">Nothing added elsewhere in the hub during this stretch.</div>;
  return <div className="hours-work">{items.map(([k, one, many]) => <span key={k} className="tag"><b>{w![k]}</b> {w![k] === 1 ? one : many}</span>)}</div>;
}

function Reflection({ hours, initial, reached }: { hours: number; initial: string; reached: boolean }) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => setV(initial), [initial]);
  useLayoutEffect(() => grow(ref.current), [v]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = (text: string, now = false) => {
    clearTimeout(timer.current);
    const go = () => trackSave(api.put(`/hours/milestones/${hours}`, { reflection: text }));
    if (now) go(); else timer.current = window.setTimeout(go, 600);
  };
  return (
    <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
      <label htmlFor={`refl-${hours}`}>{reached ? `At ${hours} h: what do you know or can do now that you couldn't before?` : `Notes towards ${hours} h (you can write this as you go)`}</label>
      <textarea id={`refl-${hours}`} ref={ref} value={v} placeholder="Skills, intuitions, things that finally clicked, what still confuses you…"
        onChange={e => { setV(e.target.value); save(e.target.value); }} onBlur={e => save(e.target.value, true)} />
    </div>
  );
}

function Learned({ entries }: { entries: HourEntry[] }) {
  const notes = entries.filter(e => e.learned.trim());
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  return (
    <div style={{ marginTop: 12 }}>
      <button className="back" style={{ margin: 0 }} onClick={() => setOpen(o => !o)}>{open ? '▾' : '▸'} {notes.length} learning note{notes.length === 1 ? '' : 's'} from your sessions</button>
      {open && <ul className="hours-learned">{notes.map(e => <li key={e.id}><span className="muted">{e.date}</span> {e.learned}</li>)}</ul>}
    </div>
  );
}

function MilestoneCard({ m, entries, current, step }: { m: HourMilestone; entries: HourEntry[]; current?: boolean; step: number }) {
  const minutesIn = m.minutesIn ?? 0;
  const span = m.start ? daysBetween(m.start, m.reached ?? localDay()) + 1 : 0;
  return (
    <div className={'card hours-ms' + (current ? ' current' : '')}>
      <div className="hours-ms-head">
        <span className="hours-ms-num">{m.hours - step}–{m.hours} h</span>
        {current
          ? <span className="pill status-running">In progress · {fmtHours(minutesIn)} / {step} h</span>
          : <span className="pill status-done">Reached {m.reached}</span>}
      </div>
      <div className="muted" style={{ marginBottom: 10 }}>
        {m.start ? <>{m.start} → {m.reached ?? 'today'} · {span} day{span === 1 ? '' : 's'} · {m.sessions} session{m.sessions === 1 ? '' : 's'}</> : 'No sessions yet.'}
      </div>
      {current && <div className="hours-bar"><div style={{ width: `${(minutesIn / (step * 60)) * 100}%` }} /></div>}
      <WorkChips w={m.work} />
      <Learned entries={entries} />
      <Reflection hours={m.hours} initial={m.reflection} reached={!current} />
    </div>
  );
}

function EntryRow({ e, onChange, onDelete }: { e: HourEntry; onChange: (p: Partial<HourEntry>) => void; onDelete: () => void }) {
  const [dur, setDur] = useState(durInput(e.minutes));
  const [work, setWork] = useState(e.worked_on);
  const [learned, setLearned] = useState(e.learned);
  useEffect(() => { setDur(durInput(e.minutes)); setWork(e.worked_on); setLearned(e.learned); }, [e.minutes, e.worked_on, e.learned]);
  const commitDur = () => { const m = parseDuration(dur); if (!m || m > 1440) setDur(durInput(e.minutes)); else if (m !== e.minutes) onChange({ minutes: m }); };
  const blurOnEnter = (ev: React.KeyboardEvent<HTMLInputElement>) => { if (ev.key === 'Enter') ev.currentTarget.blur(); };
  return (
    <div className="hours-entry">
      <input type="date" className="meta-input" value={e.date} max={localDay()} aria-label="Date" onChange={ev => ev.target.value && onChange({ date: ev.target.value })} />
      <input className="meta-input hours-dur" value={dur} aria-label="Duration" title="e.g. 1.5, 1:30, 90m" onChange={ev => setDur(ev.target.value)} onBlur={commitDur} onKeyDown={blurOnEnter} />
      <div className="hours-entry-text">
        <input className="todo-text" value={work} placeholder="What you worked on" aria-label="Worked on" onChange={ev => setWork(ev.target.value)}
          onBlur={() => work.trim() !== e.worked_on && onChange({ worked_on: work.trim() })} onKeyDown={blurOnEnter} />
        <input className="todo-text hours-learned-input" value={learned} placeholder="What you learned (optional)" aria-label="Learned" onChange={ev => setLearned(ev.target.value)}
          onBlur={() => learned.trim() !== e.learned && onChange({ learned: learned.trim() })} onKeyDown={blurOnEnter} />
      </div>
      <button className="todo-del" aria-label="Delete session" title="Delete" onClick={() => { if (confirm('Delete this session?')) onDelete(); }}>×</button>
    </div>
  );
}

export default function Hours() {
  const [d, setD] = useState<HoursData | null>(null);
  const [error, setError] = useState('');
  const [date, setDate] = useState(localDay());
  const [dur, setDur] = useState('');
  const [work, setWork] = useState('');
  const [learned, setLearned] = useState('');
  const today = localDay();

  const load = () => settled().then(() => api.get<HoursData>('/hours')).then(setD).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);
  const run = (p: Promise<unknown>) => p.then(() => setError('')).catch(e => setError(e.message)).finally(load);

  const minutes = parseDuration(dur);
  const durBad = dur.trim() !== '' && (!minutes || minutes > 1440);
  const add = () => {
    if (!minutes || minutes > 1440) return;
    run(api.post('/hours', { date, minutes, worked_on: work, learned }));
    setDur(''); setWork(''); setLearned('');
  };
  const enter = (ev: React.KeyboardEvent) => { if (ev.key === 'Enter') add(); };

  if (!d) return <><h2>Research hours</h2>{error && <div className="notice" role="alert">{error}</div>}</>;

  const step = d.step, stepMin = step * 60;
  // Assign each session to the block its first minute falls in (oldest first), so a session that crosses a milestone counts towards the earlier one.
  const byBlock = new Map<number, HourEntry[]>();
  const crossed = new Map<number, number[]>(); // entry id → milestones it reached
  let cum = 0;
  for (const e of [...d.entries].reverse()) {
    const block = (Math.floor(cum / stepMin) + 1) * step;
    (byBlock.get(block) ?? byBlock.set(block, []).get(block)!).push(e);
    const hit: number[] = [];
    for (let k = Math.floor(cum / stepMin) + 1; k * stepMin <= cum + e.minutes; k++) hit.push(k * step);
    if (hit.length) crossed.set(e.id, hit);
    cum += e.minutes;
  }

  const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const weekMin = d.entries.filter(e => e.date >= localDay(monday)).reduce((s, e) => s + e.minutes, 0);
  const days = new Set(d.entries.map(e => e.date)).size;
  const toGo = d.current.hours * 60 - d.totalMinutes;
  const pace = d.milestones.map(m => ({ hours: m.hours, days: m.start ? daysBetween(m.start, m.reached!) + 1 : 0 }));
  const maxPace = Math.max(1, ...pace.map(p => p.days));

  return (
    <>
      <h2>Research hours</h2>
      <div className="stats">
        <div className="stat"><b>{fmtHours(d.totalMinutes)}</b>Total logged</div>
        <div className="stat"><b>{fmtHours(toGo)}</b>to {d.current.hours} h</div>
        <div className="stat"><b>{fmtHours(weekMin)}</b>This week</div>
        <div className="stat"><b>{days ? fmtHours(Math.round(d.totalMinutes / days)) : '0 h'}</b>Per day worked ({days} day{days === 1 ? '' : 's'})</div>
      </div>

      <div className="card">
        <div className="row">
          <div style={{ flex: '0 0 160px' }}><label htmlFor="h-date">Date</label>
            <input id="h-date" type="date" value={date} max={today} onChange={e => setDate(e.target.value || today)} /></div>
          <div style={{ flex: '0 0 120px' }}><label htmlFor="h-dur">Hours</label>
            <input id="h-dur" placeholder="1.5 or 1:30" value={dur} aria-invalid={durBad} style={durBad ? { borderColor: '#B42318' } : undefined}
              onChange={e => setDur(e.target.value)} onKeyDown={enter} /></div>
          <div style={{ flex: '3 1 260px' }}><label htmlFor="h-work">Worked on</label>
            <input id="h-work" placeholder="Read the IOI paper, ran probe sweep…" value={work} onChange={e => setWork(e.target.value)} onKeyDown={enter} /></div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <div style={{ flex: '1 1 300px' }}><label htmlFor="h-learned">What I learned (optional)</label>
            <input id="h-learned" placeholder="One line on what clicked or what you now understand" value={learned} onChange={e => setLearned(e.target.value)} onKeyDown={enter} /></div>
          <button className="btn" onClick={add} disabled={!minutes || minutes > 1440}>Log session</button>
        </div>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}

      <h3>Milestones</h3>
      <p className="muted" style={{ marginTop: -4 }}>Every {step} hours is a milestone. Each one shows what you produced in the hub during that stretch and what you noted learning. Write a reflection when you reach it.</p>
      <MilestoneCard m={d.current} entries={byBlock.get(d.current.hours) ?? []} current step={step} />
      {[...d.milestones].reverse().map(m => <MilestoneCard key={m.hours} m={m} entries={byBlock.get(m.hours) ?? []} step={step} />)}

      {pace.length > 1 && (
        <div className="card">
          <h3>Days to put in each {step} h</h3>
          {pace.map(p => (
            <div key={p.hours} className="bar-row">
              <span className="bar-label">{p.hours - step}–{p.hours} h</span>
              <div className="bar-track"><div className="bar" style={{ width: `${(p.days / maxPace) * 100}%` }} /></div>
              <span className="bar-value">{p.days} d</span>
            </div>
          ))}
        </div>
      )}

      <h3>Log</h3>
      <div className="card">
        {d.entries.length ? d.entries.map(e => (
          <div key={e.id}>
            {crossed.get(e.id)?.map(h => <div key={h} className="hours-flag">Reached {h} h</div>)}
            <EntryRow e={e} onChange={p => { setD(x => x && { ...x, entries: x.entries.map(y => (y.id === e.id ? { ...y, ...p } : y)) }); run(api.patch(`/hours/${e.id}`, p)); }}
              onDelete={() => run(api.del(`/hours/${e.id}`))} />
          </div>
        )) : <div className="empty">No sessions yet. Log your first one above.</div>}
      </div>
    </>
  );
}
