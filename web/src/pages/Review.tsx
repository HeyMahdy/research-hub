// Literature review: a plain spreadsheet. Papers are rows, columns are your own labels.
// Sheet tabs at the bottom, like Google Sheets. Click a cell and type; Enter / Tab / arrows move.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, settled, trackSave } from '../api';
import { navigate } from '../router';
import type { Sheet, SheetColumn, SheetRow, SheetTab } from '../types';
import { grow, notify } from '../util';

type Pos = { r: number; c: number };
type SaveStatus = 'saved' | 'saving' | 'error';
type RowData = { paper: string; cells: Record<string, string> };
const PAPER = 'paper';
const newColId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const PAPER_W_KEY = 'rh:sheet-paper-width';

/** #/review: open the first sheet (making one if there are none). */
export function ReviewList() {
  useEffect(() => {
    let alive = true;
    (async () => {
      await settled();
      let tabs = await api.get<SheetTab[]>('/lit/sheets');
      if (!tabs.length) tabs = [await api.post<SheetTab>('/lit/sheets', {})];
      if (!alive) return;
      history.replaceState(null, '', `#/review/${tabs[0].id}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    })().catch(e => notify(`Could not load sheets: ${(e as Error).message}. If the server was running before this update, restart it.`));
    return () => { alive = false; };
  }, []);
  return <div className="empty">Loading…</div>;
}

/** Loads a sheet and saves edits shortly after they stop. New rows get a temporary id until the server answers. */
function useSheet(id: number) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [missing, setMissing] = useState(false);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const ref = useRef<Sheet | null>(null);
  const dirtyRows = useRef(new Set<number>());
  const dirtySheet = useRef<Record<string, unknown>>({});
  const timer = useRef<number>(undefined);
  const tempSeq = useRef(-1);

  const put = (next: Sheet) => { ref.current = next; setSheet(next); };

  const flush = useCallback((keepalive = false) => {
    clearTimeout(timer.current);
    const s = ref.current;
    if (!s) return;
    const jobs: Promise<unknown>[] = [];
    if (Object.keys(dirtySheet.current).length) {
      jobs.push(api.patch(`/lit/sheets/${s.id}`, dirtySheet.current, { keepalive }));
      dirtySheet.current = {};
    }
    for (const rid of [...dirtyRows.current]) {
      if (rid < 0) continue; // still being created; saved once it has an id
      dirtyRows.current.delete(rid);
      const row = s.rows.find(r => r.id === rid);
      if (row) jobs.push(api.patch(`/lit/rows/${rid}`, { paper: row.paper, cells: row.cells }, { keepalive }));
    }
    if (!jobs.length) return;
    setStatus('saving');
    trackSave(Promise.all(jobs)).then(() => setStatus(dirtyRows.current.size ? 'saving' : 'saved'))
      .catch(() => { setStatus('error'); notify('Could not save the sheet. Is the server running?'); });
  }, []);

  const later = useCallback((ms = 500) => {
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush(), ms);
  }, [flush]);

  useEffect(() => {
    let alive = true;
    api.get<Sheet>(`/lit/sheets/${id}`).then(s => { if (alive) put(s); }).catch(() => alive && setMissing(true));
    const onHide = () => flush(true);
    window.addEventListener('pagehide', onHide);
    return () => { alive = false; flush(true); window.removeEventListener('pagehide', onHide); };
  }, [id, flush]);

  return {
    sheet, missing, status,
    setColumns(columns: SheetColumn[]) {
      if (!ref.current) return;
      put({ ...ref.current, columns });
      dirtySheet.current.columns = columns;
      later(0);
    },
    rename(name: string) {
      if (!ref.current) return;
      put({ ...ref.current, name });
      dirtySheet.current.name = name;
      later(0);
    },
    setRow(rowId: number, data: Partial<RowData>) {
      const s = ref.current;
      if (!s) return;
      put({ ...s, rows: s.rows.map(r => (r.id === rowId ? { ...r, ...data } : r)) });
      dirtyRows.current.add(rowId);
      later();
    },
    /** Add rows at the end, or at index `at`. Shown at once; saved in the background. */
    addRows(data: RowData[], at?: number) {
      const s = ref.current;
      if (!s || !data.length) return;
      const temps: SheetRow[] = data.map(d => ({ id: tempSeq.current--, paper: d.paper, cells: d.cells, position: 0 }));
      const rows = [...s.rows];
      rows.splice(at ?? rows.length, 0, ...temps);
      put({ ...s, rows });
      setStatus('saving');
      trackSave(api.post<SheetRow[]>(`/lit/sheets/${s.id}/rows`, { rows: data })).then(async created => {
        const cur = ref.current;
        if (!cur || cur.id !== s.id) return;
        const ids = new Map(temps.map((t, i) => [t.id, created[i].id]));
        put({ ...cur, rows: cur.rows.map(r => (ids.has(r.id) ? { ...r, id: ids.get(r.id)! } : r)) });
        for (const [t, real] of ids) if (dirtyRows.current.delete(t)) dirtyRows.current.add(real); // edits made meanwhile
        if (at != null) await api.post(`/lit/sheets/${s.id}/order`, { ids: ref.current!.rows.filter(r => r.id > 0).map(r => r.id) });
        setStatus('saved');
        flush();
      }).catch(e => { setStatus('error'); notify((e as Error).message); });
    },
    deleteRow(rowId: number) {
      const s = ref.current;
      if (!s || rowId < 0) return;
      put({ ...s, rows: s.rows.filter(r => r.id !== rowId) });
      dirtyRows.current.delete(rowId);
      trackSave(api.del(`/lit/rows/${rowId}`)).catch(e => notify((e as Error).message));
    },
  };
}

type MenuItem = [string, () => void, boolean?];

/** Small popup menu under a header. */
function Menu({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key); };
  }, [onClose]);
  return (
    <div className="sh-menu" ref={ref} role="menu" onMouseDown={e => e.stopPropagation()}>
      {items.map(([label, fn, danger]) => (
        <button key={label} role="menuitem" className={danger ? 'danger' : ''} onClick={() => { onClose(); fn(); }}>{label}</button>
      ))}
    </div>
  );
}

/** Text that becomes an input on double-click (column names, sheet names). */
function Rename({ value, placeholder, editing, setEditing, onDone }: {
  value: string; placeholder: string; editing: boolean; setEditing: (v: boolean) => void; onDone: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (editing) setDraft(value); }, [editing, value]);
  if (!editing) return <span className={'sh-name' + (value ? '' : ' sh-placeholder')} onDoubleClick={() => setEditing(true)}>{value || placeholder}</span>;
  return (
    <input className="sh-rename" autoFocus value={draft} placeholder={placeholder} aria-label={placeholder}
      onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)}
      onBlur={() => { onDone(draft.trim()); setEditing(false); }}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(false); }} />
  );
}

/** Sheet tabs along the bottom. */
function Tabs({ current, onRename }: { current: Sheet; onRename: (name: string) => void }) {
  const [tabs, setTabs] = useState<SheetTab[]>([]);
  const [menu, setMenu] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  useEffect(() => { api.get<SheetTab[]>('/lit/sheets').then(setTabs).catch(() => {}); }, [current.id]);
  const shown = tabs.map(t => (t.id === current.id ? { ...t, name: current.name } : t));

  const add = async () => {
    try { const t = await api.post<SheetTab>('/lit/sheets', {}); navigate(`review/${t.id}`); }
    catch (e) { notify((e as Error).message); }
  };
  const remove = async (t: SheetTab) => {
    if (!confirm(`Remove the sheet “${t.name || 'Untitled'}” and everything in it?`)) return;
    await settled();
    await api.del(`/lit/sheets/${t.id}`);
    const rest = tabs.filter(x => x.id !== t.id);
    if (t.id === current.id) navigate(rest.length ? `review/${rest[0].id}` : 'review');
    else setTabs(rest);
  };
  const rename = async (id: number, name: string) => {
    if (!name) return;
    if (id === current.id) { onRename(name); return; }
    await api.patch(`/lit/sheets/${id}`, { name });
    setTabs(ts => ts.map(t => (t.id === id ? { ...t, name } : t)));
  };

  return (
    <div className="sh-tabs">
      <button className="sh-tab-add" title="Add sheet" aria-label="Add sheet" onClick={add}>+</button>
      {shown.map(t => (
        <div key={t.id} className={'sh-tab' + (t.id === current.id ? ' on' : '')}
          onClick={() => { if (t.id !== current.id && renaming !== t.id) navigate(`review/${t.id}`); }}
          onContextMenu={e => { e.preventDefault(); setMenu(t.id); }}>
          <Rename value={t.name} placeholder="Sheet name" editing={renaming === t.id}
            setEditing={v => setRenaming(v ? t.id : null)} onDone={v => rename(t.id, v)} />
          <button className="sh-caret" aria-label="Sheet options" title="Sheet options" onClick={e => { e.stopPropagation(); setMenu(menu === t.id ? null : t.id); }}>▾</button>
          <button className="sh-x" aria-label="Remove sheet" title="Remove sheet" onClick={e => { e.stopPropagation(); remove(t); }}>×</button>
          {menu === t.id && (
            <Menu onClose={() => setMenu(null)} items={[['Rename', () => setRenaming(t.id)], ['Remove sheet', () => remove(t), true]]} />
          )}
        </div>
      ))}
    </div>
  );
}

export function ReviewDoc({ id }: { id: number }) {
  const s = useSheet(id);
  const { sheet } = s;
  const [sel, setSel] = useState<Pos>({ r: 0, c: 0 });
  const [edit, setEditState] = useState<string | null>(null); // draft while a cell is being edited
  const editRef = useRef<string | null>(null);
  const setEdit = (v: string | null) => { editRef.current = v; setEditState(v); };
  const [colMenu, setColMenu] = useState<number | null>(null);
  const [rowMenu, setRowMenu] = useState<number | null>(null);
  const [renamingCol, setRenamingCol] = useState<string | null>(null);
  const [paperW, setPaperW] = useState(() => Number(localStorage.getItem(PAPER_W_KEY)) || 280);
  const gridRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => { if (edit !== null) grow(taRef.current); }, [edit]);
  useEffect(() => { localStorage.setItem(PAPER_W_KEY, String(paperW)); }, [paperW]);

  if (s.missing) return <div className="empty">That sheet no longer exists. <a href="#/review">Open another</a></div>;
  if (!sheet) return <div className="empty">Loading…</div>;

  const cols: SheetColumn[] = [{ id: PAPER, name: 'Paper', width: paperW }, ...sheet.columns];
  const nRows = sheet.rows.length + 1; // a blank row at the bottom for the next paper
  const valueAt = (r: number, c: number) => {
    const row = sheet.rows[r];
    if (!row) return '';
    return cols[c].id === PAPER ? row.paper : row.cells[cols[c].id] || '';
  };
  const dataOf = (row: SheetRow): RowData => ({ paper: row.paper, cells: { ...row.cells } });
  const put = (data: RowData, colId: string, v: string) => { if (colId === PAPER) data.paper = v; else data.cells[colId] = v; };
  const write = (r: number, c: number, v: string) => {
    const row = sheet.rows[r];
    if (row) {
      if (v === valueAt(r, c)) return;
      const d = dataOf(row); put(d, cols[c].id, v); s.setRow(row.id, d);
    } else if (v.trim()) {
      const d: RowData = { paper: '', cells: {} }; put(d, cols[c].id, v); s.addRows([d]);
    }
  };
  const focusGrid = () => gridRef.current?.focus({ preventScroll: true });
  const move = (dr: number, dc: number) => setSel(p => {
    const next = { r: Math.max(0, Math.min(nRows - 1, p.r + dr)), c: Math.max(0, Math.min(cols.length - 1, p.c + dc)) };
    requestAnimationFrame(() => gridRef.current?.querySelector(`[data-cell="${next.r}-${next.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    return next;
  });
  /** Save the cell being edited (once). */
  const commit = () => {
    const v = editRef.current;
    if (v === null) return;
    setEdit(null);
    write(sel.r, sel.c, v);
  };
  const select = (p: Pos) => { commit(); setSel(p); focusGrid(); };

  const onGridKey = (e: React.KeyboardEvent) => {
    if (e.target !== gridRef.current) return;
    const k = e.key;
    const printable = k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (editRef.current !== null) { // the cell editor is opening: don't lose fast typing
      if (printable) { setEdit(editRef.current + k); e.preventDefault(); }
      return;
    }
    if (k === 'ArrowUp') move(-1, 0);
    else if (k === 'ArrowDown') move(1, 0);
    else if (k === 'ArrowLeft') move(0, -1);
    else if (k === 'ArrowRight') move(0, 1);
    else if (k === 'Tab') move(0, e.shiftKey ? -1 : 1);
    else if (k === 'Enter' || k === 'F2') setEdit(valueAt(sel.r, sel.c));
    else if (k === 'Delete' || k === 'Backspace') write(sel.r, sel.c, '');
    else if (printable) setEdit(k); // typing replaces the cell, like a spreadsheet
    else return;
    e.preventDefault();
  };
  const onEditKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setEdit(null); focusGrid(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { commit(); move(1, 0); focusGrid(); }
    else if (e.key === 'Tab') { commit(); move(0, e.shiftKey ? -1 : 1); focusGrid(); }
    else return;
    e.preventDefault();
  };

  // Copy one cell; paste a block (e.g. from Google Sheets or Excel) starting at the selected cell.
  const onCopy = (e: React.ClipboardEvent) => {
    if (edit !== null) return;
    e.clipboardData.setData('text/plain', valueAt(sel.r, sel.c));
    e.preventDefault();
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (edit !== null) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const block = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
    const allCols = [...cols];
    const need = sel.c + Math.max(...block.map(l => l.length)) - cols.length;
    if (need > 0) { // wider than the sheet: add columns
      const extra = Array.from({ length: need }, () => ({ id: newColId(), name: '' }));
      s.setColumns([...sheet.columns, ...extra]);
      allCols.push(...extra);
    }
    const fresh: RowData[] = [];
    block.forEach((line, i) => {
      const row = sheet.rows[sel.r + i];
      const d = row ? dataOf(row) : { paper: '', cells: {} };
      line.forEach((v, j) => put(d, allCols[sel.c + j].id, v));
      if (row) s.setRow(row.id, d); else fresh.push(d);
    });
    s.addRows(fresh);
  };

  // Columns (index i counts the Paper column as 0)
  const addColumn = (at = sheet.columns.length) => {
    const col = { id: newColId(), name: '' };
    const next = [...sheet.columns];
    next.splice(at, 0, col);
    s.setColumns(next);
    setRenamingCol(col.id);
  };
  const renameColumn = (cid: string, name: string) => s.setColumns(sheet.columns.map(c => (c.id === cid ? { ...c, name } : c)));
  const deleteColumn = (cid: string) => {
    const filled = sheet.rows.filter(r => (r.cells[cid] || '').trim()).length;
    if (filled && !confirm(`Remove the column “${sheet.columns.find(c => c.id === cid)?.name || 'Untitled'}” and the ${filled} cell${filled > 1 ? 's' : ''} written in it?`)) return;
    s.setColumns(sheet.columns.filter(c => c.id !== cid));
    setSel(p => ({ ...p, c: Math.min(p.c, sheet.columns.length - 1) }));
  };
  const moveColumn = (i: number, d: number) => {
    const next = [...sheet.columns];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    s.setColumns(next);
  };
  const startResize = (e: React.PointerEvent, ci: number) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, w0 = cols[ci].width || 200;
    let w = w0;
    const col = gridRef.current?.querySelector(`col[data-col="${ci}"]`) as HTMLElement | null;
    const mv = (ev: PointerEvent) => { w = Math.max(60, Math.min(1200, w0 + ev.clientX - x0)); col?.style.setProperty('width', w + 'px'); };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
      if (ci === 0) setPaperW(w);
      else s.setColumns(sheet.columns.map((c, i) => (i === ci - 1 ? { ...c, width: w } : c)));
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  // Rows
  const deleteRow = (r: number) => {
    const row = sheet.rows[r];
    if (!row) return;
    const filled = (row.paper.trim() ? 1 : 0) + Object.values(row.cells).filter(v => v.trim()).length;
    if (filled > 1 && !confirm(`Delete row ${r + 1}${row.paper ? ` (${row.paper})` : ''}?`)) return;
    s.deleteRow(row.id);
  };

  return (
    <div className="sh">
      <div className="sh-head">
        <h2>Literature review</h2>
        <span className={'save-state' + (s.status === 'error' ? ' err' : '')} role="status">
          {s.status === 'saving' ? 'Saving…' : s.status === 'error' ? 'Not saved' : 'Saved'}
        </span>
      </div>
      <div className="sh-grid" ref={gridRef} tabIndex={0} onKeyDown={onGridKey} onCopy={onCopy} onPaste={onPaste} aria-label="Sheet">
        <table>
          <colgroup>
            <col style={{ width: 44 }} />
            {cols.map((c, i) => <col key={c.id} data-col={i} style={{ width: c.width || 200 }} />)}
            <col style={{ width: 110 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="sh-corner" />
              {cols.map((c, i) => (
                <th key={c.id} className={(i === 0 ? 'sh-paper ' : '') + (sel.c === i ? 'sh-hl' : '')}>
                  <div className="sh-h">
                    {i === 0 ? <span className="sh-name">Paper</span> : (
                      <Rename value={c.name} placeholder="Column name" editing={renamingCol === c.id}
                        setEditing={v => setRenamingCol(v ? c.id : null)} onDone={v => renameColumn(c.id, v)} />
                    )}
                    {i > 0 && <button className="sh-caret" aria-label="Column options" title="Column options" onClick={() => setColMenu(colMenu === i ? null : i)}>▾</button>}
                    {i > 0 && <button className="sh-x" aria-label="Remove column" title="Remove column" onClick={() => deleteColumn(c.id)}>×</button>}
                  </div>
                  <span className="sh-resize" onPointerDown={e => startResize(e, i)} />
                  {colMenu === i && (
                    <Menu onClose={() => setColMenu(null)} items={[
                      ['Rename', () => setRenamingCol(c.id)],
                      ['Insert column left', () => addColumn(i - 1)],
                      ['Insert column right', () => addColumn(i)],
                      ...(i > 1 ? [['Move left', () => moveColumn(i - 1, -1)] as MenuItem] : []),
                      ...(i < cols.length - 1 ? [['Move right', () => moveColumn(i - 1, 1)] as MenuItem] : []),
                      ['Remove column', () => deleteColumn(c.id), true],
                    ]} />
                  )}
                </th>
              ))}
              <th className="sh-add-col"><button onClick={() => addColumn()}>+ Column</button></th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: nRows }, (_, r) => (
              <tr key={sheet.rows[r]?.id ?? 'new'}>
                <th className={'sh-rn' + (sel.r === r ? ' sh-hl' : '')}>
                  {r < sheet.rows.length
                    ? <button className="sh-rn-btn" title="Row options" onClick={() => setRowMenu(rowMenu === r ? null : r)}>{r + 1}</button>
                    : <span className="sh-rn-new">+</span>}
                  {rowMenu === r && (
                    <Menu onClose={() => setRowMenu(null)} items={[
                      ['Insert row above', () => s.addRows([{ paper: '', cells: {} }], r)],
                      ['Insert row below', () => s.addRows([{ paper: '', cells: {} }], r + 1)],
                      ['Delete row', () => deleteRow(r), true],
                    ]} />
                  )}
                </th>
                {cols.map((c, ci) => {
                  const on = sel.r === r && sel.c === ci;
                  const v = valueAt(r, ci);
                  return (
                    <td key={c.id} data-cell={`${r}-${ci}`} className={(ci === 0 ? 'sh-paper ' : '') + (on ? 'sh-sel' : '')}
                      onMouseDown={e => { if (!(on && edit !== null)) { e.preventDefault(); select({ r, c: ci }); } }}
                      onDoubleClick={() => { setSel({ r, c: ci }); setEdit(valueAt(r, ci)); }}>
                      <div className="sh-v">{v || (r === sheet.rows.length && ci === 0 ? <span className="sh-placeholder">Add a paper…</span> : '')}</div>
                      {on && edit !== null && (
                        <textarea ref={taRef} className="sh-edit" autoFocus value={edit} aria-label={`${c.name || 'Cell'}, row ${r + 1}`}
                          onFocus={e => { const t = e.currentTarget; t.selectionStart = t.selectionEnd = t.value.length; }}
                          onChange={e => setEdit(e.target.value)} onKeyDown={onEditKey} onBlur={commit} />
                      )}
                    </td>
                  );
                })}
                <td className="sh-add-col" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Tabs current={sheet} onRename={s.rename} />
      <p className="sh-help muted">Click a cell and type · Enter or double-click to edit · Shift+Enter for a new line · Tab and arrow keys to move · paste a block copied from Google Sheets or Excel</p>
    </div>
  );
}
