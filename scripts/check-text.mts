// Checks how recognized lines are joined into paragraphs:  npm run check:text
import { toParagraphs, toPlainText, toTable } from '../src/lib/textLayout';

const line = (text: string, x: number, y: number, w: number, h = 0.02) => ({ text, x, y, w, h });
let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${ok ? '' : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`);
};

const body = { text: '', lines: [line('This line was wrapped by the page and contin-', 0.1, 0.3, 0.8), line('ues here until the end of the row where it', 0.1, 0.33, 0.79), line('stops.', 0.1, 0.36, 0.1)] };
check('wrapped lines join, hyphens close', toParagraphs([body]), [{ text: 'This line was wrapped by the page and continues here until the end of the row where it stops.' }]);

const address = { text: '', lines: [line('Paper Street 5', 0.1, 0.1, 0.3), line('10115 Berlin', 0.1, 0.13, 0.22), line('Germany, Europe and more', 0.1, 0.16, 0.5)] };
check('short lines stay separate', toParagraphs([address]), [{ text: 'Paper Street 5\n10115 Berlin\nGermany, Europe and more' }]);

const title = { text: '', lines: [line('Big title', 0.1, 0.05, 0.5, 0.05)] };
const sub = { text: '', lines: [line('A smaller heading', 0.1, 0.2, 0.4, 0.029)] };
check('headings by size', toParagraphs([title, sub, body]).map((p) => p.heading ?? 0), [1, 2, 0]);
const costs = [
  { text: '', lines: [line('2. Costs', 0.1, 0.5, 0.2, 0.03)] },
  { text: '', lines: [line('Monthly rent', 0.1, 0.55, 0.15)] },
  { text: '', lines: [line('Heating', 0.1, 0.59, 0.1)] },
  { text: '', lines: [line('850.00', 0.7, 0.551, 0.08), line('120.00', 0.7, 0.591, 0.08)] },
];
check('table cells share a line', toParagraphs([body, ...costs]).slice(1), [{ text: '2. Costs', heading: 2 }, { text: 'Monthly rent\t850.00\nHeating\t120.00' }]);

const column = (x: number, words: string) => ({ text: '', lines: [0, 1, 2].map((i) => line(words, x, 0.2 + i * 0.03, 0.4)) });
check('two columns of prose stay apart', toParagraphs([column(0.05, 'the left column has long running text'), column(0.55, 'the right column has other running text')]).length, 2);
check('nothing recognized', toPlainText([]), '');

// Tables. Recognition returns the cells column by column, or as blocks in any order.
const cells = (rows: [string, number, number][][], tilt = 0) => {
  const lines = rows.flatMap((row, r) => row.map(([text, x, w]) => line(text, x, 0.2 + r * 0.04 + x * tilt, w)));
  return lines.sort((a, b) => a.x - b.x).map((l) => ({ text: l.text, lines: [l] }));
};
const invoice: [string, number, number][][] = [
  [['Item', 0.1, 0.05], ['Qty', 0.5, 0.04], ['Price', 0.65, 0.06], ['Total', 0.84, 0.06]],
  [['Paper A4, 80 g', 0.1, 0.18], ['12', 0.51, 0.02], ['4.50', 0.67, 0.04], ['54.00', 0.85, 0.05]],
  [['Pens', 0.1, 0.05], ['100', 0.5, 0.03], ['0.35', 0.67, 0.04], ['35.00', 0.85, 0.05]],
  [['Grand total', 0.65, 0.14], ['89.00', 0.85, 0.05]],
];
const table = [['Item', 'Qty', 'Price', 'Total'], ['Paper A4, 80 g', '12', '4.50', '54.00'], ['Pens', '100', '0.35', '35.00'], ['', '', 'Grand total', '89.00']];
check('table in rows and columns', toTable(cells(invoice)), table);
for (const tilt of [0.03, -0.03]) check(`table on a page tilted by ${tilt}`, toTable(cells(invoice, tilt)), table);
check('empty cells keep their place', toTable(cells([
  [['Mon', 0.1, 0.05], ['9:00', 0.4, 0.05], ['17:00', 0.7, 0.06]],
  [['Tue', 0.1, 0.05], ['17:30', 0.7, 0.06]],
])), [['Mon', '9:00', '17:00'], ['Tue', '', '17:30']]);
check('heading above two columns', toTable(cells([
  [['Name', 0.1, 0.06], ['Working hours', 0.4, 0.4]],
  [['Ali', 0.1, 0.04], ['9:00', 0.42, 0.05], ['17:00', 0.7, 0.06]],
  [['Sara', 0.1, 0.05], ['8:00', 0.42, 0.05], ['16:00', 0.7, 0.06]],
])), [['Name', 'Working hours'], ['Ali', '9:00', '17:00'], ['Sara', '8:00', '16:00']]);
check('running text stays in the first column', toTable([body]).map((r) => r.length), [1, 1, 1]);
check('no table from nothing', toTable([]), []);
process.exit(failed ? 1 : 0);
