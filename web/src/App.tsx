import { useEffect, useState } from 'react';
import { api, settled } from './api';
import { navigate, useRoute } from './router';
import Sidebar from './components/Sidebar';
import { Lightbox, SearchModal } from './components/Overlays';
import Dashboard from './pages/Dashboard';
import { ExperimentDoc, ExperimentList } from './pages/Experiments';
import { FindingDoc, FindingList } from './pages/Findings';
import { PaperDoc, ReadingList } from './pages/Reading';
import Ideas from './pages/Ideas';
import ConceptMap from './pages/ConceptMap';
import Backup from './pages/Backup';
import { NoteDoc, NotesList } from './pages/Notes';
import Links from './pages/Links';
import { Concepts } from './pages/Concepts';
import { ReviewDoc, ReviewList } from './pages/Review';
import Todos from './pages/Todos';
import Hours from './pages/Hours';

export default function App() {
  const route = useRoute();
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState(false);
  const [version, setVersion] = useState(0); // bumped after restore/reset so pages reload

  useEffect(() => { setNotice(''); }, [route.section, route.id]);
  useEffect(() => {
    const onNotice = (e: Event) => { setNotice((e as CustomEvent<string>).detail); window.scrollTo(0, 0); };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(s => !s); }
    };
    window.addEventListener('rh:notice', onNotice);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('rh:notice', onNotice); window.removeEventListener('keydown', onKey); };
  }, []);

  const reset = async () => {
    await settled();
    await api.post('/reset-sample');
    setVersion(v => v + 1);
    navigate('dashboard');
  };

  const { section, id } = route;
  let body;
  if (section === 'experiments') body = id ? <ExperimentDoc id={id} /> : <ExperimentList />;
  else if (section === 'findings') body = id ? <FindingDoc id={id} /> : <FindingList />;
  else if (section === 'reading') body = id ? <PaperDoc id={id} /> : <ReadingList />;
  else if (section === 'ideas') body = <Ideas />;
  else if (section === 'map') body = <ConceptMap />;
  else if (section === 'notes') body = id ? <NoteDoc id={id} /> : <NotesList />;
  else if (section === 'links') body = <Links />;
  else if (section === 'review') body = id ? <ReviewDoc id={id} /> : <ReviewList />;
  else if (section === 'todos') body = <Todos />;
  else if (section === 'hours') body = <Hours />;
  else if (section === 'concepts') body = <Concepts initialId={id} />;
  else if (section === 'backup') body = <Backup onRestored={() => setVersion(v => v + 1)} />;
  else body = <Dashboard />;

  return (
    <div className="layout">
      <Sidebar section={section} onSearch={() => setSearch(true)} onReset={reset} />
      <main>
        <div className={'wrap' + (section === 'map' || (section === 'review' && id) ? ' wide' : '')}>
          {notice && <div className="notice" role="status">{notice}</div>}
          <div key={`${section}/${id}/${version}`} style={{ display: 'contents' }}>{body}</div>
        </div>
      </main>
      <SearchModal open={search} onClose={() => setSearch(false)} />
      <Lightbox />
    </div>
  );
}
