import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { CUT, ESCAPED, TAG, thinking } from './plain.js';

/** Formatting only: no pictures, forms, frames, styles or event handlers. `strip` removes the content too. */
const schema = {
  tagNames: [
    'p',
    'br',
    'hr',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'del',
    'ins',
    'mark',
    'small',
    'sub',
    'sup',
    'code',
    'pre',
    'kbd',
    'blockquote',
    'ul',
    'ol',
    'li',
    'dl',
    'dt',
    'dd',
    'a',
    'table',
    'caption',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td'
  ],
  attributes: { a: ['href'], ol: ['start'], td: ['colSpan', 'rowSpan'], th: ['colSpan', 'rowSpan'] },
  protocols: { href: ['http', 'https'] },
  ancestors: Object.fromEntries(['tr', 'td', 'th', 'thead', 'tbody', 'tfoot'].map(t => [t, ['table']])),
  strip: ['script', 'style', 'iframe', 'object', 'svg', 'math', 'title', 'textarea', 'select', 'template', 'noscript']
};
export const markdownPlugins = { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeRaw, [rehypeSanitize, schema]] };

/** Boxes that carry no formatting. Markdown is not read inside them, so they become empty lines. */
const BOX =
  /<\/?(?:p|div|section|article|aside|main|header|footer|nav|center|address|details|summary|figure|figcaption|form)(?:\s[^<>]*)?>/gi;
const inHtml = html =>
  html
    .replace(BOX, '<br>')
    .replace(/(<(?:td|th|li)[^>]*>)\s*(?:<br>\s*)+/gi, '$1')
    .replace(/(?:\s*<br>)+\s*(<\/(?:td|th|li)>)/gi, '$1')
    .replace(/\*\*([^*\n<]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n<]+)`/g, '<code>$1</code>')
    .replace(/>\s*\n\s*/g, '>')
    .replace(/\n\s*/g, ' ');

/** Models mix HTML into Markdown in many ways. This makes the mix readable for the Markdown parser; what is allowed is decided by `schema`. */
export function tidy(text, live) {
  let all = thinking(text).replace(/^\s*```(?:html|markdown|md)\s*\n([\s\S]*?)(?:\n```\s*$|$)/i, '$1');
  if (live) all = all.replace(CUT, '');
  return all
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/)
    .map((part, i) => {
      // Code is left alone, except when the "code" is only a tag, which no shop owner wants to read.
      if (i % 2) return new RegExp(`^\`</?(?:${TAG})\\s*/?>\`$`, 'i').test(part) ? ' ' : part;
      return part
        .replace(ESCAPED, '<$1>')
        .split(/(<(?:table|ul|ol|dl)\b[\s\S]*?<\/(?:table|ul|ol|dl)>)/i)
        .map((s, j) => {
          if (j % 2) return `\n\n${inHtml(s)}\n\n`;
          return s
            .split('\n')
            .map(line =>
              /^\s*\|/.test(line)
                ? line
                    .replace(BOX, '<br>')
                    .replace(/<br>(?:\s*<br>)+/g, '<br>')
                    .replace(/\|\s*(?:<br>\s*)+/g, '| ')
                    .replace(/(?:<br>\s*)+\|/g, '|')
                : line
                    .replace(BOX, '\n\n')
                    .replace(/<(h[1-6])(?:\s[^>]*)?>/gi, '\n\n<$1>')
                    .replace(/<\/(h[1-6])>/gi, '</$1>\n\n')
            )
            .join('\n');
        })
        .join('');
    })
    .join('');
}
