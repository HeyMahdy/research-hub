import { useEffect, useState } from 'react';

// Hash routes: #/dashboard, #/experiments, #/experiments/3, #/reading/2, #/findings/1, #/ideas, #/notes, #/notes/4, #/map, #/backup
export type Route = { section: string; id: number | null };

export function parseHash(): Route {
  const [section = 'dashboard', id] = location.hash.replace(/^#\/?/, '').split('/');
  return { section: section || 'dashboard', id: id ? Number(id) || null : null };
}

export function navigate(path: string) {
  const target = '#/' + path.replace(/^#?\/?/, '');
  if (location.hash !== target) location.hash = target;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => { setRoute(parseHash()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
