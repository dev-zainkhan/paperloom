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

export function toPlainText(blocks: TextBlock[]): string {
  return toParagraphs(blocks).map((p) => p.text).join('\n\n');
}
