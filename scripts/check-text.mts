// Checks how recognized lines are joined into paragraphs:  npm run check:text
import { toParagraphs, toPlainText } from '../src/lib/textLayout';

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
process.exit(failed ? 1 : 0);
