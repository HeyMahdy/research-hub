import { navigate } from '../router';
import type { ExpRow, FindingRow, PaperRow } from '../types';
import { PAPER_STATUS } from '../types';
import { Pill, Tags } from './Doc';

export function ExpListItem({ e }: { e: ExpRow }) {
  return (
    <div className="list-item clickable" onClick={() => navigate(`experiments/${e.id}`)}>
      <div style={{ minWidth: 0 }}>
        <div><span className="code">{e.code}</span><span className="title">{e.title}</span></div>
        <div className="muted">
          {e.date}{e.links ? ` · ${e.links} link${e.links > 1 ? 's' : ''}` : ''}{e.preview ? ` · ${e.preview}` : ''}
        </div>
      </div>
      <Pill status={e.status} />
    </div>
  );
}

export function FindingListItem({ f }: { f: FindingRow }) {
  return (
    <div className="list-item clickable" onClick={() => navigate(`findings/${f.id}`)}>
      <div style={{ minWidth: 0 }}>
        <div className="title">{f.title}</div>
        <div className="muted">{f.date}{f.experiment_code ? ` · ${f.experiment_code}` : ''}</div>
        {f.preview && <div className="preview">{f.preview}</div>}
        <Tags tags={f.tags} />
      </div>
    </div>
  );
}

export function PaperListItem({ p }: { p: PaperRow }) {
  return (
    <div className="paper-row clickable" onClick={() => navigate(`reading/${p.id}`)}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="title" style={{ fontSize: 15 }}>{p.title}</div>
        <div className="muted">{p.venue}{p.year ? ` · ${p.year}` : ''} · {p.words} words of notes</div>
        {p.preview ? <div className="preview">{p.preview}</div> : <div className="preview empty-note">No notes yet</div>}
        <Tags tags={p.tags} />
      </div>
      <Pill status={p.status}>{PAPER_STATUS[p.status]}</Pill>
    </div>
  );
}
