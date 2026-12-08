// Markdown → sanitised HTML: GFM tables, task lists, fenced code with highlighting, KaTeX maths.
import MarkdownIt, { type Token } from 'markdown-it';
// @ts-expect-error: no types shipped
import texmath from 'markdown-it-texmath';
import katex from 'katex';
import hljs from 'highlight.js/lib/common';
import DOMPurify from 'dompurify';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight(code, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try { return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch { /* fall through */ }
    }
    return escapeHtml(code);
  },
});
md.use(texmath, { engine: katex, delimiters: ['dollars', 'brackets'], katexOptions: { throwOnError: false, output: 'htmlAndMathml' } });

// ==text== → <mark>text</mark> (yellow highlight). The inside is parsed as normal inline Markdown.
md.inline.ruler.before('emphasis', 'mark', (state, silent) => {
  const start = state.pos, src = state.src;
  if (src.charCodeAt(start) !== 0x3d || src.charCodeAt(start + 1) !== 0x3d || src.charCodeAt(start + 2) === 0x3d) return false;
  const end = src.indexOf('==', start + 2);
  if (end < 0 || end + 2 > state.posMax) return false;
  const inner = src.slice(start + 2, end);
  if (!inner || /^\s|\s$/.test(inner)) return false; // "a == b" isn't a highlight
  if (!silent) {
    state.push('mark_open', 'mark', 1);
    const max = state.posMax;
    state.pos = start + 2;
    state.posMax = end;
    state.md.inline.tokenize(state);
    state.posMax = max;
    state.push('mark_close', 'mark', -1);
  }
  state.pos = end + 2;
  return true;
});

// Section headings are h3 in the page, so "#" inside notes renders as h3, "##" as h4, ...
const shift = (tag: string) => 'h' + Math.min(6, Number(tag.slice(1)) + 2);
md.renderer.rules.heading_open = (tokens, i) => `<${shift(tokens[i].tag)}>`;
md.renderer.rules.heading_close = (tokens, i) => `</${shift(tokens[i].tag)}>\n`;

// Links open in a new tab.
const defaultLinkOpen = md.renderer.rules.link_open || ((t, i, o, e, s) => s.renderToken(t, i, o));
md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
  const href = String(tokens[i].attrGet('href') || '');
  if (!href.startsWith('#')) { tokens[i].attrSet('target', '_blank'); tokens[i].attrSet('rel', 'noopener noreferrer'); }
  return defaultLinkOpen(tokens, i, opts, env, self);
};

// Images: uploading placeholders, lazy loading.
md.renderer.rules.image = (tokens, i) => {
  const t = tokens[i], src = String(t.attrGet('src') || ''), alt = escapeHtml(t.content || '');
  if (src.startsWith('uploading:')) return `<span class="img-uploading">Uploading ${alt.replace(/^Uploading\s*/, '')}</span>`;
  if (src.startsWith('img:')) return '<span class="muted">[missing image]</span>';
  return `<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy">`;
};

// Tables get a scroll wrapper (prototype's .md-table).
md.renderer.rules.table_open = () => '<div class="md-table"><table>\n';
md.renderer.rules.table_close = () => '</table></div>\n';

// Task lists: "- [ ] text" → checkbox carrying the source line so a tick can update the text.
const TASK = /^\[([ xX])\]\s/;
md.core.ruler.after('inline', 'task-lists', state => {
  const toks = state.tokens;
  for (let i = 2; i < toks.length; i++) {
    const inline = toks[i];
    if (inline.type !== 'inline' || toks[i - 1].type !== 'paragraph_open' || toks[i - 2].type !== 'list_item_open') continue;
    const first = inline.children?.[0];
    const m = first && first.type === 'text' ? TASK.exec(first.content) : null;
    if (!m || !first || !inline.map) continue;
    first.content = first.content.slice(m[0].length);
    const box = new state.Token('html_inline', '', 0) as Token;
    box.content = `<input type="checkbox" class="task" data-line="${inline.map[0]}"${m[1] !== ' ' ? ' checked' : ''}> `;
    inline.children!.unshift(box);
    toks[i - 2].attrJoin('class', 'task-item');
  }
});

// Maths pasted from chat assistants often loses its backslashes: a display formula becomes
// "[" / formula / "]" on their own lines and inline maths "( \mu_x )". Turn those back into
// $$…$$ and $…$ (only when the inside looks like TeX), leaving code blocks alone.
const TEXISH = /\\[a-zA-Z]+|[_^]\{/;
const INLINE_PAREN = /\(\s((?:[^()\n]|\([^()\n]*\))+?)\s\)/g;
function normalizeMath(text: string): string {
  if (!/[[(]/.test(text)) return text;
  const lines = text.split('\n'), out: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; out.push(line); continue; }
    if (f) { fence = f[1]; out.push(line); continue; }
    if (line.trim() === '[') {
      const end = lines.findIndex((l, j) => j > i && l.trim() === ']');
      const body = end > 0 ? lines.slice(i + 1, end) : [];
      if (body.length && body.every(l => l.trim()) && TEXISH.test(body.join(' '))) {
        const pad = line.slice(0, line.indexOf('['));
        out.push(pad + '$$', ...body, pad + '$$');
        i = end;
        continue;
      }
    }
    out.push(line.includes('(') && !line.includes('`')
      ? line.replace(INLINE_PAREN, (m, tex: string) => (TEXISH.test(tex) ? `$${tex.trim()}$` : m))
      : line);
  }
  return out.join('\n');
}

const cache = new Map<string, string>();
export function renderMarkdown(text: string): string {
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const html = DOMPurify.sanitize(md.render(normalizeMath(text || '')), { ADD_ATTR: ['target'] });
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  cache.set(text, html);
  return html;
}

/** Flip "[ ]" ↔ "[x]" on a given source line. */
export function toggleTask(text: string, line: number): string {
  const lines = text.split('\n');
  const l = lines[line];
  if (l == null) return text;
  lines[line] = l.replace(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/, (_, pre, c) => `${pre}[${c === ' ' ? 'x' : ' '}]`);
  return lines.join('\n');
}
