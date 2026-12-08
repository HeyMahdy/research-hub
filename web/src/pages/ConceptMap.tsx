// Infinite-canvas concept map. React renders nodes/edges; pan, zoom and dragging update the
// SVG directly (no React re-render per pointer move), then commit once on pointer-up.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, trackSave } from '../api';
import { renderMarkdown, toggleTask } from '../markdown';
import { navigate } from '../router';
import { grow, notify, useTwice } from '../util';

type Concept = { id: number; name: string; type: 'concept' | 'paper' | 'finding'; x: number; y: number; w?: number | null; h?: number | null; color?: string | null; body: string };
type CLink = { id: number; from_id: number; to_id: number; label: string };
type Ref = { concept_id: number; ref_type: 'experiment' | 'paper' | 'finding'; ref_id: number; label: string };
type Cam = { x: number; y: number; k: number };
type MapData = { concepts: Concept[]; links: CLink[]; refs: Ref[]; camera: Cam };

const MIN_K = 0.1, MAX_K = 3, NODE_H = 44;
const TYPE_STYLE: Record<string, { fill: string; stroke: string; label: string }> = {
  concept: { fill: '#fff', stroke: '#D9A58C', label: 'Concept' },
  paper: { fill: '#F8EBD6', stroke: '#DDB27A', label: 'From a paper' },
  finding: { fill: '#E9EEDF', stroke: '#A9BA8A', label: 'My finding' },
};
// Optional per-concept colours (override the type colour). Keys must match COLORS in server/api.js.
const COLORS: Record<string, { fill: string; stroke: string; label: string }> = {
  red: { fill: '#FDECEC', stroke: '#E89A9A', label: 'Red' },
  orange: { fill: '#FFEEDD', stroke: '#F0AE72', label: 'Orange' },
  yellow: { fill: '#FEF8C9', stroke: '#DEC454', label: 'Yellow' },
  green: { fill: '#E4F5E9', stroke: '#86C79B', label: 'Green' },
  teal: { fill: '#DFF4F3', stroke: '#74C2BF', label: 'Teal' },
  blue: { fill: '#E5EFFD', stroke: '#86AEEB', label: 'Blue' },
  purple: { fill: '#F0E9FD', stroke: '#B49AEA', label: 'Purple' },
  pink: { fill: '#FCE7F3', stroke: '#EBA1C8', label: 'Pink' },
  gray: { fill: '#F0F0EE', stroke: '#AFAFA8', label: 'Gray' },
};
const styleOf = (c: Concept) => (c.color && COLORS[c.color]) || TYPE_STYLE[c.type] || TYPE_STYLE.concept;
const REF_ROUTE = { experiment: 'experiments', paper: 'reading', finding: 'findings' } as const;
const REF_LABEL = { experiment: 'Experiment', paper: 'Paper', finding: 'Finding' } as const;

const MIN_W = 60, MIN_H = 32, MAX_W = 1200, MAX_H = 900, LINE_H = 16, CHAR_W = 7.4;
const autoW = (name: string) => Math.max(120, name.length * 8 + 36);
/** A concept's box size: its custom size if it was resized, otherwise sized to fit the name. */
const sizeOf = (c: Concept) => ({ w: c.w || autoW(c.name), h: c.h || NODE_H });
type Box = { x: number; y: number; w: number; h: number };
const boxOf = (c: Concept): Box => ({ x: c.x, y: c.y, ...sizeOf(c) });

/** Word-wrap a name to fit a resized box; long words are split, overflow ends in an ellipsis. */
function wrapName(name: string, w: number, h: number): string[] {
  const max = Math.max(1, Math.floor((w - 20) / CHAR_W)), maxLines = Math.max(1, Math.floor((h - 8) / LINE_H));
  const lines: string[] = [];
  let cur = '';
  for (let word of name.split(/\s+/).filter(Boolean)) {
    while (word.length > max) {
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(word.slice(0, max)); word = word.slice(max);
    }
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= max) cur += ' ' + word;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = (last.length >= max ? last.slice(0, Math.max(0, max - 1)) : last) + '…';
  }
  return lines;
}

function edgePoint(c: Box, tx: number, ty: number): [number, number] {
  const w = c.w / 2 + 4, h = c.h / 2 + 2, dx = tx - c.x, dy = ty - c.y;
  if (!dx && !dy) return [c.x, c.y];
  const t = Math.min(w / Math.abs(dx || 1e-9), h / Math.abs(dy || 1e-9));
  return [c.x + dx * t, c.y + dy * t];
}
function edgeGeom(a: Box, b: Box, label: string) {
  const [x1, y1] = edgePoint(a, b.x, b.y), [x2, y2] = edgePoint(b, a.x, a.y);
  const lw = label.length * 6.6 + 16;
  return { x1, y1, x2, y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2, lw };
}
/** Imperatively repaint an edge <g> (used while dragging). */
function paintEdge(g: Element, a: Box, b: Box, label: string) {
  const e = edgeGeom(a, b, label);
  const line = g.firstElementChild as SVGLineElement;
  line.setAttribute('x1', String(e.x1)); line.setAttribute('y1', String(e.y1));
  line.setAttribute('x2', String(e.x2)); line.setAttribute('y2', String(e.y2));
  const rect = line.nextElementSibling, text = rect?.nextElementSibling;
  if (rect && text) {
    rect.setAttribute('x', String(e.mx - e.lw / 2)); rect.setAttribute('y', String(e.my - 10));
    text.setAttribute('x', String(e.mx)); text.setAttribute('y', String(e.my + 4));
  }
}

/* ---------- linked concepts & description cards ---------- */

type LinkMode = 'off' | 'direct' | 'all';
const LINK_MODES: Record<LinkMode, string> = { off: 'Selected only', direct: '+ direct links', all: '+ whole chain' };
const LS_LINK = 'rh.map.linkMode', LS_CARDS = 'rh.map.cards';

/** Selected concepts first, then (breadth-first) the concepts linked to them, with the link each was reached by. */
function focusOf(sel: Set<number>, links: CLink[], mode: LinkMode) {
  const order = [...sel], seen = new Set(sel), via = new Map<number, { from: number; link: CLink }>();
  if (mode === 'off' || !sel.size) return { order, via, set: seen };
  const adj = new Map<number, CLink[]>();
  for (const l of links) for (const id of [l.from_id, l.to_id]) { if (!adj.has(id)) adj.set(id, []); adj.get(id)!.push(l); }
  let frontier = order.slice();
  while (frontier.length) {
    const next: number[] = [];
    for (const id of frontier) for (const l of adj.get(id) || []) {
      const o = l.from_id === id ? l.to_id : l.from_id;
      if (!seen.has(o)) { seen.add(o); via.set(o, { from: id, link: l }); order.push(o); next.push(o); }
    }
    if (mode === 'direct') break;
    frontier = next;
  }
  return { order, via, set: seen };
}

// Cards are laid out in map space. CARD_W is a comfortable reading measure (~45 characters).
const CARD_W = 300, CARD_MAX = 220, CARD_MAX_OPEN = 560, CARD_GAP = 16;
/** Height guess for a card that has not rendered yet (it is measured right after). */
function estimateCard(body: string, open: boolean) {
  const lines = (body || ' ').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 42)), 0);
  return 38 + Math.min(open ? CARD_MAX_OPEN : CARD_MAX, 20 + lines * 21);
}
type Rect = { x: number; y: number; w: number; h: number };
const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Greedy placement: each card goes to the spot near its concept that covers the fewest other cards and concepts. */
function layoutCards(items: { c: Concept; w: number; h: number }[], all: Concept[], links: CLink[], byId: Map<number, Concept>): Map<number, Rect> {
  // Obstacles: every concept box, plus every link's label pill.
  const nodes: Rect[] = all.map(c => { const b = boxOf(c); return { x: b.x - b.w / 2 - 6, y: b.y - b.h / 2 - 6, w: b.w + 12, h: b.h + 12 }; });
  for (const l of links) {
    const a = byId.get(l.from_id), b = byId.get(l.to_id);
    if (a && b && l.label) { const e = edgeGeom(boxOf(a), boxOf(b), l.label); nodes.push({ x: e.mx - e.lw / 2 - 4, y: e.my - 14, w: e.lw + 8, h: 28 }); }
  }
  const placed: Rect[] = [], out = new Map<number, Rect>();
  for (const { c, w, h } of items) {
    const b = boxOf(c), L = b.x - b.w / 2, R = b.x + b.w / 2, T = b.y - b.h / 2, B = b.y + b.h / 2;
    let best: Rect | null = null, bestScore = Infinity;
    for (let ring = 0; ring < 7; ring++) {
      const d = CARD_GAP + ring * 56;
      const cands = [
        { x: b.x - w / 2, y: B + d }, { x: R + d, y: b.y - Math.min(h, b.h * 2) / 2 },
        { x: b.x - w / 2, y: T - d - h }, { x: L - d - w, y: b.y - Math.min(h, b.h * 2) / 2 },
        { x: R + d, y: B + d / 2 }, { x: L - d - w, y: B + d / 2 }, { x: R + d, y: T - d / 2 - h }, { x: L - d - w, y: T - d / 2 - h },
      ];
      for (const p of cands) {
        const r = { x: Math.round(p.x), y: Math.round(p.y), w, h };
        let score = Math.hypot(r.x + w / 2 - b.x, r.y + h / 2 - b.y) * 20;
        for (const q of placed) score += overlap(r, q) * 12;
        for (const n of nodes) score += overlap(r, n);
        if (score < bestScore) { bestScore = score; best = r; }
      }
    }
    placed.push(best!); out.set(c.id, best!);
  }
  return out;
}
/** Dashed line from a concept to its card. */
function leader(c: Concept, r: Rect) {
  const b = boxOf(c);
  const tx = Math.min(r.x + r.w, Math.max(r.x, b.x)), ty = Math.min(r.y + r.h, Math.max(r.y, b.y));
  const [x1, y1] = edgePoint(b, tx, ty);
  return Math.hypot(tx - x1, ty - y1) > 4 ? { x1, y1, x2: tx, y2: ty } : null;
}

const Node = memo(function Node({ c, sel, linked }: { c: Concept; sel: boolean; linked: boolean }) {
  const { w, h } = sizeOf(c), st = styleOf(c);
  const lines = c.w || c.h ? wrapName(c.name, w, h) : [c.name];
  const y0 = 5 - (lines.length - 1) * LINE_H / 2;
  return (
    <g data-id={c.id} className={'map-node' + (sel ? ' sel' : '') + (linked ? ' linked' : '')} transform={`translate(${c.x} ${c.y})`}>
      {linked && <rect x={-w / 2 - 5} y={-h / 2 - 5} width={w + 10} height={h + 10} rx={14} fill="none" stroke="#B4552F" strokeOpacity={0.35} strokeWidth={2} strokeDasharray="5 4" />}
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={10} fill={sel ? '#B4552F' : st.fill} stroke={sel || linked ? '#B4552F' : st.stroke} strokeWidth={linked ? 2 : 1.5} />
      {c.body?.trim() ? (
        <path className="map-has-body" d={`M${-w / 2 + 8} ${-h / 2 + 8}h8M${-w / 2 + 8} ${-h / 2 + 11}h8M${-w / 2 + 8} ${-h / 2 + 14}h5`}
          stroke={sel ? '#F0C9B8' : '#8F8D85'} strokeWidth={1.3} strokeLinecap="round"><title>Has a description</title></path>
      ) : null}
      <text x={0} y={y0} textAnchor="middle" fontSize={13} fontWeight={600} fill={sel ? '#fff' : '#141413'}>
        {lines.length === 1 ? lines[0] : lines.map((t, i) => <tspan key={i} x={0} dy={i ? LINE_H : 0}>{t}</tspan>)}
        {lines.length > 1 || lines[0] !== c.name ? <title>{c.name}</title> : null}
      </text>
      <circle className="map-handle" data-handle={c.id} cx={w / 2} cy={0} r={6} fill="#fff" stroke="#B4552F" strokeWidth={1.5} />
      <path className="map-resize" data-resize={c.id} d={`M${w / 2 - 2} ${h / 2 - 12} L${w / 2 - 2} ${h / 2 - 2} L${w / 2 - 12} ${h / 2 - 2} Z`}
        fill={sel ? '#fff' : '#B4552F'} />
      <rect className="map-resize-hit" data-resize={c.id} x={w / 2 - 14} y={h / 2 - 14} width={18} height={18} fill="transparent" />
    </g>
  );
});

const Edge = memo(function Edge({ l, a, b, hot }: { l: CLink; a: Concept; b: Concept; hot: boolean }) {
  const e = edgeGeom(boxOf(a), boxOf(b), l.label);
  return (
    <g data-edge={l.id}>
      <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={hot ? '#D98E6F' : '#A3A4AC'} strokeWidth={hot ? 2 : 1.5} markerEnd={hot ? 'url(#arrow-hot)' : 'url(#arrow)'} />
      {l.label && <>
        <rect x={e.mx - e.lw / 2} y={e.my - 10} width={e.lw} height={20} rx={10} fill="#fff" stroke="#E5E2D8" />
        <text x={e.mx} y={e.my + 4} textAnchor="middle" fontSize={11} fill="#4D4C47">{l.label}</text>
      </>}
    </g>
  );
});

type Float = { kind: 'new'; sx: number; sy: number; wx: number; wy: number } | { kind: 'label'; sx: number; sy: number; from: number; to: number };

export default function ConceptMap() {
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [links, setLinks] = useState<CLink[]>([]);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [float, setFloat] = useState<Float | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [newName, setNewName] = useState('');
  const [linkMode, setLinkModeState] = useState<LinkMode>(() => (localStorage.getItem(LS_LINK) as LinkMode) in LINK_MODES ? localStorage.getItem(LS_LINK) as LinkMode : 'off');
  const [showCards, setShowCardsState] = useState(() => localStorage.getItem(LS_CARDS) !== '0');
  const [reader, setReader] = useState(false);
  const [openCards, setOpenCards] = useState<Set<number>>(new Set());
  const [frontCard, setFrontCard] = useState<number | null>(null);
  const [cardH, setCardH] = useState<Record<number, number>>({});
  const [zoomK, setZoomK] = useState(1);
  const setLinkMode = (m: LinkMode) => { setLinkModeState(m); localStorage.setItem(LS_LINK, m); };
  const setShowCards = (v: boolean) => { setShowCardsState(v); localStorage.setItem(LS_CARDS, v ? '1' : '0'); };

  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const patRef = useRef<SVGPatternElement>(null);
  const zoomLbl = useRef<HTMLSpanElement>(null);
  const tempLine = useRef<SVGLineElement>(null);
  const boxRef = useRef<SVGRectElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<HTMLDivElement>(null);
  const zoomTimer = useRef<number>(undefined);
  const cam = useRef<Cam>({ x: 40, y: 40, k: 1 });
  const camTimer = useRef<number>(undefined);
  const space = useRef(false);

  // Latest state for event handlers that are bound once.
  const st = useRef({ concepts, links, sel });
  st.current = { concepts, links, sel };

  const byId = useMemo(() => new Map(concepts.map(c => [c.id, c])), [concepts]);

  /* ---------- camera ---------- */
  const applyCam = useCallback(() => {
    const C = cam.current, tf = `translate(${C.x} ${C.y}) scale(${C.k})`;
    worldRef.current?.setAttribute('transform', tf);
    patRef.current?.setAttribute('patternTransform', tf);
    if (cardsRef.current) cardsRef.current.style.transform = `translate(${C.x}px, ${C.y}px) scale(${C.k})`;
    if (zoomLbl.current) zoomLbl.current.textContent = Math.round(C.k * 100) + '%';
    // Cards enlarge a little when zoomed out so they stay legible; re-laid out once zooming settles.
    clearTimeout(zoomTimer.current);
    zoomTimer.current = window.setTimeout(() => setZoomK(C.k), 120);
  }, []);
  const saveCam = useCallback(() => {
    clearTimeout(camTimer.current);
    camTimer.current = window.setTimeout(() => trackSave(api.put('/settings/map_camera', { value: cam.current })), 400);
  }, []);
  const zoomAt = useCallback((mx: number, my: number, f: number) => {
    const C = cam.current, k = Math.min(MAX_K, Math.max(MIN_K, C.k * f));
    C.x = mx - (mx - C.x) * k / C.k; C.y = my - (my - C.y) * k / C.k; C.k = k;
    applyCam(); saveCam();
  }, [applyCam, saveCam]);
  const zoomBy = (f: number) => { const r = svgRef.current!.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, f); };
  const fitAll = useCallback(() => {
    const cs = st.current.concepts, svg = svgRef.current;
    if (!cs.length || !svg) return;
    const r = svg.getBoundingClientRect();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of cs) { const { w, h } = sizeOf(c); x0 = Math.min(x0, c.x - w / 2); x1 = Math.max(x1, c.x + w / 2); y0 = Math.min(y0, c.y - h / 2); y1 = Math.max(y1, c.y + h / 2); }
    const k = Math.min(1.5, Math.max(MIN_K, Math.min((r.width - 80) / (x1 - x0 || 1), (r.height - 80) / (y1 - y0 || 1))));
    Object.assign(cam.current, { k, x: r.width / 2 - (x0 + x1) / 2 * k, y: r.height / 2 - (y0 + y1) / 2 * k });
    applyCam(); saveCam();
  }, [applyCam, saveCam]);

  /* ---------- load ---------- */
  const reload = useCallback(async () => {
    const d = await api.get<MapData>('/map');
    // An older server (or old data) may not send descriptions; never let that break the page.
    d.concepts = d.concepts.map(c => ({ ...c, body: c.body ?? '' }));
    setConcepts(d.concepts); setLinks(d.links); setRefs(d.refs);
    return d;
  }, []);
  useEffect(() => {
    reload().then(d => { cam.current = { ...d.camera }; setLoaded(true); });
    return () => { clearTimeout(camTimer.current); clearTimeout(zoomTimer.current); };
  }, [reload]);
  useEffect(() => { if (loaded) applyCam(); }, [loaded, applyCam]);

  /* ---------- pointer interaction ---------- */
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !loaded) return;
    const rectOf = () => svg.getBoundingClientRect();
    const toWorld = (cx: number, cy: number) => { const r = rectOf(), C = cam.current; return { x: (cx - r.left - C.x) / C.k, y: (cy - r.top - C.y) / C.k }; };

    type Drag =
      | { type: 'pan'; sx: number; sy: number; cx: number; cy: number; moved: boolean }
      | { type: 'nodes'; sx: number; sy: number; start: Map<number, { x: number; y: number }>; live: Map<number, { x: number; y: number }>;
          els: Map<number, Element>; edges: { el: Element; l: CLink }[]; moved: boolean; clickId: number; shift: boolean; wasSel: boolean }
      | { type: 'connect'; from: number; moved: boolean }
      | { type: 'resize'; id: number; sx: number; sy: number; left: number; top: number; w0: number; h0: number; live: Box | null; moved: boolean }
      | { type: 'box'; sx: number; sy: number; moved: boolean };
    let drag: Drag | null = null;
    let raf = 0, lastEv: PointerEvent | null = null;

    const down = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 1) return;
      const t = e.target as Element;
      const handle = t.closest('[data-handle]'), node = t.closest('[data-id]'), grip = t.closest('[data-resize]');
      (document.activeElement as HTMLElement | null)?.blur?.(); // commits an open floating input
      setFloat(null); setConfirmDel(false);
      if (e.button === 1 || space.current) {
        drag = { type: 'pan', sx: e.clientX, sy: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false };
      } else if (grip) {
        // Resize from the bottom-right corner; the top-left corner stays put.
        const id = Number((grip as SVGElement).dataset.resize), c = st.current.concepts.find(x => x.id === id)!;
        const { w, h } = sizeOf(c);
        if (!st.current.sel.has(id) || st.current.sel.size > 1) setSel(new Set([id]));
        drag = { type: 'resize', id, sx: e.clientX, sy: e.clientY, left: c.x - w / 2, top: c.y - h / 2, w0: w, h0: h, live: null, moved: false };
      } else if (handle) {
        const from = Number((handle as SVGElement).dataset.handle), c = st.current.concepts.find(x => x.id === from)!;
        const l = tempLine.current!, hx = c.x + sizeOf(c).w / 2;
        l.setAttribute('x1', String(hx)); l.setAttribute('y1', String(c.y));
        l.setAttribute('x2', String(hx)); l.setAttribute('y2', String(c.y));
        drag = { type: 'connect', from, moved: false };
      } else if (node) {
        const id = Number((node as SVGElement).dataset.id), cur = st.current.sel;
        const wasSel = cur.has(id);
        let next = cur;
        if (e.shiftKey) { if (!wasSel) next = new Set([...cur, id]); }
        else if (!wasSel) next = new Set([id]);
        if (next !== cur) setSel(next);
        const start = new Map<number, { x: number; y: number }>(), els = new Map<number, Element>();
        for (const c of st.current.concepts) if (next.has(c.id)) {
          start.set(c.id, { x: c.x, y: c.y });
          const el = svg.querySelector(`[data-id="${c.id}"]`); if (el) els.set(c.id, el);
        }
        const edges = st.current.links.filter(l => next.has(l.from_id) || next.has(l.to_id))
          .map(l => ({ l, el: svg.querySelector(`[data-edge="${l.id}"]`)! })).filter(x => x.el);
        drag = { type: 'nodes', sx: e.clientX, sy: e.clientY, start, live: new Map(start), els, edges, moved: false, clickId: id, shift: e.shiftKey, wasSel };
      } else if (e.shiftKey) {
        drag = { type: 'box', sx: e.clientX, sy: e.clientY, moved: false };
      } else {
        drag = { type: 'pan', sx: e.clientX, sy: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false };
      }
      svg.setPointerCapture(e.pointerId);
      if (drag.type === 'pan') svg.classList.add('panning');
      e.preventDefault();
    };

    const frame = () => {
      raf = 0;
      const e = lastEv; if (!e || !drag) return;
      if (drag.type === 'pan') {
        cam.current.x = drag.cx + e.clientX - drag.sx; cam.current.y = drag.cy + e.clientY - drag.sy; applyCam();
      } else if (drag.type === 'nodes') {
        wrapRef.current?.classList.add('map-dragging');
        const k = cam.current.k, dx = (e.clientX - drag.sx) / k, dy = (e.clientY - drag.sy) / k;
        for (const [id, p] of drag.start) {
          const np = { x: Math.round(p.x + dx), y: Math.round(p.y + dy) };
          drag.live.set(id, np);
          drag.els.get(id)?.setAttribute('transform', `translate(${np.x} ${np.y})`);
        }
        const cs = st.current.concepts;
        const posOf = (id: number) => { const c = cs.find(x => x.id === id)!; const p = drag!.type === 'nodes' ? drag!.live.get(id) : undefined; return { ...boxOf(c), x: p ? p.x : c.x, y: p ? p.y : c.y }; };
        for (const { el, l } of drag.edges) paintEdge(el, posOf(l.from_id), posOf(l.to_id), l.label);
      } else if (drag.type === 'resize') {
        // Even sizes keep the centre on whole pixels, so the top-left corner never drifts.
        const k = cam.current.k, even = (v: number) => 2 * Math.round(v / 2);
        const w = even(Math.min(MAX_W, Math.max(MIN_W, drag.w0 + (e.clientX - drag.sx) / k)));
        const h = even(Math.min(MAX_H, Math.max(MIN_H, drag.h0 + (e.clientY - drag.sy) / k)));
        const box = { x: Math.round(drag.left + w / 2), y: Math.round(drag.top + h / 2), w, h };
        drag.live = box;
        const id = drag.id;
        // One node changes, so a React update is cheap here (other nodes and edges are memoised).
        setConcepts(cs => cs.map(c => (c.id === id ? { ...c, ...box } : c)));
      } else if (drag.type === 'connect') {
        const p = toWorld(e.clientX, e.clientY);
        tempLine.current!.setAttribute('x2', String(p.x)); tempLine.current!.setAttribute('y2', String(p.y));
        tempLine.current!.style.display = '';
      } else if (drag.type === 'box') {
        const r = rectOf(), b = boxRef.current!;
        b.setAttribute('x', String(Math.min(drag.sx, e.clientX) - r.left)); b.setAttribute('y', String(Math.min(drag.sy, e.clientY) - r.top));
        b.setAttribute('width', String(Math.abs(e.clientX - drag.sx))); b.setAttribute('height', String(Math.abs(e.clientY - drag.sy)));
        b.style.display = '';
      }
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      if (!drag.moved && drag.type !== 'connect' && Math.hypot(e.clientX - (drag as { sx: number }).sx, e.clientY - (drag as { sy: number }).sy) < 3) return;
      drag.moved = true; lastEv = e;
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const up = (e: PointerEvent) => {
      if (!drag) return;
      const d = drag; drag = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; frame(); }
      svg.classList.remove('panning');
      wrapRef.current?.classList.remove('map-dragging');
      try { svg.releasePointerCapture(e.pointerId); } catch { /* */ }
      if (d.type === 'pan') {
        if (d.moved) saveCam();
        else { setSel(new Set()); if (isDouble(e, false)) dbl(e, false); }
      } else if (d.type === 'nodes') {
        if (d.moved) {
          // frame() already applied the final position; commit it to React state and SQLite once.
          const live = d.live;
          setConcepts(cs => cs.map(c => (live.has(c.id) ? { ...c, ...live.get(c.id)! } : c)));
          trackSave(api.post('/concepts/positions', [...live].map(([id, p]) => ({ id, ...p }))));
        } else if (d.shift && d.wasSel) {
          setSel(s => { const n = new Set(s); n.delete(d.clickId); return n; });
        } else if (!d.shift) { setSel(new Set([d.clickId])); if (isDouble(e, true)) dbl(e, true); }
      } else if (d.type === 'resize') {
        if (d.live) trackSave(api.patch(`/concepts/${d.id}`, d.live));
      } else if (d.type === 'connect') {
        tempLine.current!.style.display = 'none';
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]');
        const to = hit ? Number((hit as SVGElement).dataset.id) : 0;
        if (to && to !== d.from) {
          const a = st.current.concepts.find(x => x.id === d.from)!, b = st.current.concepts.find(x => x.id === to)!;
          const C = cam.current;
          setFloat({ kind: 'label', from: d.from, to, sx: ((a.x + b.x) / 2) * C.k + C.x, sy: ((a.y + b.y) / 2) * C.k + C.y });
        }
      } else if (d.type === 'box') {
        boxRef.current!.style.display = 'none';
        if (d.moved) {
          const p0 = toWorld(Math.min(d.sx, e.clientX), Math.min(d.sy, e.clientY)), p1 = toWorld(Math.max(d.sx, e.clientX), Math.max(d.sy, e.clientY));
          const hits = st.current.concepts.filter(c => { const { w, h } = sizeOf(c); return c.x + w / 2 >= p0.x && c.x - w / 2 <= p1.x && c.y + h / 2 >= p0.y && c.y - h / 2 <= p1.y; });
          setSel(s => new Set([...s, ...hits.map(c => c.id)]));
        }
      }
    };

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = rectOf();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    // Double-click detection (pointerdown's preventDefault suppresses the native dblclick).
    let lastClick = { t: 0, x: 0, y: 0, node: false };
    const isDouble = (e: PointerEvent, node: boolean) => {
      const dbl = e.timeStamp - lastClick.t < 400 && Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 6 && lastClick.node === node;
      lastClick = dbl ? { t: 0, x: 0, y: 0, node } : { t: e.timeStamp, x: e.clientX, y: e.clientY, node };
      return dbl;
    };
    const dbl = (e: PointerEvent, node: boolean) => {
      if (node) {
        setTimeout(() => (document.getElementById('sel-name') as HTMLInputElement | null)?.select(), 50);
        return;
      }
      const r = rectOf(), p = toWorld(e.clientX, e.clientY);
      setNewName('');
      setFloat({ kind: 'new', sx: e.clientX - r.left, sy: e.clientY - r.top, wx: p.x, wy: p.y });
    };

    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', wheel, { passive: false });
    // Over a card: scroll its text if it is long, otherwise zoom the map as usual.
    const cards = cardsRef.current;
    const cardWheel = (e: WheelEvent) => {
      const body = (e.target as Element).closest('.map-card-body') as HTMLElement | null;
      if (!e.ctrlKey && body && body.scrollHeight > body.clientHeight + 1) return;
      wheel(e);
    };
    cards?.addEventListener('wheel', cardWheel, { passive: false });
    return () => {
      cards?.removeEventListener('wheel', cardWheel);
      svg.removeEventListener('pointerdown', down); svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up);
      svg.removeEventListener('wheel', wheel);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [loaded, applyCam, saveCam, zoomAt]);

  /* ---------- keyboard: Space to pan, Delete to remove, Esc to clear ---------- */
  useEffect(() => {
    const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement; return /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable; };
    const kd = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === 'Space') { e.preventDefault(); if (!space.current) { space.current = true; svgRef.current?.classList.add('space'); } }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && st.current.sel.size) { e.preventDefault(); setConfirmDel(true); }
      else if (e.key === 'Escape') { setSel(new Set()); setConfirmDel(false); setFloat(null); setReader(false); }
    };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') { space.current = false; svgRef.current?.classList.remove('space'); } };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, []);

  /* ---------- mutations ---------- */
  const addConcept = async (name: string, at?: { x: number; y: number }) => {
    name = name.trim();
    if (!name) return;
    let pos = at;
    if (!pos) {
      const r = svgRef.current!.getBoundingClientRect(), C = cam.current;
      pos = { x: Math.round((r.width / 2 - C.x) / C.k + (Math.random() - 0.5) * 80), y: Math.round((r.height / 2 - C.y) / C.k + (Math.random() - 0.5) * 60) };
    }
    const c = await trackSave(api.post<Concept>('/concepts', { name, x: Math.round(pos.x), y: Math.round(pos.y) }));
    c.body ??= '';
    setConcepts(cs => [...cs, c]);
    setSel(new Set([c.id]));
  };
  /** Back to auto size, keeping the top-left corner where it is. */
  const resetSize = (id: number) => {
    const c = byId.get(id); if (!c) return;
    const cur = sizeOf(c), next = { w: autoW(c.name), h: NODE_H };
    patchConcept(id, { w: null, h: null, x: Math.round(c.x - cur.w / 2 + next.w / 2), y: Math.round(c.y - cur.h / 2 + next.h / 2) });
  };
  const patchConcept = (id: number, patch: Partial<Concept>) => {
    setConcepts(cs => cs.map(c => (c.id === id ? { ...c, ...patch } : c)));
    trackSave(api.patch(`/concepts/${id}`, patch));
  };
  // Descriptions update the map as you type; the save is debounced per concept and flushed on blur / leaving the page.
  const bodyTimers = useRef(new Map<number, number>());
  const pendingBody = useRef(new Map<number, string>());
  const flushBody = useCallback((id: number) => {
    clearTimeout(bodyTimers.current.get(id)); bodyTimers.current.delete(id);
    const body = pendingBody.current.get(id);
    if (body === undefined) return;
    pendingBody.current.delete(id);
    trackSave(api.patch(`/concepts/${id}`, { body }, { keepalive: true }));
  }, []);
  const setBody = useCallback((id: number, body: string) => {
    setConcepts(cs => cs.map(c => (c.id === id ? { ...c, body } : c)));
    pendingBody.current.set(id, body);
    clearTimeout(bodyTimers.current.get(id));
    bodyTimers.current.set(id, window.setTimeout(() => flushBody(id), 600));
  }, [flushBody]);
  useEffect(() => () => { for (const id of [...pendingBody.current.keys()]) flushBody(id); }, [flushBody]);
  const centerOn = (id: number) => {
    const c = byId.get(id), svg = svgRef.current; if (!c || !svg) return;
    const r = svg.getBoundingClientRect(), C = cam.current;
    C.x = r.width / 2 - c.x * C.k; C.y = r.height / 2 - c.y * C.k;
    applyCam(); saveCam();
  };

  const colorConcepts = (ids: number[], color: string | null) => {
    const set = new Set(ids);
    setConcepts(cs => cs.map(c => (set.has(c.id) ? { ...c, color } : c)));
    trackSave(api.post('/concepts/color', { ids, color }));
  };
  const deleteConcepts = async (ids: number[]) => {
    await trackSave(api.post('/concepts/delete', { ids }));
    const gone = new Set(ids);
    setConcepts(cs => cs.filter(c => !gone.has(c.id)));
    setLinks(ls => ls.filter(l => !gone.has(l.from_id) && !gone.has(l.to_id)));
    setRefs(rs => rs.filter(r => !gone.has(r.concept_id)));
    setSel(new Set()); setConfirmDel(false);
  };
  const addLink = async (from: number, to: number, label: string) => {
    if (!from || !to || from === to) { notify('Pick two different concepts.'); return; }
    const l = await trackSave(api.post<CLink>('/concept-links', { from_id: from, to_id: to, label }));
    setLinks(ls => [...ls, l]);
  };
  const deleteLink = async (id: number) => {
    await trackSave(api.del(`/concept-links/${id}`));
    setLinks(ls => ls.filter(l => l.id !== id));
  };

  const selected = sel.size === 1 ? byId.get([...sel][0]) : undefined;

  /* ---------- focus (selection + linked concepts) and their description cards ---------- */
  const focus = useMemo(() => focusOf(sel, links, linkMode), [sel, links, linkMode]);
  const readScale = Math.min(2.2, Math.max(1, 0.8 / zoomK));
  const cards = useMemo(() => {
    // Selected concepts always get a card (empty ones invite writing only when a single concept is selected);
    // linked concepts get one only if they have a description.
    const ids = focus.order.filter(id => { const c = byId.get(id); return c && (c.body.trim() || (sel.size === 1 && sel.has(id))); });
    const items = ids.map(id => {
      const c = byId.get(id)!, open = openCards.has(id);
      return { c, w: CARD_W * readScale, h: (cardH[id] ?? estimateCard(c.body, open)) * readScale };
    });
    const pos = layoutCards(items, concepts, links, byId);
    return items.map(({ c }) => ({ c, r: pos.get(c.id)! }));
  }, [focus, byId, sel, openCards, cardH, readScale, concepts, links]);
  const onCardSize = useCallback((id: number, h: number) => setCardH(m => (m[id] === h ? m : { ...m, [id]: h })), []);
  const toggleCard = useCallback((id: number) => setOpenCards(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const editBody = useCallback((id: number) => {
    setSel(new Set([id]));
    setTimeout(() => (document.getElementById('sel-body') as HTMLTextAreaElement | null)?.focus(), 50);
  }, []);
  const cardsVisible = showCards && !reader;

  return (
    <>
      <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <h2 style={{ margin: 0, flex: '0 1 auto' }}>Concept map</h2>
        <div className="map-view" role="group" aria-label="What to show for the selection">
          <label title="When you select a concept, also highlight the concepts connected to it and show their descriptions">
            Show
            <select value={linkMode} onChange={e => setLinkMode(e.target.value as LinkMode)}>
              {Object.entries(LINK_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="map-check"><input type="checkbox" checked={showCards} onChange={e => setShowCards(e.target.checked)} /> Descriptions on map</label>
          <button className={'btn small' + (reader ? '' : ' secondary')} aria-pressed={reader} onClick={() => setReader(r => !r)}
            title="Read the descriptions of the selected (and linked) concepts one after another">Reading view</button>
        </div>
        <div className="row" style={{ flex: '0 1 auto', gap: 8 }}>
          <input id="nc-name" style={{ width: 240 }} placeholder="New concept…" value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { addConcept(newName); setNewName(''); } }} />
          <button className="btn" onClick={() => { addConcept(newName); setNewName(''); }}>Add concept</button>
        </div>
      </div>
      <div className="map-wrap" ref={wrapRef}>
        <svg id="mapsvg" ref={svgRef} role="img" aria-label="Concept map. Drag concepts to move them, drag the background to pan, scroll to zoom.">
          <defs>
            <pattern id="dots" ref={patRef} width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1.1" fill="#D8D4C8" /></pattern>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#A3A4AC" /></marker>
            <marker id="arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#D98E6F" /></marker>
          </defs>
          <rect width="100%" height="100%" fill="#FAF9F5" />
          <rect width="100%" height="100%" fill="url(#dots)" />
          <g ref={worldRef}>
            <g>{links.map(l => {
              const a = byId.get(l.from_id), b = byId.get(l.to_id);
              const hot = linkMode !== 'off' && focus.set.size > 1 && focus.set.has(l.from_id) && focus.set.has(l.to_id);
              return a && b ? <Edge key={l.id} l={l} a={a} b={b} hot={hot} /> : null;
            })}</g>
            {cardsVisible && <g className="map-leaders">{cards.map(({ c, r }) => {
              const ln = leader(c, r);
              return ln ? <line key={c.id} {...ln} stroke={styleOf(c).stroke} strokeWidth={1.5} strokeDasharray="3 4" /> : null;
            })}</g>}
            <g>{concepts.map(c => <Node key={c.id} c={c} sel={sel.has(c.id)} linked={!sel.has(c.id) && focus.set.has(c.id)} />)}</g>
            <line ref={tempLine} stroke="#B4552F" strokeWidth={1.5} strokeDasharray="5 4" markerEnd="url(#arrow)" style={{ display: 'none', pointerEvents: 'none' }} />
          </g>
          <rect ref={boxRef} fill="rgba(180,85,47,.06)" stroke="#B4552F" strokeDasharray="4 3" style={{ display: 'none', pointerEvents: 'none' }} />
        </svg>

        <div className="map-cards" ref={cardsRef} style={{ display: cardsVisible ? '' : 'none' }}>
          {/* Linked cards first so selected ones paint on top. */}
          {[...cards].reverse().map(({ c, r }) => (
            <Card key={c.id} c={c} r={r} scale={readScale} primary={sel.has(c.id)} open={openCards.has(c.id)} front={frontCard === c.id}
              onSize={onCardSize} onToggle={toggleCard} onFront={setFrontCard} onEdit={editBody} onBody={setBody} />
          ))}
        </div>

        <div className="map-legend" aria-label="Legend">
          {Object.entries(TYPE_STYLE).map(([k, s]) => <span key={k}><i style={{ background: s.fill, borderColor: s.stroke }} />{s.label}</span>)}
        </div>

        {float?.kind === 'new' && (
          <div className="map-float" style={{ left: float.sx, top: float.sy }}>
            <input autoFocus placeholder="New concept…" value={newName} onChange={e => setNewName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') { addConcept(newName, { x: float.wx, y: float.wy }); setNewName(''); setFloat(null); }
                if (e.key === 'Escape') { setNewName(''); setFloat(null); }
              }}
              onBlur={() => { if (newName.trim()) addConcept(newName, { x: float.wx, y: float.wy }); setNewName(''); setFloat(null); }} />
          </div>
        )}
        {float?.kind === 'label' && <LabelInput float={float} onDone={label => { if (label !== null) addLink(float.from, float.to, label); setFloat(null); }} />}

        {confirmDel && sel.size > 0 && (
          <div className="map-confirm" role="alertdialog">
            Delete {sel.size === 1 ? `"${byId.get([...sel][0])?.name}"` : `${sel.size} concepts`} and their connections?
            <button className="btn small danger" autoFocus onClick={() => deleteConcepts([...sel])}>Delete</button>
            <button className="btn small secondary" onClick={() => setConfirmDel(false)}>Cancel</button>
          </div>
        )}

        {selected ? (
          <SidePanel key={selected.id} c={selected} links={links} byId={byId} refs={refs.filter(r => r.concept_id === selected.id)}
            onBody={body => setBody(selected.id, body)} onBodyDone={() => flushBody(selected.id)}
            onClose={() => setSel(new Set())} onPatch={p => patchConcept(selected.id, p)} onResetSize={() => resetSize(selected.id)} onDelete={() => deleteConcepts([selected.id])}
            onDeleteLink={deleteLink} onRefsChanged={reload} />
        ) : sel.size > 1 ? (
          <div className="map-panel">
            <button className="close" aria-label="Clear selection" onClick={() => setSel(new Set())}>×</button>
            <h3>{sel.size} concepts selected</h3>
            <div className="muted" style={{ marginBottom: 12 }}>Drag any of them to move the group. Shift+click to add or remove one.</div>
            <ColorPicker value={(() => { const cs = [...sel].map(id => byId.get(id)?.color ?? null); return cs.every(x => x === cs[0]) ? cs[0] : undefined; })()}
              onPick={color => colorConcepts([...sel], color)} />
            <MultiDelete n={sel.size} onDelete={() => deleteConcepts([...sel])} />
          </div>
        ) : null}

        {reader && (
          <Reader order={focus.order} via={focus.via} byId={byId} sel={sel} linkMode={linkMode}
            onClose={() => setReader(false)} onCenter={centerOn} onEdit={editBody} onBody={setBody} />
        )}

        <div className="map-tools">
          <button className="btn small secondary" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out">−</button>
          <span ref={zoomLbl} className="muted" style={{ minWidth: 44, textAlign: 'center' }}>100%</span>
          <button className="btn small secondary" onClick={() => zoomBy(1.2)} aria-label="Zoom in">+</button>
          <button className="btn small secondary" onClick={fitAll}>Fit all</button>
        </div>
        <div className="map-hint muted">Drag to move · drag empty space to pan · scroll to zoom · double-click to add · drag a ○ handle to connect · drag a corner ◢ to resize · Shift to multi-select</div>
      </div>

      <div className="cols" style={{ marginTop: 16 }}>
        <ConnectForm concepts={concepts} defaultFrom={selected?.id} onConnect={addLink} />
      </div>
    </>
  );
}

type CardProps = {
  c: Concept; r: Rect; scale: number; primary: boolean; open: boolean; front: boolean;
  onSize: (id: number, h: number) => void; onToggle: (id: number) => void; onFront: (id: number) => void;
  onEdit: (id: number) => void; onBody: (id: number, body: string) => void;
};
/** A concept's description, floating next to it on the map. Long text scrolls inside the card; ⤢ gives it more room. */
const Card = memo(function Card({ c, r, scale, primary, open, front, onSize, onToggle, onFront, onEdit, onBody }: CardProps) {
  const ref = useRef<HTMLDivElement>(null), bodyRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false), [atEnd, setAtEnd] = useState(false);
  const st = styleOf(c), empty = !c.body.trim();
  const html = useMemo(() => (empty ? '' : renderMarkdown(c.body)), [c.body, empty]);
  useLayoutEffect(() => {
    const el = ref.current, body = bodyRef.current; if (!el || !body) return;
    const measure = () => {
      onSize(c.id, el.offsetHeight);
      setOver(body.scrollHeight > body.clientHeight + 2);
      setAtEnd(body.scrollTop + body.clientHeight >= body.scrollHeight - 4);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el); if (body.firstElementChild) ro.observe(body.firstElementChild);
    return () => ro.disconnect();
  }, [c.id, html, open, onSize]);
  return (
    <div ref={ref} className={'map-card' + (primary ? ' primary' : ' linked') + (front ? ' front' : '')}
      style={{ left: r.x, top: r.y, width: CARD_W, transform: scale !== 1 ? `scale(${scale})` : undefined, borderLeftColor: st.stroke }}
      onPointerDown={() => onFront(c.id)} onDoubleClick={e => { if (!(e.target as Element).closest('a, input, button')) onEdit(c.id); }}>
      <div className="map-card-head">
        <b title={c.name}>{c.name}</b>
        {!primary && <span className="map-card-tag">linked</span>}
        {(over || open) && <button aria-label={open ? 'Show less' : 'Show more'} title={open ? 'Show less' : 'Show more'} onClick={() => onToggle(c.id)}>{open ? '⤡' : '⤢'}</button>}
      </div>
      <div ref={bodyRef} className={'map-card-body prose' + (over && !atEnd ? ' fade' : '')} style={{ maxHeight: open ? CARD_MAX_OPEN : CARD_MAX }}
        onScroll={e => { const b = e.currentTarget; setAtEnd(b.scrollTop + b.clientHeight >= b.scrollHeight - 4); }}
        onClick={e => {
          const t = e.target as HTMLInputElement;
          if (t.matches('input.task')) { e.preventDefault(); onBody(c.id, toggleTask(c.body, Number(t.dataset.line))); }
        }}>
        {empty
          ? <div className="empty-note">No description yet. Double-click here or use the panel to write one.</div>
          : <div dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
    </div>
  );
});

/** Every focused concept's description in one calm, readable column. */
function Reader({ order, via, byId, sel, linkMode, onClose, onCenter, onEdit, onBody }: {
  order: number[]; via: Map<number, { from: number; link: CLink }>; byId: Map<number, Concept>; sel: Set<number>; linkMode: LinkMode;
  onClose: () => void; onCenter: (id: number) => void; onEdit: (id: number) => void; onBody: (id: number, body: string) => void;
}) {
  const items = order.map(id => byId.get(id)).filter((c): c is Concept => !!c);
  return (
    <div className="map-reader" onPointerDown={e => e.stopPropagation()}>
      <div className="map-reader-head">
        <div>
          <h3>Reading view</h3>
          <div className="muted">{items.length ? `${items.length} concept${items.length > 1 ? 's' : ''}${linkMode !== 'off' ? ' · ' + LINK_MODES[linkMode].replace('+ ', 'with ') : ''}` : ''}</div>
        </div>
        <button className="close" aria-label="Close reading view" onClick={onClose}>×</button>
      </div>
      {!items.length && <div className="empty" style={{ padding: 20 }}>Select a concept on the map to read its description here.</div>}
      {items.map(c => {
        const v = via.get(c.id), a = v && byId.get(v.link.from_id), b = v && byId.get(v.link.to_id);
        return (
          <article key={c.id} className="map-reader-item" style={{ borderLeftColor: styleOf(c).stroke }}>
            <div className="map-reader-title">
              <button className="link-btn" onClick={() => onCenter(c.id)} title="Show on the map">{c.name}</button>
              {sel.has(c.id) ? <span className="map-card-tag sel">selected</span> : <span className="map-card-tag">linked</span>}
              <button className="link-btn" style={{ marginLeft: 'auto' }} onClick={() => onEdit(c.id)}>Edit</button>
            </div>
            {a && b && <div className="muted map-reader-via">{a.name} → <i>{v!.link.label || '—'}</i> → {b.name}</div>}
            {c.body.trim()
              ? <div className="prose map-reader-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(c.body) }}
                  onClick={e => { const t = e.target as HTMLInputElement; if (t.matches('input.task')) { e.preventDefault(); onBody(c.id, toggleTask(c.body, Number(t.dataset.line))); } }} />
              : <div className="empty-note">No description yet.</div>}
          </article>
        );
      })}
    </div>
  );
}

function LabelInput({ float, onDone }: { float: { sx: number; sy: number }; onDone: (label: string | null) => void }) {
  const [v, setV] = useState('');
  const done = useRef(false);
  const finish = (x: string | null) => { if (!done.current) { done.current = true; onDone(x); } };
  return (
    <div className="map-float" style={{ left: float.sx, top: float.sy }}>
      <input autoFocus placeholder="Relation, e.g. confounded by" value={v} onChange={e => setV(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') finish(v); if (e.key === 'Escape') finish(null); }}
        onBlur={() => finish(v)} />
    </div>
  );
}

/** Colour swatches. value: a colour key, null for "by type", undefined when a selection is mixed. */
function ColorPicker({ value, onPick }: { value: string | null | undefined; onPick: (color: string | null) => void }) {
  return (
    <div style={{ margin: '12px 0' }}>
      <label>Colour</label>
      <div className="swatches" role="radiogroup" aria-label="Colour">
        <button type="button" role="radio" aria-checked={value === null} className={'swatch auto' + (value === null ? ' on' : '')}
          title="By type (default)" aria-label="By type" onClick={() => onPick(null)} />
        {Object.entries(COLORS).map(([k, s]) => (
          <button type="button" key={k} role="radio" aria-checked={value === k} className={'swatch' + (value === k ? ' on' : '')}
            title={s.label} aria-label={s.label} style={{ background: s.fill, borderColor: s.stroke }} onClick={() => onPick(k)} />
        ))}
      </div>
    </div>
  );
}

function MultiDelete({ n, onDelete }: { n: number; onDelete: () => void }) {
  const [label, click] = useTwice(`Delete ${n} concepts`, onDelete);
  return <button className="btn small danger" onClick={click}>{label}</button>;
}

type RefOptions = Record<'experiment' | 'paper' | 'finding', { id: number; label: string }[]>;

function SidePanel({ c, links, byId, refs, onBody, onBodyDone, onClose, onPatch, onResetSize, onDelete, onDeleteLink, onRefsChanged }: {
  c: Concept; links: CLink[]; byId: Map<number, Concept>; refs: Ref[]; onBody: (body: string) => void; onBodyDone: () => void;
  onClose: () => void; onPatch: (p: Partial<Concept>) => void; onResetSize: () => void; onDelete: () => void; onDeleteLink: (id: number) => void; onRefsChanged: () => void;
}) {
  const [name, setName] = useState(c.name);
  const [delLabel, delClick] = useTwice('Delete', onDelete);
  const [opts, setOpts] = useState<RefOptions | null>(null);
  const [refType, setRefType] = useState<'experiment' | 'paper' | 'finding'>('paper');
  const [refId, setRefId] = useState('');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => grow(bodyRef.current), [c.body]);
  useEffect(() => setName(c.name), [c.name]);
  useEffect(() => { api.get<RefOptions>('/refs').then(setOpts); }, []);
  const commitName = () => { const n = name.trim(); if (n && n !== c.name) onPatch({ name: n }); else setName(c.name); };
  const mine = links.filter(l => l.from_id === c.id || l.to_id === c.id);
  const addRef = async () => {
    if (!refId) return;
    await trackSave(api.post('/concept-refs', { concept_id: c.id, ref_type: refType, ref_id: Number(refId) }));
    setRefId(''); onRefsChanged();
  };
  const delRef = async (r: Ref) => { await trackSave(api.post('/concept-refs/delete', r)); onRefsChanged(); };

  return (
    <div className="map-panel" onPointerDown={e => e.stopPropagation()}>
      <button className="close" aria-label="Close" onClick={onClose}>×</button>
      <h3>Selected concept</h3>
      <div className="field"><label htmlFor="sel-name">Name</label>
        <input id="sel-name" value={name} onChange={e => setName(e.target.value)} onBlur={commitName} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></div>
      <div className="field"><label htmlFor="sel-body">Description</label>
        <textarea id="sel-body" ref={bodyRef} className="map-body-input" value={c.body} placeholder="What is this concept? Shown on the map when selected. Markdown and $maths$ work."
          onChange={e => onBody(e.target.value)} onBlur={onBodyDone} onKeyDown={e => { if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur(); }} /></div>
      <div className="row" style={{ alignItems: 'flex-end', gap: 8 }}>
        <div><label htmlFor="sel-type">Type</label>
          <select id="sel-type" value={c.type} onChange={e => onPatch({ type: e.target.value as Concept['type'] })}>
            {Object.entries(TYPE_STYLE).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select></div>
        <button className="btn small danger" style={{ height: 34, flex: '0 0 auto' }} onClick={delClick}>{delLabel}</button>
      </div>
      <ColorPicker value={c.color ?? null} onPick={color => onPatch({ color })} />
      {(c.w || c.h) ? (
        <div className="row muted" style={{ alignItems: 'center', gap: 8, marginTop: 8 }}>
          <span style={{ flex: '1 1 auto' }}>Size {Math.round(sizeOf(c).w)} × {Math.round(sizeOf(c).h)}</span>
          <button className="btn small secondary" style={{ flex: '0 0 auto' }} onClick={onResetSize}>Reset size</button>
        </div>
      ) : null}

      <h3>Connections</h3>
      {mine.length ? mine.map(l => {
        const a = byId.get(l.from_id), b = byId.get(l.to_id);
        return a && b ? (
          <div className="list-item" key={l.id}>
            <span>{a.name} → <i>{l.label || '—'}</i> → {b.name}</span>
            <button className="btn small danger" onClick={() => onDeleteLink(l.id)}>Remove</button>
          </div>
        ) : null;
      }) : <div className="empty">No connections yet. Drag the ○ handle onto another concept.</div>}

      <h3>Linked notes</h3>
      {refs.map(r => (
        <div className="ref-row" key={r.ref_type + r.ref_id}>
          <a href={`#/${REF_ROUTE[r.ref_type]}/${r.ref_id}`} onClick={e => { e.preventDefault(); navigate(`${REF_ROUTE[r.ref_type]}/${r.ref_id}`); }} title={r.label}>
            <span className="muted">{REF_LABEL[r.ref_type]}:</span> {r.label}
          </a>
          <button aria-label="Unlink" onClick={() => delRef(r)}>×</button>
        </div>
      ))}
      <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <select aria-label="Link type" style={{ flex: '0 0 104px' }} value={refType} onChange={e => { setRefType(e.target.value as typeof refType); setRefId(''); }}>
          <option value="paper">Paper</option><option value="experiment">Experiment</option><option value="finding">Finding</option>
        </select>
        <select aria-label="Link to" style={{ flex: '1 1 100px', minWidth: 0 }} value={refId} onChange={e => setRefId(e.target.value)}>
          <option value="">Choose…</option>
          {opts?.[refType].filter(o => !refs.some(r => r.ref_type === refType && r.ref_id === o.id)).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        <button className="btn small secondary" style={{ flex: '0 0 auto' }} onClick={addRef}>Link</button>
      </div>
    </div>
  );
}

function ConnectForm({ concepts, defaultFrom, onConnect }: { concepts: Concept[]; defaultFrom?: number; onConnect: (a: number, b: number, l: string) => void }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [label, setLabel] = useState('');
  useEffect(() => { if (defaultFrom) setFrom(String(defaultFrom)); }, [defaultFrom]);
  const sorted = useMemo(() => [...concepts].sort((a, b) => a.name.localeCompare(b.name)), [concepts]);
  const f = from || String(sorted[0]?.id ?? ''), t = to || String(sorted[0]?.id ?? '');
  return (
    <div className="card">
      <h3>Connect two concepts</h3>
      <div className="row">
        <div><label htmlFor="nl-from">From</label><select id="nl-from" value={f} onChange={e => setFrom(e.target.value)}>{sorted.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label htmlFor="nl-to">To</label><select id="nl-to" value={t} onChange={e => setTo(e.target.value)}>{sorted.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label htmlFor="nl-label">Relation</label><input id="nl-label" placeholder="e.g. confounded by" value={label} onChange={e => setLabel(e.target.value)} /></div>
        <button className="btn" onClick={() => { onConnect(Number(f), Number(t), label.trim()); setLabel(''); }}>Connect</button>
      </div>
    </div>
  );
}
