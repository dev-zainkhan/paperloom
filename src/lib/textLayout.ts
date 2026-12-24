import type { WordParagraph } from './officeWrite';
import type { TextBlock, TextLine } from '@/types';

/** A line that reaches the right edge of its block was wrapped by the page. */
function isWrapped(line: TextLine, block: TextBlock): boolean {
  const left = Math.min(...block.lines.map((l) => l.x));
  const right = Math.max(...block.lines.map((l) => l.x + l.w));
  return block.lines.length > 1 && line.x + line.w > right - (right - left) * 0.14;
}

/** Joins a block's lines. Short lines are real line breaks: addresses, lists, headings. */
function joinLines(block: TextBlock): string {
  let text = '';
  block.lines.forEach((line, i) => {
    text += line.text.trim();
    if (i === block.lines.length - 1) return;
    const wrapped = isWrapped(line, block);
    if (wrapped && /[a-z]-$/.test(text)) text = text.slice(0, -1);
    else text += wrapped ? ' ' : '\n';
  });
  return text;
}

const isNarrow = (line: TextLine) => line.w < 0.42;

function sameRow(a: TextLine, b: TextLine): boolean {
  const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const apart = a.x + a.w <= b.x || b.x + b.w <= a.x;
  return apart && overlap > Math.min(a.h, b.h) * 0.5;
}

/** Running text in two columns also lines up; tables are short pieces, mostly with numbers. */
function isTableBlock(block: TextBlock): boolean {
  if (!block.lines.every(isNarrow)) return false;
  const words = block.lines.reduce((n, l) => n + l.text.trim().split(/\s+/).length, 0) / block.lines.length;
  return words <= 4;
}

/**
 * Puts the cells of a table back on one line. Recognition returns columns one after the
 * other, which would separate "Rent" from "850.00".
 */
function findRows(blocks: TextBlock[]): { rows: TextLine[][]; used: Set<TextBlock> } {
  const cells = blocks.filter(isTableBlock).flatMap((block) => block.lines.map((line) => ({ line, block })));
  const rows: { line: TextLine; block: TextBlock }[][] = [];
  for (const cell of [...cells].sort((a, b) => a.line.y - b.line.y)) {
    const row = rows.find((r) => r.some((other) => sameRow(other.line, cell.line)) && r.every((other) => other.line.x !== cell.line.x));
    if (row) row.push(cell);
    else rows.push([cell]);
  }
  const partnered = new Set(rows.filter((r) => r.length > 1).flatMap((r) => r.map((cell) => cell.block)));
  return {
    rows: rows.filter((r) => r.some((cell) => partnered.has(cell.block))).map((r) => r.map((cell) => cell.line).sort((a, b) => a.x - b.x)),
    used: partnered,
  };
}

/** Turns recognized text back into headings, paragraphs and table rows (cells split by tabs). */
export function toParagraphs(blocks: TextBlock[]): WordParagraph[] {
  const heights = blocks.flatMap((b) => b.lines.map((l) => l.h)).sort((a, b) => a - b);
  const typical = heights[Math.floor(heights.length / 2)] ?? 0;
  const { rows, used } = findRows(blocks);

  const parts = blocks
    .filter((block) => !used.has(block))
    .map((block) => {
      if (!block.lines.length) return { y: 0, text: block.text.trim() };
      const text = joinLines(block);
      const height = Math.max(...block.lines.map((l) => l.h));
      const isHeading = typical > 0 && block.lines.length <= 2 && text.length < 90;
      const heading: 1 | 2 | undefined =
        isHeading && height > typical * 1.75 ? 1 : isHeading && height > typical * 1.35 ? 2 : undefined;
      return { y: block.lines[0].y, text, heading };
    });

  // Rows close together form one table.
  let table: { y: number; bottom: number; text: string } | undefined;
  for (const row of rows) {
    const text = row.map((l) => l.text.trim()).join('\t');
    const y = Math.min(...row.map((l) => l.y));
    const bottom = Math.max(...row.map((l) => l.y + l.h));
    if (table && y - table.bottom < (bottom - y) * 2.5) {
      table.text += `\n${text}`;
      table.bottom = bottom;
    } else {
      table = { y, bottom, text };
      const at = parts.findIndex((p) => p.y > y);
      parts.splice(at < 0 ? parts.length : at, 0, table as { y: number; text: string });
    }
  }

  return parts.filter((p) => p.text).map(({ text, ...p }) => ('heading' in p && p.heading ? { text, heading: p.heading } : { text }));
}

interface Column {
  left: number;
  right: number;
}

const shared = (a: TextLine, c: Column) => Math.min(a.x + a.w, c.right) - Math.max(a.x, c.left);

/** Lines side by side form a row. */
function groupRows(lines: TextLine[]): TextLine[][] {
  const rows: TextLine[][] = [];
  for (const line of [...lines].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const row = rows.find((r) => {
      const gap = (other: TextLine) => Math.max(other.x - line.x - line.w, line.x - other.x - other.w);
      const nearest = r.reduce((best, other) => (gap(other) < gap(best) ? other : best));
      return sameRow(nearest, line);
    });
    if (row) row.push(line);
    else rows.push([line]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x));
}

/**
 * A page scanned slightly askew puts the end of a row lower than its start. Tries small
 * angles and keeps the one that lines the cells up best.
 */
function straightRows(lines: TextLine[]): TextLine[][] {
  let best = { rows: groupRows(lines), unevenness: Infinity };
  for (const tilt of [0, ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [n * 0.005, n * -0.005])]) {
    const rows = groupRows(lines.map((l) => ({ ...l, y: l.y - l.x * tilt })));
    const unevenness = rows.reduce((sum, r) => sum + r.reduce((s, l, i) => s + (i ? Math.abs(l.y + l.h / 2 - r[i - 1].y - r[i - 1].h / 2) : 0), 0), 0);
    if (rows.length < best.rows.length || (rows.length === best.rows.length && unevenness < best.unevenness - 0.002)) best = { rows, unevenness };
  }
  return best.rows;
}

/** Where the columns of a page are, worked out from the rows that have several cells. */
function findColumns(rows: TextLine[][]): Column[] {
  const cells = rows.filter((r) => r.length > 1).flatMap((row) => row.map((line) => ({ line, row })));
  let columns: (Column & { rows: Set<TextLine[]> })[] = [];
  // Narrow cells first: they show the columns. Wide ones may be headings above several.
  for (const { line, row } of cells.sort((a, b) => a.line.w - b.line.w)) {
    const under = columns.filter((c) => shared(line, c) > 0);
    const oneColumn = under.every((c, i) => !c.rows.has(row) && under.slice(i + 1).every((d) => ![...c.rows].some((r) => d.rows.has(r))));
    if (!oneColumn) continue;
    columns = columns.filter((c) => !under.includes(c));
    columns.push({
      left: Math.min(line.x, ...under.map((c) => c.left)),
      right: Math.max(line.x + line.w, ...under.map((c) => c.right)),
      rows: new Set([row, ...under.flatMap((c) => [...c.rows])]),
    });
  }
  return columns.sort((a, b) => a.left - b.left).map(({ left, right }) => ({ left, right }));
}

/** Lays the recognized text of a page out in rows and columns, for a spreadsheet. */
export function toTable(blocks: TextBlock[]): string[][] {
  const rows = straightRows(blocks.flatMap((b) => b.lines).filter((l) => l.text.trim()));
  const columns = findColumns(rows);
  const columnOf = (line: TextLine) => {
    // By its left edge, so a heading over several columns starts in the first of them.
    const distance = (c: Column) => Math.max(c.left - line.x, line.x - c.right, 0);
    return columns.reduce((best, c, i) => (distance(c) < distance(columns[best]) ? i : best), 0);
  };
  return rows.map((row) => {
    const out: string[] = [];
    for (const line of row) {
      const at = columnOf(line);
      while (out.length <= at) out.push('');
      out[at] = out[at] ? `${out[at]} ${line.text.trim()}` : line.text.trim();
    }
    return out;
  });
}

export function toPlainText(blocks: TextBlock[]): string {
  return toParagraphs(blocks).map((p) => p.text).join('\n\n');
}
