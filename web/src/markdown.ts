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
md.use(texmath, { engine: katex, delimiters: 'dollars', katexOptions: { throwOnError: false, output: 'htmlAndMathml' } });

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

const cache = new Map<string, string>();
export function renderMarkdown(text: string): string {
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const html = DOMPurify.sanitize(md.render(text || ''), { ADD_ATTR: ['target'] });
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
