// Text transforms for the selection toolbar in the Markdown editor.

/** A replacement of value[from, to) with `insert`, and the selection to show afterwards. */
export type Edit = { from: number; to: number; insert: string; selStart: number; selEnd: number };

const HEADING = /^(#{1,6})[ \t]+/;

/** The whole lines a selection touches. */
function lineSpan(value: string, s: number, e: number) {
  const from = value.lastIndexOf('\n', s - 1) + 1;
  // A selection ending just after a newline doesn't include the next line.
  const endAt = e > s && value[e - 1] === '\n' ? e - 1 : e;
  const nl = value.indexOf('\n', endAt);
  return { from, to: nl < 0 ? value.length : nl };
}

/** Heading level (1–6) of the line the selection starts on, or 0. */
export function headingLevel(value: string, s: number) {
  const from = value.lastIndexOf('\n', s - 1) + 1;
  const line = value.slice(from, from + 40);
  return HEADING.exec(line.slice(MARKER.exec(line)![1].length))?.[1].length ?? 0;
}

/** Make the selected lines headings of `level`; if they already are, make them plain text. */
export function toggleHeading(value: string, s: number, e: number, level: number): Edit {
  while (s < e && /\s/.test(value[s])) s++;
  while (e > s && /\s/.test(value[e - 1])) e--;
  const { from, to } = lineSpan(value, s, e);
  const lines = value.slice(from, to).split('\n');
  // List / quote markers ("1. ", "- ", "> ") stay in front of the heading: "1. # Title".
  const markerOf = (l: string) => MARKER.exec(l)![1];
  const content = (l: string) => l.slice(markerOf(l).length);
  const filled = lines.filter(l => content(l).trim());
  const already = filled.length > 0 && filled.every(l => HEADING.exec(content(l))?.[1].length === level);
  const headText = (c: string) => { const bare = c.replace(HEADING, ''); return already ? bare : '#'.repeat(level) + ' ' + bare; };
  const head = (l: string) => (content(l).trim() ? markerOf(l) + headText(content(l)) : l);

  const marker = markerOf(lines[0]);
  s = Math.max(s, from + marker.length);
  const before = value.slice(from + marker.length, s), after = value.slice(e, to);
  const plainBefore = /^(#{1,6}[ \t]+)?\s*$/.test(before);
  // A heading is always a whole line, so text around a partial selection moves onto
  // its own lines (indented to stay in the same list item) and only the selection becomes the heading.
  if (already || s >= e || (plainBefore && !after.trim())) {
    const insert = lines.map(head).join('\n');
    return { from, to, insert, selStart: from, selEnd: from + insert.length };
  }
  const indent = marker.replace(/[^\s>]/g, ' ');
  const lead = plainBefore ? '' : marker + before.trimEnd() + '\n';
  const [first, ...rest] = value.slice(s, e).split('\n');
  const heading = (plainBefore ? marker : indent) + headText(first) + rest.map(l => '\n' + head(l)).join('');
  const tail = after.trim() ? '\n' + (rest.length ? markerOf(lines[lines.length - 1]).replace(/[^\s>]/g, ' ') : indent) + after.trimStart() : '';
  const insert = lead + heading + tail;
  return { from, to, insert, selStart: from + lead.length, selEnd: from + lead.length + heading.length };
}

const MARKER = /^(\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?)/;

/** Whether the selection is inside, or is, a ==highlight==. */
export function isHighlighted(value: string, s: number, e: number) {
  const sel = value.slice(s, e).trim();
  if (sel.length > 4 && sel.startsWith('==') && sel.endsWith('==')) return true;
  return value.slice(s - 2, s) === '==' && value.slice(e, e + 2) === '==';
}

// List, quote and heading markers stay outside the highlight.
const LINE_PREFIX = /^(\s*(?:>\s*)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?)/;

/** Wrap the selection in ==…== (line by line), or unwrap it if it's already highlighted. */
export function toggleHighlight(value: string, s: number, e: number): Edit | null {
  while (s < e && /\s/.test(value[s])) s++;
  while (e > s && /\s/.test(value[e - 1])) e--;
  if (s === e) return null;

  if (value.slice(s - 2, s) === '==' && value.slice(e, e + 2) === '==') {
    const insert = value.slice(s, e);
    return { from: s - 2, to: e + 2, insert, selStart: s - 2, selEnd: s - 2 + insert.length };
  }
  const sel = value.slice(s, e);
  if (sel.length > 4 && sel.startsWith('==') && sel.endsWith('==')) {
    const insert = sel.slice(2, -2);
    return { from: s, to: e, insert, selStart: s, selEnd: s + insert.length };
  }

  const atLineStart = s === 0 || value[s - 1] === '\n';
  const insert = sel.replace(/==/g, '').split('\n').map((line, i) => {
    const prefix = i > 0 || atLineStart ? LINE_PREFIX.exec(line)![1] : '';
    const rest = line.slice(prefix.length);
    const text = rest.trim();
    if (!text) return line;
    const lead = rest.slice(0, rest.length - rest.trimStart().length);
    const trail = rest.slice(rest.trimEnd().length);
    return `${prefix}${lead}==${text}==${trail}`;
  }).join('\n');
  return { from: s, to: e, insert, selStart: s, selEnd: s + insert.length };
}

/** Pixel position of character `pos` inside a textarea, relative to its padding box. */
export function caretXY(ta: HTMLTextAreaElement, pos: number) {
  const cs = getComputedStyle(ta);
  const div = document.createElement('div');
  for (const p of ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight',
    'textTransform', 'wordSpacing', 'textIndent', 'tabSize'] as const) div.style[p] = cs[p];
  Object.assign(div.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px',
    whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  div.textContent = ta.value.slice(0, pos);
  const span = document.createElement('span');
  span.textContent = ta.value.slice(pos, pos + 1) || '.';
  div.appendChild(span);
  document.body.appendChild(div);
  const r = { top: span.offsetTop - ta.scrollTop, left: span.offsetLeft, lineHeight: span.offsetHeight };
  div.remove();
  return r;
}
