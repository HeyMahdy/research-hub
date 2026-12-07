import { useEffect, useRef, useState } from 'react';
import { api, settled } from '../api';
import { notify, useTwice } from '../util';

export default function Backup({ onRestored }: { onRestored: () => void }) {
  const [dataDir, setDataDir] = useState('');
  const [zip, setZip] = useState<File | null>(null);
  const [json, setJson] = useState('');
  const [busy, setBusy] = useState('');
  const zipRef = useRef<HTMLInputElement>(null);
  useEffect(() => { api.get<{ dataDir: string }>('/health').then(h => setDataDir(h.dataDir)); }, []);

  const restoreZip = async () => {
    if (!zip) return notify('Choose a backup .zip first.');
    setBusy('zip');
    try {
      await settled();
      const fd = new FormData(); fd.append('file', zip);
      const r = await api.post<{ images: number; safety: string }>('/import', fd);
      setZip(null); if (zipRef.current) zipRef.current.value = '';
      onRestored();
      notify(`Restored (${r.images} images). Your previous data was saved as backups/${r.safety}.`);
    } catch (e) { notify((e as Error).message); } finally { setBusy(''); }
  };
  const importJson = async () => {
    let data: unknown;
    try { data = JSON.parse(json); } catch { return notify('That text is not a valid backup.'); }
    setBusy('json');
    try {
      await settled();
      const r = await api.post<{ safety: string }>('/import-prototype', data);
      setJson('');
      onRestored();
      notify(`Imported the prototype data. Your previous data was saved as backups/${r.safety}.`);
    } catch (e) { notify((e as Error).message); } finally { setBusy(''); }
  };
  const [zipLabel, zipClick] = useTwice('Restore from this zip', restoreZip);
  const [jsonLabel, jsonClick] = useTwice('Import prototype backup', importJson);

  return (
    <>
      <h2>Backup / restore</h2>
      <div className="card">
        <h3>Export everything</h3>
        <p style={{ marginTop: 0 }}>Downloads one <code>.zip</code> with the database and all images. Keep it somewhere safe.</p>
        <p className="muted">Your data lives in <code>{dataDir || '…'}</code>. A copy of the database is also made automatically once a day in <code>backups/</code> (the last 14 are kept).</p>
        <a className="btn" href="/api/export" download style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Download backup (.zip)</a>
      </div>
      <div className="card">
        <h3>Restore from a backup zip</h3>
        <p style={{ marginTop: 0 }}>Replaces all current data with the backup. Your current data is saved to <code>backups/</code> first.</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <div><input ref={zipRef} type="file" accept=".zip,application/zip" aria-label="Backup zip" onChange={e => setZip(e.target.files?.[0] || null)} /></div>
          <button className="btn secondary" disabled={!!busy} onClick={zipClick}>{busy === 'zip' ? 'Restoring…' : zipLabel}</button>
        </div>
      </div>
      <div className="card">
        <h3>Import from the prototype</h3>
        <p style={{ marginTop: 0 }}>In the old <code>research-hub.html</code>, open <b>Backup / restore</b>, click <b>Copy</b>, and paste the text here (or choose a saved <code>.json</code> file). Images are turned into real files. This replaces all current data; your current data is saved to <code>backups/</code> first.</p>
        <textarea style={{ minHeight: 200, fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }} placeholder='{ "experiments": [ … ], "papers": [ … ], … }' value={json} onChange={e => setJson(e.target.value)} />
        <div className="row" style={{ marginTop: 10, alignItems: 'center' }}>
          <div><input type="file" accept=".json,application/json,text/plain" aria-label="Prototype JSON file" onChange={async e => { const f = e.target.files?.[0]; if (f) setJson(await f.text()); }} /></div>
          <button className="btn" disabled={!!busy || !json.trim()} onClick={jsonClick}>{busy === 'json' ? 'Importing…' : jsonLabel}</button>
        </div>
      </div>
    </>
  );
}
