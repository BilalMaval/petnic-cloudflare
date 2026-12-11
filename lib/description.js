// Turns a product description into structured blocks, and into plain text.
//
// Admins can write with simple marks:
//   ## Heading           a section heading
//   - item  (or * or •)  a bullet
//   **bold**             bold words
// Descriptions written without any marks (the older ones) are laid out
// sensibly too: a short line ending in ":" is a heading, a short title line on
// its own is a heading, and a run of short lines is a bullet list.

const MAX_HEADING = 90;       // longest line that can be a heading
const MAX_ITEM = 160;         // longest line that can be a bullet in an unmarked list
const BULLET = /^\s*(?:[-*•–]|\d+[.)])\s+(.*\S)\s*$/;
const MARKED_HEADING = /^\s*#{1,4}\s+(.*\S)\s*$/;

const clean = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');

// "Label: rest" or "Label – rest" at the start of an item: the label is bolded.
export function splitLabel(text) {
  const m = /^(.{2,45}?)(?::\s+|\s[–—-]\s)(.+)$/.exec(text);
  if (!m || /[.!?]$/.test(m[1])) return null;
  return { label: m[1], rest: text.slice(m[1].length).replace(/^(?::\s+|\s[–—-]\s)/, ''), sep: text.slice(m[1].length).startsWith(':') ? ': ' : ' – ' };
}

export function parseDescription(input) {
  const lines = clean(input).split('\n').map((l) => l.replace(/\s+$/, ''));
  // Groups of consecutive non-blank lines.
  const groups = [];
  let current = [];
  for (const line of lines) {
    if (line.trim() === '') { if (current.length) groups.push(current); current = []; } else current.push(line);
  }
  if (current.length) groups.push(current);

  const blocks = [];
  for (const group of groups) {
    let paragraph = [];
    let list = null;
    const flushParagraph = () => { if (paragraph.length) { blocks.push({ type: 'paragraph', text: paragraph.join(' ') }); paragraph = []; } };
    const flushList = () => { if (list) { blocks.push({ type: 'list', items: list }); list = null; } };

    const marked = group.some((l) => BULLET.test(l) || MARKED_HEADING.test(l));
    const allShort = group.length >= 2 && group.every((l) => l.trim().length <= MAX_ITEM);
    const body = group.filter((l) => !MARKED_HEADING.test(l));

    for (let i = 0; i < group.length; i += 1) {
      const raw = group[i];
      const text = raw.trim();
      const heading = MARKED_HEADING.exec(raw);
      if (heading) { flushParagraph(); flushList(); blocks.push({ type: 'heading', text: heading[1].replace(/:$/, '') }); continue; }
      const bullet = BULLET.exec(raw);
      if (bullet) { flushParagraph(); (list ||= []).push(bullet[1]); continue; }

      if (marked) {
        // Unmarked line inside a marked group: a normal paragraph line.
        flushList(); paragraph.push(text); continue;
      }
      // Unmarked group.
      const alone = group.length === 1;
      if (alone && text.length <= MAX_HEADING && (/:$/.test(text) || !/[.!,;]$/.test(text))) {
        flushParagraph(); flushList(); blocks.push({ type: 'heading', text: text.replace(/:$/, '') }); continue;
      }
      if (i === 0 && group.length > 1 && text.length <= MAX_HEADING && /:$/.test(text)) {
        // "Heading:" straight above its lines.
        blocks.push({ type: 'heading', text: text.replace(/:$/, '') }); continue;
      }
      if (allShort) { flushParagraph(); (list ||= []).push(text); continue; }
      flushList(); paragraph.push(text);
    }
    flushParagraph();
    flushList();
  }
  // A lone item is not a list: show it as a paragraph.
  return blocks.map((b) => (b.type === 'list' && b.items.length === 1 ? { type: 'paragraph', text: b.items[0] } : b));
}

// Plain text for search results, cards and Google: no marks, no line breaks.
export function plainDescription(input, max) {
  const text = clean(input)
    .split('\n')
    .map((l) => l.replace(MARKED_HEADING, '$1').replace(BULLET, '$1'))
    .join(' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!max || text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max * 0.6 ? cut.lastIndexOf(' ') : max).replace(/[\s,;:–—-]+$/, '')}…`;
}
