// Runs every PDF, Word and PowerPoint function on real files:  npm run check:documents
// Pass a folder to keep the results:  npm run check:documents -- C:\temp\out
import { webcrypto } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts, degrees } from '@cantoo/pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';
import * as pdf from '../src/lib/pdfEdit';
import { buildDocx, buildPptx } from '../src/lib/officeWrite';
import { parsePageRange, uniqueNames } from '../src/lib/format';

globalThis.crypto ??= webcrypto as Crypto;
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'paperloom-'));
mkdirSync(out, { recursive: true });
let failed = 0;

async function check(name: string, run: () => Promise<unknown> | unknown) {
  try {
    const note = await run();
    console.log(`ok    ${name}${note ? `  (${note})` : ''}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${err instanceof Error ? err.stack : err}`);
  }
}
const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const keep = (name: string, data: Uint8Array) => writeFileSync(join(out, name), data);

const jpeg = new Uint8Array(readFileSync(join(process.cwd(), 'scripts/fixtures/page.jpg')));
const photo = { jpeg, width: 900, height: 1200 };

async function sample(pages: number, rotations: number[] = []) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Page ${i + 1}`, { x: 40, y: 540, size: 24, font });
    if (rotations[i]) page.setRotation(degrees(rotations[i]));
  }
  return doc.save();
}

const five = await sample(5);

await check('photos to PDF with a text layer', async () => {
  const lines = [{ text: 'Invoice “42” – total €9', x: 0.1, y: 0.1, w: 0.5, h: 0.04 }, { text: 'اردو', x: 0.1, y: 0.2, w: 0.2, h: 0.03 }];
  const bytes = await pdf.imagesToPdf([{ ...photo, lines }, photo], 'Scan', 'a4');
  keep('scan.pdf', bytes);
  same(await pdf.pageCount(bytes), 2);
  // The photo must be stored as is, not re-encoded.
  if (Buffer.from(bytes).indexOf(Buffer.from(jpeg.subarray(0, 400))) < 0) throw new Error('the JPEG was altered');
});
await check('fit and letter paper sizes', async () => {
  for (const paper of ['fit', 'letter'] as const) await pdf.imagesToPdf([photo], 'x', paper);
});
await check('merge', async () => same(await pdf.pageCount(await pdf.mergePdfs([five, await sample(3)])), 8));
await check('reorder, delete and rotate pages', async () => {
  const bytes = await pdf.arrangePages(five, [{ index: 4 }, { index: 0, rotate: 90 }]);
  const doc = await PDFDocument.load(bytes);
  same([doc.getPageCount(), doc.getPage(1).getRotation().angle], [2, 90]);
});
await check('lock, then refuse without the password', async () => {
  const locked = await pdf.lockPdf(five, 'secret');
  keep('locked.pdf', locked);
  let code = '';
  await pdf.openPdf(locked).catch((e) => (code = e.code));
  same(code, 'ERR_PDF_PASSWORD');
  code = '';
  await pdf.unlockPdf(locked, 'wrong').catch((e) => (code = e.code));
  same(code, 'ERR_PDF_PASSWORD');
});
await check('unlock with the password', async () => {
  const open = await pdf.unlockPdf(await pdf.lockPdf(five, 'secret'), 'secret');
  keep('unlocked.pdf', open);
  same(await pdf.pageCount(open), 5);
});
await check('every PDF version gets strong encryption', async () => {
  for (const version of ['1.2', '1.3', '1.4', '1.6', '1.7', '2.0']) {
    const older = Buffer.from(five);
    older.write(`%PDF-${version}`, 0, 'latin1');
    const locked = await pdf.lockPdf(older, 'secret');
    const text = Buffer.from(locked).toString('latin1');
    // V 4 with AESV2 is 128-bit AES. V 1 would be 40-bit RC4.
    if (!/\/V 4\b/.test(text) || !text.includes('/AESV2')) throw new Error(`PDF ${version} got weak encryption`);
    same(await pdf.pageCount(await pdf.unlockPdf(locked, 'secret')), 5);
  }
});
await check('author-restricted PDF asks for the owner password', async () => {
  const doc = await PDFDocument.load(five);
  doc.encrypt({ userPassword: '', ownerPassword: 'boss', permissions: { modifying: false } });
  const restricted = await doc.save();
  keep('restricted.pdf', restricted);
  let message = '';
  await pdf.addWatermark(restricted, 'X', 0.2).catch((e) => (message = e.message));
  if (!message.includes('restricted changes')) throw new Error(`got: ${message}`);
  let code = '';
  await pdf.unlockPdf(restricted, 'nope').catch((e) => (code = e.code));
  same(code, 'ERR_PDF_PASSWORD');
  same(await pdf.pageCount(await pdf.unlockPdf(restricted, 'boss')), 5);
});
await check('unlock refuses a PDF without a password', async () => {
  let message = '';
  await pdf.unlockPdf(five, 'x').catch((e) => (message = e.message));
  same(message, 'This PDF has no password.');
});
await check('page numbers and watermark on rotated pages', async () => {
  const turned = await sample(4, [0, 90, 180, 270]);
  const numbered = await pdf.addPageNumbers(turned, { position: 'right', style: 'of', startAt: 1 });
  keep('numbered.pdf', await pdf.addWatermark(numbered, 'CONFIDENTIAL', 0.18));
});
await check('signature on rotated pages', async () => {
  const sign = { path: 'M10 60 C40 -10 60 110 90 40 S150 20 190 70', width: 200, height: 100, strokeWidth: 5 };
  const turned = await sample(4, [0, 90, 180, 270]);
  keep('signed.pdf', await pdf.placeSignature(turned, sign, [0, 1, 2, 3].map((page) => ({ page, x: 0.55, y: 0.8, width: 0.35, color: '#1B3FA8' }))));
});
await check('compress keeps text and replaces photos', async () => {
  const big = await pdf.imagesToPdf([photo, photo], 'x', 'a4');
  const small = await pdf.shrinkImages(big, async () => ({ jpeg: jpeg.slice(0, Math.floor(jpeg.length / 2)), width: 450, height: 600 }));
  if (small.length > big.length * 0.65) throw new Error(`only ${big.length} -> ${small.length}`);
  return `${big.length} -> ${small.length}`;
});
await check('Word export', () => {
  const bytes = buildDocx(
    [{ paragraphs: [{ text: 'Title & <heading>', heading: 1 }, { text: 'First line\nsecond line' }] }, photo, { paragraphs: [] }],
    'Test "doc"',
  );
  keep('export.docx', bytes);
  if (!strFromU8(unzipSync(bytes)['word/document.xml']).includes('Title &amp; &lt;heading&gt;')) throw new Error('text is missing');
});
await check('PowerPoint export', () => {
  const bytes = buildPptx([{ ...photo, text: 'Alt & text' }, photo], 'Test deck');
  keep('export.pptx', bytes);
  same(Object.keys(unzipSync(bytes)).filter((n) => /slides\/slide\d/.test(n)).length, 2);
});
await check('page ranges', () => {
  same(parsePageRange('1-3, 5', 6), [0, 1, 2, 4]);
  same(parsePageRange('4-', 6), [3, 4, 5]);
  same(parsePageRange('0', 6), null);
  same(parsePageRange('7', 6), null);
  same(parsePageRange('abc', 6), null);
});
await check('repeated file names are kept apart', () => {
  same(uniqueNames(['a.jpg', 'A.jpg', 'a (2).jpg', 'b.jpg']), ['a.jpg', 'A (2).jpg', 'a (2) (2).jpg', 'b.jpg']);
});

// Results are only kept when a folder was given, or to look into a failure.
if (!process.argv[2] && !failed) rmSync(out, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed. Files: ${out}` : '\nAll passed.');
process.exit(failed ? 1 : 0);
