import { DocSection, DocTop, Loading, useDoc } from '../components/Doc';
import { navigate } from '../router';

type Notes = { body_md: string; links: [] };

/** A single free-form Markdown page for dumping random text. Autosaves like the other documents. */
export default function Notes() {
  const { doc, missing, status, set } = useDoc<Notes>('/notes');
  if (missing) return <div className="doc"><div className="empty">Could not load notes.</div></div>;
  if (!doc) return <Loading />;
  return (
    <div className="doc">
      <DocTop back="Dashboard" onBack={() => navigate('dashboard')} status={status} />
      <h2>Notes</h2>
      <DocSection id="notes" label="Scratchpad"
        hint={'Dump anything here: half-thoughts, snippets, links, todo lists.\nMarkdown, $maths$, - [ ] tasks and pasted images all work.'}
        value={doc.body_md} onChange={v => set('body_md', v)} />
    </div>
  );
}
