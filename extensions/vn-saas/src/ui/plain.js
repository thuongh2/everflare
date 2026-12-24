export const TAG =
  'a|abbr|address|article|aside|b|big|blockquote|br|button|caption|center|cite|code|dd|del|details|div|dl|dt|em|figure|figcaption|font|footer|form|h[1-6]|header|hr|i|iframe|img|input|ins|kbd|label|li|main|mark|nav|ol|p|pre|s|script|section|small|span|strong|style|sub|summary|sup|table|tbody|td|tfoot|th|thead|title|tr|u|ul';
export const ESCAPED = new RegExp(`(?:&lt;|\\\\<)(/?(?:${TAG})(?:\\s[^<>]*?)?/?)(?:&gt;|\\\\?>)`, 'gi');
export const thinking = text => text.replace(/<(think|thinking|reasoning)>[\s\S]*?(?:<\/\1>|$)/gi, '');
/** Hides a tag that is still being streamed in. */
export const CUT = /(?:<|&lt;)(?:\/?[a-z][^<>\n]*|\/)?$/i;

/** For the shopper chat, which shows plain text: keeps lines and bullets, removes every mark and tag. */
export const plainText = (text, live) =>
  (live ? thinking(text).replace(CUT, '') : thinking(text))
    .replace(ESCAPED, '<$1>')
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1>|$)/gi, '')
    .replace(/^\s*```\w*\s*$/gm, '')
    .replace(/>\s*\n\s*(?=<)/g, '>')
    .replace(/^[ \t]*\|.*$/gm, row =>
      /^[\s|:-]+$/.test(row)
        ? ''
        : row
            .replace(new RegExp(`</?(?:${TAG})(?:\\s[^<>]*)?/?>`, 'gi'), ' ')
            .replace(/\s+/g, ' ')
            .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
            .replace(/\s*\|\s*/g, ' – ')
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\s*<li(?:\s[^>]*)?>\s*/gi, '\n• ')
    .replace(/<\/t[dh]>\s*(?=<t[dh])/gi, ' – ')
    .replace(/<\/?(?:p|div|ul|ol|table|h[1-6]|section|blockquote)(?:\s[^>]*)?>/gi, '\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(new RegExp(`</?(?:${TAG}|tbody|thead)(?:\\s[^<>]*)?/?>`, 'gi'), '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!?\[([^\]]+)\]\([^)\s]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[*-]\s+/gm, '$1• ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/ –$/gm, ':')
    .replace(/\n(?:\s*\n)+/g, '\n\n')
    .trim();
