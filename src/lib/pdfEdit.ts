/**
 * PDF editing on raw bytes. No React Native imports, so scripts/check-documents.mts
 * can run every function here in Node.
 */
import {
  appendBezierCurve,
  clip,
  closePath,
  concatTransformationMatrix,
  degrees,
  endPath,
  LineCapStyle,
  lineTo,
  moveTo,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHeader,
  PDFName,
  PDFNumber,
  PDFRawStream,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from '@cantoo/pdf-lib';

export interface TextLayerLine {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImagePage {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** Recognized text, drawn invisibly so the PDF can be searched and copied from. */
  lines?: TextLayerLine[];
}

export type PaperSize = 'fit' | 'a4' | 'letter';

const PAPER = { a4: [595.28, 841.89], letter: [612, 792] } as const;

export class PdfPasswordError extends Error {
  code = 'ERR_PDF_PASSWORD';
}

export async function openPdf(bytes: Uint8Array, password?: string): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, password === undefined ? {} : { password });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/encrypt|password/i.test(message)) {
      if (password !== undefined) throw new PdfPasswordError('That password is not correct.');
      // Some PDFs open for everyone, but their author reserved changes for the owner password.
      const readable = await PDFDocument.load(bytes, { password: '' }).then(() => true, () => false);
      throw new PdfPasswordError(
        readable
          ? 'The author of this PDF has restricted changes. If you know the owner password, use the Remove password tool first.'
          : 'This PDF is protected with a password. Remove the password first.',
      );
    }
    throw new Error('This file could not be read as a PDF.');
  }
}

/** The built-in PDF fonts only cover Western European letters; anything else would throw. */
function latin1(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '');
}

function drawTextLayer(page: PDFPage, font: PDFFont, lines: TextLayerLine[], box: { x: number; y: number; w: number; h: number }) {
  for (const line of lines) {
    const text = latin1(line.text).trim();
    if (!text) continue;
    const width = font.widthOfTextAtSize(text, 1);
    const lineW = line.w * box.w;
    const lineH = line.h * box.h;
    if (width <= 0 || lineW <= 0 || lineH <= 0) continue;
    page.drawText(text, {
      x: box.x + line.x * box.w,
      y: box.y + box.h - (line.y + line.h) * box.h + lineH * 0.2,
      // Match the line's printed width, so selecting text highlights the right words.
      size: Math.min(lineW / width, lineH * 1.5),
      font,
      opacity: 0,
    });
  }
}

async function newPdf(pages: ImagePage[], title: string): Promise<PDFDocument> {
  if (!pages.length) throw new Error('There are no pages to export.');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setProducer('Paperloom');
  pdf.setCreator('Paperloom');
  return pdf;
}

/** Puts photos into a PDF as they are: no re-compression, so nothing gets blurrier. */
export async function imagesToPdf(pages: ImagePage[], title: string, paper: PaperSize): Promise<Uint8Array> {
  const pdf = await newPdf(pages, title);
  const font = pages.some((p) => p.lines?.length) ? await pdf.embedFont(StandardFonts.Helvetica) : null;

  for (const input of pages) {
    const image = await pdf.embedJpg(input.jpeg);
    const ratio = input.height / input.width;
    let pageW: number;
    let pageH: number;
    if (paper === 'fit') {
      pageW = ratio >= 1 ? PAPER.a4[0] : PAPER.a4[1];
      pageH = pageW * ratio;
    } else {
      const [short, long] = PAPER[paper];
      [pageW, pageH] = ratio >= 1 ? [short, long] : [long, short];
    }
    const w = Math.min(pageW, pageH / ratio);
    const h = w * ratio;
    const box = { x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
    const page = pdf.addPage([pageW, pageH]);
    page.drawImage(image, { x: box.x, y: box.y, width: w, height: h });
    if (font && input.lines?.length) drawTextLayer(page, font, input.lines, box);
  }
  return pdf.save();
}

const MM = 72 / 25.4;
/** The size of bank and identity cards everywhere (ISO 7810 ID-1), and its rounded corners. */
const CARD = { long: 85.6 * MM, corner: 3.18 * MM };
export const CARDS_PER_SHEET = 2;

/** Puts the front and back of cards on one sheet, in real size, like a photocopy. */
export async function cardsToPdf(sides: ImagePage[], title: string, paper: PaperSize): Promise<Uint8Array> {
  const pdf = await newPdf(sides, title);
  const font = sides.some((p) => p.lines?.length) ? await pdf.embedFont(StandardFonts.Helvetica) : null;
  const [pageW, pageH] = PAPER[paper === 'letter' ? 'letter' : 'a4'];
  const gap = 14 * MM;

  for (let i = 0; i < sides.length; i += CARDS_PER_SHEET) {
    const cards = sides.slice(i, i + CARDS_PER_SHEET).map((side) => {
      const scale = CARD.long / Math.max(side.width, side.height);
      return { side, w: side.width * scale, h: side.height * scale };
    });
    const page = pdf.addPage([pageW, pageH]);
    let top = (pageH + cards.reduce((sum, card) => sum + card.h, 0) + gap * (cards.length - 1)) / 2;
    for (const { side, w, h } of cards) {
      const box = { x: (pageW - w) / 2, y: top - h, w, h };
      page.pushOperators(pushGraphicsState(), ...roundedBox(box, CARD.corner), clip(), endPath());
      page.drawImage(await pdf.embedJpg(side.jpeg), { x: box.x, y: box.y, width: w, height: h });
      page.pushOperators(popGraphicsState());
      if (font && side.lines?.length) drawTextLayer(page, font, side.lines, box);
      top -= h + gap;
    }
  }
  return pdf.save();
}

function roundedBox({ x, y, w, h }: { x: number; y: number; w: number; h: number }, r: number) {
  // How far the control points of a quarter circle are from its corner.
  const k = r * 0.4477;
  return [
    moveTo(x + r, y),
    lineTo(x + w - r, y),
    appendBezierCurve(x + w - k, y, x + w, y + k, x + w, y + r),
    lineTo(x + w, y + h - r),
    appendBezierCurve(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h),
    appendBezierCurve(x + k, y + h, x, y + h - k, x, y + h - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + k, x + k, y, x + r, y),
    closePath(),
  ];
}

export async function mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const bytes of files) {
    const src = await openPdf(bytes);
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  }
  out.setProducer('Paperloom');
  return out.save();
}

export interface PagePlan {
  /** Zero-based page in the original file. */
  index: number;
  /** Extra clockwise rotation in degrees. */
  rotate?: number;
}

/** Builds a new PDF from chosen pages, in the given order. Covers extract, reorder, delete and rotate. */
export async function arrangePages(bytes: Uint8Array, plan: PagePlan[]): Promise<Uint8Array> {
  if (!plan.length) throw new Error('Keep at least one page.');
  const src = await openPdf(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, plan.map((p) => p.index));
  pages.forEach((page, i) => {
    const extra = plan[i].rotate ?? 0;
    if (extra) page.setRotation(degrees((((page.getRotation().angle + extra) % 360) + 360) % 360));
    out.addPage(page);
  });
  out.setProducer('Paperloom');
  return out.save();
}

export async function lockPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const pdf = await openPdf(bytes);
  // The library picks the cipher from the file's version: a PDF 1.3 or 2.0 would get 40-bit RC4,
  // which is quickly cracked. Version 1.7 always means 128-bit AES, and is what save() writes anyway.
  pdf.context.header = PDFHeader.forVersion(1, 7);
  pdf.encrypt({
    userPassword: password,
    ownerPassword: password,
    permissions: { printing: 'highResolution', copying: true, modifying: false },
  });
  return pdf.save();
}

/** Rewrites a protected PDF without its password. The password must be known. */
export async function unlockPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  if (await openPdf(bytes).then(() => true, () => false)) throw new Error('This PDF has no password.');
  const src = await openPdf(bytes, password);
  const out = await PDFDocument.create();
  for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  out.setProducer('Paperloom');
  return out.save();
}

/**
 * Runs `draw` in the page as people see it: origin at the bottom left, whatever the
 * page's own rotation or crop box is.
 */
function asSeen(page: PDFPage, draw: (width: number, height: number) => void) {
  const { x, y, width: w, height: h } = page.getCropBox();
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const m =
    turn === 90 ? [0, 1, -1, 0, x + w, y]
    : turn === 180 ? [-1, 0, 0, -1, x + w, y + h]
    : turn === 270 ? [0, -1, 1, 0, x, y + h]
    : [1, 0, 0, 1, x, y];
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(m[0], m[1], m[2], m[3], m[4], m[5]));
  draw(turn % 180 ? h : w, turn % 180 ? w : h);
  page.pushOperators(popGraphicsState());
}

export type NumberPosition = 'left' | 'center' | 'right';

export async function addPageNumbers(
  bytes: Uint8Array,
  opts: { position: NumberPosition; style: 'number' | 'of'; startAt: number },
): Promise<Uint8Array> {
  const pdf = await openPdf(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const last = opts.startAt + pages.length - 1;
  pages.forEach((page, i) => {
    const text = opts.style === 'of' ? `${opts.startAt + i} of ${last}` : String(opts.startAt + i);
    asSeen(page, (w, h) => {
      const size = Math.max(9, Math.min(w, h) * 0.019);
      const margin = Math.min(w, h) * 0.05;
      const textW = font.widthOfTextAtSize(text, size);
      const x = opts.position === 'left' ? margin : opts.position === 'right' ? w - margin - textW : (w - textW) / 2;
      page.drawText(text, { x, y: margin * 0.7, size, font, color: rgb(0.25, 0.26, 0.29) });
    });
  });
  return pdf.save();
}

export async function addWatermark(bytes: Uint8Array, input: string, opacity: number): Promise<Uint8Array> {
  const text = latin1(input).trim();
  if (!text) throw new Error('Watermarks can only use Latin letters, numbers and punctuation.');
  const pdf = await openPdf(bytes);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const page of pdf.getPages()) {
    asSeen(page, (w, h) => {
      const diagonal = Math.hypot(w, h);
      const size = Math.min((diagonal * 0.62) / font.widthOfTextAtSize(text, 1), Math.min(w, h) * 0.22);
      const textW = font.widthOfTextAtSize(text, size);
      const angle = Math.atan2(h, w);
      page.drawText(text, {
        x: w / 2 - (textW / 2) * Math.cos(angle) + size * 0.35 * Math.sin(angle),
        y: h / 2 - (textW / 2) * Math.sin(angle) - size * 0.35 * Math.cos(angle),
        size,
        font,
        rotate: degrees((angle * 180) / Math.PI),
        opacity,
        color: rgb(0.35, 0.37, 0.41),
      });
    });
  }
  return pdf.save();
}

export interface Signature {
  /** SVG path data in a width x height box. */
  path: string;
  width: number;
  height: number;
  strokeWidth: number;
}

export interface SignaturePlacement {
  page: number;
  /** Top-left corner and width as fractions of the page as seen. */
  x: number;
  y: number;
  width: number;
  color: string;
}

export async function placeSignature(bytes: Uint8Array, sign: Signature, at: SignaturePlacement[]): Promise<Uint8Array> {
  const pdf = await openPdf(bytes);
  for (const spot of at) {
    const page = pdf.getPage(spot.page);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(spot.color.slice(i, i + 2), 16) / 255);
    asSeen(page, (w, h) => {
      const scale = (spot.width * w) / sign.width;
      page.drawSvgPath(sign.path, {
        x: spot.x * w,
        y: h - spot.y * h,
        scale,
        borderColor: rgb(r, g, b),
        borderWidth: sign.strokeWidth,
        borderLineCap: LineCapStyle.Round,
      });
    });
  }
  return pdf.save();
}

/** Re-encodes one JPEG. Returns null to keep the original. */
export type Recompress = (
  jpeg: Uint8Array,
  size: { width: number; height: number },
) => Promise<{ jpeg: Uint8Array; width: number; height: number } | null>;

/**
 * Shrinks a PDF by re-encoding the photos inside it. Text, links and vector drawings
 * are left exactly as they were.
 */
export async function shrinkImages(
  bytes: Uint8Array,
  recompress: Recompress,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const pdf = await openPdf(bytes);
  const { context } = pdf;
  const num = (dict: PDFDict, key: string) => {
    const value = dict.lookup(PDFName.of(key));
    return value instanceof PDFNumber ? value.asNumber() : 0;
  };
  /** Android can only write RGB JPEGs, so CMYK and special colour spaces stay untouched. */
  const isPlainColor = (dict: PDFDict) => {
    const space = dict.lookup(PDFName.of('ColorSpace'));
    if (space instanceof PDFName) return ['/DeviceRGB', '/DeviceGray'].includes(space.toString());
    if (space instanceof PDFArray && space.lookup(0)?.toString() === '/ICCBased') {
      const profile = space.lookup(1) as PDFRawStream | undefined;
      return profile?.dict ? [1, 3].includes(num(profile.dict, 'N')) : false;
    }
    return false;
  };

  const photos = context.enumerateIndirectObjects().filter(([, obj]) => {
    if (!(obj instanceof PDFRawStream)) return false;
    const { dict } = obj;
    if (dict.lookup(PDFName.of('Subtype'))?.toString() !== '/Image') return false;
    const filter = dict.lookup(PDFName.of('Filter'));
    const name = filter instanceof PDFArray ? (filter.size() === 1 ? filter.lookup(0)?.toString() : '') : filter?.toString();
    return name === '/DCTDecode' && !dict.has(PDFName.of('Decode')) && !dict.has(PDFName.of('Mask')) && isPlainColor(dict);
  });

  let done = 0;
  for (const [ref, obj] of photos) {
    const stream = obj as PDFRawStream;
    const next = await recompress(stream.getContents(), {
      width: num(stream.dict, 'Width'),
      height: num(stream.dict, 'Height'),
    });
    if (next && next.jpeg.length < stream.getContents().length * 0.95) {
      const dict = stream.dict.clone(context);
      dict.set(PDFName.of('Width'), PDFNumber.of(next.width));
      dict.set(PDFName.of('Height'), PDFNumber.of(next.height));
      dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
      dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
      dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
      dict.delete(PDFName.of('DecodeParms'));
      dict.set(PDFName.of('Length'), PDFNumber.of(next.jpeg.length));
      context.assign(ref, PDFRawStream.of(dict, next.jpeg));
    }
    onProgress?.(++done, photos.length);
  }
  return pdf.save();
}

export async function pageCount(bytes: Uint8Array): Promise<number> {
  return (await openPdf(bytes)).getPageCount();
}

