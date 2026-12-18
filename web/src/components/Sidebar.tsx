import { navigate } from '../router';
import { useTwice } from '../util';

const ICONS: Record<string, string> = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  experiments: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/>',
  findings: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
  reading: '<path d="M4 19V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13"/>',
  ideas: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  review: '<path d="M2 5.5A1.5 1.5 0 0 1 3.5 4H9a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5h-6A1.5 1.5 0 0 1 2 16z"/><path d="M22 5.5A1.5 1.5 0 0 0 20.5 4H15a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5h6a1.5 1.5 0 0 0 1.5-1.5z"/>',
  todos: '<path d="m4 6 1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9"/>',
  hours: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M10 2h4"/>',
  notes: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  links: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  concepts: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><path d="M17.25 14v6.5M14 17.25h6.5"/>',
  map: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><circle cx="12" cy="10" r="2"/><path d="M7 6.8 10.2 9M17 6.8 13.8 9M12 12v4"/>',
};
export const SECTIONS: [string, string][] = [
  ['dashboard', 'Dashboard'], ['experiments', 'Experiments'], ['findings', 'Findings'],
  ['reading', 'Reading list'], ['review', 'Literature review'], ['ideas', 'Ideas'], ['todos', 'To-do'], ['hours', 'Hours'], ['notes', 'Notes'], ['links', 'Links'], ['concepts', 'Concepts'], ['map', 'Concept map'],
];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export default function Sidebar({ section, onSearch, onReset }: { section: string; onSearch: () => void; onReset: () => void }) {
  const [resetLabel, resetClick] = useTwice('Reset to sample data', onReset);
  return (
    <nav>
      <div className="brand">
        <div className="logo"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="8" r="2.5" /><circle cx="10" cy="18" r="2.5" /><path d="M8.2 7 15.6 7.6M7 8.3 9.3 15.6M16.6 10 11.8 16.3" /></svg></div>
        <div><b>Research hub</b><span>Mech interp · AI safety</span></div>
      </div>
      <div id="nav">
        {SECTIONS.map(([k, label]) => (
          <button key={k} className={section === k ? 'active' : ''} onClick={() => navigate(k)}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: ICONS[k] }} />
            {label}
          </button>
        ))}
      </div>
      <div className="tools">
        <button onClick={onSearch}>Search <span className="kbd">{isMac ? '⌘' : 'Ctrl'} K</span></button>
        <button className={section === 'backup' ? 'active' : ''} onClick={() => navigate('backup')}>Backup / restore</button>
        <button onClick={resetClick}>{resetLabel}</button>
      </div>
    </nav>
  );
}
