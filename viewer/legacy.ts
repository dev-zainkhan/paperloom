/**
 * Text extraction for the pre-2007 binary formats (.doc, .ppt) and RTF. Their layout
 * isn't reproduced: the viewer shows the words and says so.
 */
import { CFB } from 'xlsx';

function stream(container: any, name: string): Uint8Array | null {
  const entry = CFB.find(container, name);
  return entry?.content ? Uint8Array.from(entry.content as ArrayLike<number>) : null;
}

const cp1252 = new TextDecoder('windows-1252');
const utf16 = new TextDecoder('utf-16le');

/** Word 97-2003: the text lives in "pieces" listed in the table stream. */
export function docText(bytes: Uint8Array): string {
  const container = CFB.read(bytes, { type: 'array' });
  const word = stream(container, 'WordDocument');
  if (!word) throw new Error('This Word file could not be read.');
  const view = new DataView(word.buffer, word.byteOffset, word.byteLength);
  const flags = view.getUint16(0x0a, true);
  if (flags & 0x0100) throw new Error('This Word file is protected with a password.');
  const table = stream(container, flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw new Error('This Word file could not be read.');

  const mainLength = view.getUint32(0x4c, true);
  const clxAt = view.getUint32(0x1a2, true);
  const clxLength = view.getUint32(0x1a6, true);
  const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);

  let at = clxAt;
  const end = clxAt + clxLength;
  while (at < end && table[at] === 0x01) at += 3 + tv.getUint16(at + 1, true);
  if (table[at] !== 0x02) throw new Error('This Word file could not be read.');
  const size = tv.getUint32(at + 1, true);
  const plc = at + 5;
  const pieces = (size - 4) / 12;

  let text = '';
  for (let i = 0; i < pieces; i++) {
    const from = tv.getUint32(plc + i * 4, true);
    const to = tv.getUint32(plc + (i + 1) * 4, true);
    const fc = tv.getUint32(plc + (pieces + 1) * 4 + i * 8 + 2, true);
    const compressed = (fc & 0x40000000) !== 0;
    const start = compressed ? (fc & 0x3fffffff) / 2 : fc;
    const length = (to - from) * (compressed ? 1 : 2);
    text += (compressed ? cp1252 : utf16).decode(word.subarray(start, start + length));
  }
  return text
    .slice(0, mainLength)
    .replace(/\x13[^\x14\x15]*\x14/g, '') // Field codes such as HYPERLINK "...".
    .replace(/[\x13\x15\x01\x08]/g, '')
    .replace(/\x07/g, '\t')
    .replace(/[\r\x0b\x0c]/g, '\n');
}

/** PowerPoint 97-2003: walk the record tree and collect the text atoms, one group per slide. */
export function pptSlides(bytes: Uint8Array): string[] {
  const container = CFB.read(bytes, { type: 'array' });
  const doc = stream(container, 'PowerPoint Document');
  if (!doc) throw new Error('This PowerPoint file could not be read.');
  const view = new DataView(doc.buffer, doc.byteOffset, doc.byteLength);

  const SLIDE = 0x03ee;
  const LIST = 0x0ff0;
  const PERSIST = 0x03f3;
  const CHARS = 0x0fa0;
  const BYTES = 0x0fa8;

  const outline: string[][] = [];
  const drawn: string[][] = [];

  const walk = (from: number, to: number, into: string[] | null, inList: boolean) => {
    let at = from;
    let target = into;
    while (at + 8 <= to) {
      const head = view.getUint16(at, true);
      const type = view.getUint16(at + 2, true);
      const length = view.getUint32(at + 4, true);
      const body = at + 8;
      const end = Math.min(to, body + length);
      if (type === CHARS || type === BYTES) {
        const raw = doc.subarray(body, end);
        target?.push((type === CHARS ? utf16 : cp1252).decode(raw).replace(/[\r\x0b]/g, '\n'));
      } else if (type === PERSIST && inList) {
        target = [];
        outline.push(target);
      } else if (type === SLIDE) {
        const slide: string[] = [];
        drawn.push(slide);
        walk(body, end, slide, false);
      } else if ((head & 0x0f) === 0x0f) {
        // Instance 0 is the slide list; 1 and 2 hold masters and notes.
        const isList = type === LIST;
        if (!isList || head >> 4 === 0) walk(body, end, target, isList);
      }
      at = body + length;
    }
  };
  walk(0, doc.length, null, false);

  const count = Math.max(outline.length, drawn.length);
  return Array.from({ length: count }, (_, i) =>
    [...(outline[i] ?? []), ...(drawn[i] ?? [])].map((t) => t.trim()).filter(Boolean).join('\n'),
  );
}

export function rtfText(source: string): string {
  const skip = /^\\\*|^\\(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|themedata|generator)/;
  let out = '';
  let depth = 0;
  let skipDepth = 0;
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '{') {
      depth++;
      if (!skipDepth && skip.test(source.slice(i + 1, i + 16))) skipDepth = depth;
      i++;
    } else if (c === '}') {
      if (skipDepth === depth) skipDepth = 0;
      depth--;
      i++;
    } else if (c === '\\') {
      const hex = /^\\'([0-9a-f]{2})/i.exec(source.slice(i, i + 4));
      const word = /^\\([a-z]+)(-?\d+)? ?/i.exec(source.slice(i, i + 40));
      if (hex) {
        if (!skipDepth) out += cp1252.decode(Uint8Array.of(parseInt(hex[1], 16)));
        i += 4;
      } else if (word) {
        i += word[0].length;
        if (!skipDepth) {
          if (word[1] === 'par' || word[1] === 'line') out += '\n';
          else if (word[1] === 'tab') out += '\t';
          else if (word[1] === 'u' && word[2]) {
            out += String.fromCharCode((Number(word[2]) + 65536) % 65536);
            // The next character is the fallback for readers without Unicode.
            if (source.startsWith("\\'", i)) i += 4;
            else if (!/[\\{}]/.test(source[i] ?? '')) i++;
          }
        }
      } else {
        if (!skipDepth && /[\\{}]/.test(source[i + 1] ?? '')) out += source[i + 1];
        i += 2;
      }
    } else {
      if (!skipDepth && c !== '\r' && c !== '\n') out += c;
      i++;
    }
  }
  return out;
}
