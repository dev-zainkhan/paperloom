/**
 * The in-app document viewer. React Native loads this page in a WebView, sends the
 * file in base64 chunks and gets events back. It never touches the network: the page's
 * Content-Security-Policy (see scripts/build-viewer.mjs) blocks every connection.
 */
import { renderAsync } from 'docx-preview';
import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from '@aiden0z/pptx-renderer';
import JSZip from 'jszip';
import type { WorkBook } from 'xlsx';
import { docText, pptSlides, rtfText } from './legacy';
import { openCsv, openWorkbook, renderWorkbook, workbookForPrint, workbookText } from './sheet';

type Format = 'docx' | 'doc' | 'odt' | 'rtf' | 'pptx' | 'ppt' | 'sheet' | 'csv' | 'text' | 'pages';

interface OpenOptions {
  format: Format;
  dark?: boolean;
}

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
    viewer: typeof api;
  }
}

const root = document.getElementById('root')!;
const post = (message: Record<string, unknown>) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));

let options: OpenOptions = { format: 'text' };
let chunks: Uint8Array[] = [];
let book: WorkBook | null = null;
let slides: PptxViewer | null = null;
let reading = false;
/** Text of every slide, read from the file itself: slides off screen aren't in the page. */
let slideTexts: string[] = [];

function decode(base64: string): Uint8Array {
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function joined(): Uint8Array {
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  chunks = [];
  return all;
}

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// --- Word -------------------------------------------------------------------

/** Shrinks full-size pages to the screen width; pinch zoom does the rest. */
function fitPages() {
  const wrapper = root.querySelector<HTMLElement>('.docx-wrapper');
  if (!wrapper) return;
  const widest = Math.max(...Array.from(wrapper.querySelectorAll<HTMLElement>('section.docx'), (s) => parseFloat(s.dataset.w || '0')));
  const zoom = reading || !widest ? 1 : Math.min(1.6, (window.innerWidth - 16) / widest);
  wrapper.style.setProperty('zoom', String(zoom));
}

/**
 * Word draws bullets and ticks with Microsoft's Symbol and Wingdings fonts, which phones
 * don't have. These are the same signs in normal Unicode.
 */
const SIGNS: Record<string, string> = {
  '\uf0b7': '\u2022', '\uf0a7': '\u25aa', '\uf0d8': '\u27a2', '\uf0fc': '\u2713', '\uf0fb': '\u2717',
  '\uf076': '\u2756', '\uf0a8': '\u25fb', '\uf06f': '\u25a1', '\uf0fe': '\u2611', '\uf0fd': '\u2612',
  '\uf06e': '\u25a0', '\uf06c': '\u25cf', '\uf0e0': '\u2192', '\uf0e8': '\u2794', '\uf0df': '\u2190',
  '\uf02d': '\u2212', '\uf0b0': '\u00b0', '\uf0b1': '\u00b1', '\uf0b4': '\u00d7', '\uf0a3': '\u2264', '\uf0b3': '\u2265',
};
const withSigns = (text: string) => text.replace(/[\uf020-\uf0ff]/g, (sign) => SIGNS[sign] ?? '\u2022');

function fixSigns() {
  for (const style of root.querySelectorAll('style')) {
    if (/[\uf020-\uf0ff]/.test(style.textContent ?? '')) style.textContent = withSigns(style.textContent!);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (/[\uf020-\uf0ff]/.test(node.textContent ?? '')) node.textContent = withSigns(node.textContent!);
  }
}

async function openDocx(bytes: Uint8Array) {
  await renderAsync(bytes, root, undefined, {
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: false,
    experimental: true,
    useBase64URL: true,
    renderComments: false,
  });
  fixSigns();
  for (const s of root.querySelectorAll<HTMLElement>('section.docx')) {
    s.dataset.w = String(s.offsetWidth);
    s.dataset.h = String(parseFloat(getComputedStyle(s).minHeight) || 1123);
  }
  fitPages();
}

function openPlain(text: string, note?: string) {
  if (note) root.append(Object.assign(document.createElement('p'), { className: 'note', textContent: note }));
  const page = document.createElement('article');
  page.className = 'plain';
  for (const line of text.split('\n')) {
    const p = document.createElement('p');
    p.textContent = line || '\u00a0';
    page.append(p);
  }
  root.append(page);
}

async function openOdt(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('content.xml')?.async('string');
  if (!xml) throw new Error('This document could not be read.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const lines = Array.from(doc.querySelectorAll('*'))
    .filter((n) => n.nodeName === 'text:p' || n.nodeName === 'text:h')
    .map((n) => n.textContent ?? '');
  openPlain(lines.join('\n'), 'Showing the text of this OpenDocument file. Its layout is not shown.');
}

// --- PowerPoint -------------------------------------------------------------

async function openPptx(bytes: Uint8Array) {
  slideTexts = await readSlideTexts(bytes).catch(() => []);
  const stage = document.createElement('div');
  stage.className = 'slides';
  root.append(stage);
  slides = await PptxViewer.open(bytes.buffer as ArrayBuffer, stage, {
    zipLimits: RECOMMENDED_ZIP_LIMITS,
    pdfjs: false,
    lazyMedia: true,
    listOptions: { windowed: true, initialSlides: 3, batchSize: 3 },
    onSlideError: (index: number, error: unknown) => post({ type: 'slide-error', index, message: String(error) }),
  });
}

async function readSlideTexts(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const parse = async (path: string) =>
    new DOMParser().parseFromString((await zip.file(path)?.async('string')) ?? '<x/>', 'application/xml');
  const all = (node: Document | Element, name: string) => Array.from(node.getElementsByTagName(name));

  const rels = new Map(
    all(await parse('ppt/_rels/presentation.xml.rels'), 'Relationship').map((r) => [
      r.getAttribute('Id'),
      `ppt/${(r.getAttribute('Target') ?? '').replace(/^\/?(ppt\/)?/, '')}`,
    ]),
  );
  const order = all(await parse('ppt/presentation.xml'), 'p:sldId').map((n) => rels.get(n.getAttribute('r:id')) ?? '');
  return Promise.all(
    order.map(async (path) =>
      all(await parse(path), 'a:p')
        .map((p) => all(p, 'a:t').map((t) => t.textContent).join(''))
        .filter((line) => line.trim())
        .join('\n'),
    ),
  );
}

function openPpt(bytes: Uint8Array) {
  root.append(
    Object.assign(document.createElement('p'), {
      className: 'note',
      textContent: 'Older .ppt file: showing the text of each slide. Pictures and layout are not shown.',
    }),
  );
  pptSlides(bytes).forEach((text, i) => {
    const card = document.createElement('article');
    card.className = 'plain slide-text';
    card.append(Object.assign(document.createElement('h3'), { textContent: `Slide ${i + 1}` }));
    for (const line of (text || '(no text)').split('\n'))
      card.append(Object.assign(document.createElement('p'), { textContent: line }));
    root.append(card);
  });
}

// --- PDF pages (drawn natively, shown here for smooth scrolling and zoom) ---------

let pageObserver: IntersectionObserver | null = null;

function openPages(sizes: [number, number][]) {
  root.replaceChildren();
  const list = document.createElement('div');
  list.className = 'pdf';
  sizes.forEach(([w, h], i) => {
    const page = document.createElement('div');
    page.className = 'pdf-page';
    page.dataset.index = String(i);
    page.style.aspectRatio = `${w} / ${h}`;
    list.append(page);
  });
  root.append(list);
  pageObserver?.disconnect();
  pageObserver = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const page = e.target as HTMLElement;
        const index = Number(page.dataset.index);
        if (e.isIntersecting) {
          if (!page.firstChild) post({ type: 'need-page', index });
        } else {
          page.replaceChildren(); // Far away: free the bitmap.
        }
      }
    },
    { rootMargin: '250% 0px' },
  );
  for (const page of list.children) pageObserver.observe(page);
}

function setPage(index: number, url: string) {
  const page = root.querySelector<HTMLElement>(`.pdf-page[data-index="${index}"]`);
  if (!page) return;
  const img = new Image();
  img.decoding = 'async';
  img.alt = `Page ${index + 1}`;
  img.onload = () => page.replaceChildren(img);
  img.onerror = () => post({ type: 'page-failed', index });
  img.src = url;
}

// --- Position, search -----------------------------------------------------------

function units(): HTMLElement[] {
  if (options.format === 'pages') return Array.from(root.querySelectorAll<HTMLElement>('.pdf-page'));
  if (options.format === 'docx' && !reading) return Array.from(root.querySelectorAll<HTMLElement>('section.docx'));
  if (options.format === 'pptx') return Array.from(root.querySelectorAll<HTMLElement>('[data-slide-index]'));
  if (options.format === 'ppt') return Array.from(root.querySelectorAll<HTMLElement>('.slide-text'));
  return [];
}

let positionTimer = 0;
let lastPosition = '';
function reportPosition() {
  if (positionTimer) return;
  positionTimer = window.setTimeout(() => {
    positionTimer = 0;
    const all = units();
    const total = options.format === 'pptx' && slides ? slides.slideCount : all.length;
    if (!total) return;
    const line = window.innerHeight * 0.4;
    let current = window.scrollY < 8 ? 0 : all.findIndex((u) => u.getBoundingClientRect().bottom > line);
    if (current < 0 || window.scrollY + window.innerHeight > document.documentElement.scrollHeight - 8) {
      current = window.scrollY < 8 ? 0 : all.length - 1;
    }
    const index = Number(all[current]?.dataset.slideIndex ?? current);
    const key = `${index}/${total}`;
    if (key === lastPosition) return;
    lastPosition = key;
    post({ type: 'position', index, total });
  }, 120);
}
window.addEventListener('scroll', reportPosition, { passive: true });
window.addEventListener('resize', () => {
  fitPages();
  reportPosition();
});

let hits: Range[] = [];
let hitIndex = -1;
/** PowerPoint: which slide each match is on, and which match on that slide it is. */
let slideHits: { slide: number; nth: number }[] = [];

function paintHits() {
  const registry = (CSS as any).highlights as Map<string, unknown> | undefined;
  const Highlight = (window as any).Highlight;
  if (!registry || !Highlight) return;
  registry.delete('hit');
  registry.delete('hit-now');
  if (!hits.length) return;
  registry.set('hit', new Highlight(...hits));
  if (hits[hitIndex]) registry.set('hit-now', new Highlight(hits[hitIndex]));
}

function rangesOf(scope: Node, needle: string): Range[] {
  const found: Range[] = [];
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && found.length < 2000; node = walker.nextNode()) {
    if (node.parentElement?.closest('style')) continue;
    const text = node.textContent!.toLowerCase();
    for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + needle.length);
      found.push(range);
    }
  }
  return found;
}

let slideNeedle = '';
async function showSlideHit() {
  const hit = slideHits[hitIndex];
  post({ type: 'found', index: hitIndex, total: slideHits.length });
  hits = [];
  if (hit && slides) {
    await slides.goToSlide(hit.slide);
    const slide = root.querySelector(`[data-slide-index="${hit.slide}"]`);
    if (slide) hits = rangesOf(slide, slideNeedle);
  }
  const keep = hitIndex;
  hitIndex = hit ? Math.min(hit.nth, hits.length - 1) : -1;
  paintHits();
  hitIndex = keep;
}

function showHit() {
  paintHits();
  const range = hits[hitIndex];
  range?.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
  post({ type: 'found', index: hitIndex, total: hits.length });
}

const api = {
  open(next: OpenOptions) {
    options = next;
    chunks = [];
    book = null;
    slides?.destroy();
    slides = null;
    lastPosition = '';
    reading = false;
    slideTexts = [];
    hits = [];
    slideHits = [];
    hitIndex = -1;
    paintHits();
    root.replaceChildren();
    root.className = next.format;
    document.documentElement.classList.toggle('dark', !!next.dark);
  },

  chunk(base64: string) {
    chunks.push(decode(base64));
  },

  async render() {
    try {
      const bytes = joined();
      switch (options.format) {
        case 'docx': await openDocx(bytes); break;
        case 'doc':
          openPlain(docText(bytes), 'Older .doc file: showing its text. Pictures and layout are not shown.');
          break;
        case 'odt': await openOdt(bytes); break;
        case 'rtf': openPlain(rtfText(new TextDecoder('windows-1252').decode(bytes))); break;
        case 'pptx': await openPptx(bytes); break;
        case 'ppt': openPpt(bytes); break;
        case 'sheet':
        case 'csv':
          book = options.format === 'csv' ? openCsv(decodeText(bytes)) : openWorkbook(bytes);
          renderWorkbook(book, root);
          break;
        default: openPlain(decodeText(bytes));
      }
      post({ type: 'rendered' });
      reportPosition();
    } catch (err) {
      post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  },

  openPages(sizes: [number, number][]) {
    openPages(sizes);
    post({ type: 'rendered' });
    reportPosition();
  },
  setPage,

  goTo(index: number) {
    if (options.format === 'pptx' && slides) void slides.goToSlide(index);
    else units()[index]?.scrollIntoView({ block: 'start' });
  },

  /** Word only: reflow the text to the screen instead of showing whole pages. */
  setReading(on: boolean) {
    reading = on;
    root.classList.toggle('reading', on);
    fitPages();
    window.scrollTo(0, 0);
    lastPosition = '';
    reportPosition();
  },

  find(query: string) {
    hits = [];
    slideHits = [];
    hitIndex = -1;
    const needle = query.trim().toLowerCase();
    if (options.format === 'pptx') {
      slideNeedle = needle;
      if (needle) {
        slideTexts.forEach((text, slide) => {
          const count = text.toLowerCase().split(needle).length - 1;
          for (let nth = 0; nth < count; nth++) slideHits.push({ slide, nth });
        });
      }
      hitIndex = slideHits.length ? 0 : -1;
      void showSlideHit();
      return;
    }
    if (needle) hits = rangesOf(root, needle);
    if (hits.length) hitIndex = 0;
    showHit();
  },
  findNext(step: 1 | -1) {
    const total = options.format === 'pptx' ? slideHits.length : hits.length;
    if (!total) return;
    hitIndex = (hitIndex + step + total) % total;
    if (options.format === 'pptx') void showSlideHit();
    else showHit();
  },

  /** All text of the open file, for copy, share and Word export. */
  text() {
    const value = book
      ? workbookText(book)
      : options.format === 'pptx'
        ? slideTexts.map((t, i) => `Slide ${i + 1}\n${t}`).join('\n\n')
        : Array.from(root.querySelectorAll<HTMLElement>('section.docx p, section.docx td, .plain p'))
          .filter((n) => !(n.tagName === 'TD' && n.querySelector('p')))
          .map((n) => n.innerText.trim())
          .join('\n');
    post({ type: 'text', value });
  },

  /** Self-contained HTML that Android's print engine turns into a PDF. */
  async printable() {
    try {
      const styles = Array.from(document.querySelectorAll('style'), (s) => s.textContent ?? '').join('\n');
      let body = '';
      let width = 595;
      let height = 842;
      if (book) {
        body = workbookForPrint(book);
        width = 842;
        height = 595;
      } else if (options.format === 'pptx' && slides) {
        // Off-screen slides aren't in the page yet, so draw all of them one by one.
        const { slideWidth, slideHeight, slideCount } = slides;
        const parts: string[] = [];
        for (let i = 0; i < slideCount; i++) {
          const box = document.createElement('div');
          box.style.cssText = `position:fixed;left:-20000px;top:0;width:${slideWidth}px`;
          document.body.append(box);
          const handle = slides.renderSlideToContainer(i, box, 1);
          await handle?.ready;
          await inlineMedia(box);
          parts.push(`<section class="print-slide" style="width:${slideWidth}px;height:${Math.floor(slideHeight) - 2}px">${box.innerHTML}</section>`);
          handle?.dispose();
          box.remove();
        }
        body = parts.join('');
        width = Math.round(slideWidth * 0.75);
        height = Math.round(slideHeight * 0.75);
      } else {
        const first = root.querySelector<HTMLElement>('section.docx');
        if (first) {
          width = Math.round(Number(first.dataset.w) * 0.75) || width;
          height = Math.round(Number(first.dataset.h) * 0.75) || height;
        }
        body = root.innerHTML;
      }
      post({ type: 'printable', width, height, html: printPage(styles, body, width, height, options.format) });
    } catch (err) {
      post({ type: 'printable-failed', message: err instanceof Error ? err.message : String(err) });
    }
  },
};

/** Canvases and blob: images don't survive serialization; bake them into the HTML. */
async function inlineMedia(box: HTMLElement) {
  for (const canvas of box.querySelectorAll('canvas')) {
    const img = new Image();
    img.src = canvas.toDataURL('image/png');
    img.style.cssText = canvas.style.cssText;
    canvas.replaceWith(img);
  }
  const cache = new Map<string, Promise<string>>();
  const toData = (url: string) => {
    let job = cache.get(url);
    if (!job) {
      job = fetch(url).then((r) => r.blob()).then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          }),
      );
      cache.set(url, job);
    }
    return job;
  };
  for (const node of box.querySelectorAll<HTMLElement>('*')) {
    for (const name of ['src', 'href', 'xlink:href']) {
      const value = node.getAttribute(name);
      if (value?.startsWith('blob:')) node.setAttribute(name, await toData(value));
    }
    const style = node.getAttribute('style');
    const urls = style?.match(/blob:[^"')\s]+/g);
    if (style && urls) {
      let next = style;
      for (const url of urls) next = next.replace(url, await toData(url));
      node.setAttribute('style', next);
    }
  }
}

function printPage(styles: string, body: string, width: number, height: number, format: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>${styles}</style>
<style>
@page { size: ${width}pt ${height}pt; margin: 0; }
html, body { background: #fff !important; margin: 0; }
#root { padding: 0 !important; min-height: 0 !important; }
.docx-wrapper { zoom: 1 !important; padding: 0 !important; gap: 0 !important; background: none !important; }
/* A hair shorter than the paper: rounding must not push a blank page out. */
.docx-wrapper > section.docx { box-shadow: none !important; margin: 0 !important; break-after: page; min-height: calc(${height}pt - 3px) !important; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.docx-wrapper > section.docx:last-child { break-after: auto; }
.print-slide { position: relative; overflow: hidden; break-after: page; }
.print-slide:last-child { break-after: auto; }
.print-sheet { padding: 24pt; break-after: page; }
.print-sheet h2 { font: 700 13pt Arial, sans-serif; margin: 0 0 8pt; }
.sheet table { font-size: 8pt !important; }
.sheet th { position: static !important; }
.note { display: none; }
.plain { box-shadow: none !important; margin: 0 !important; padding: 48pt !important; color: #111 !important; background: #fff !important; }
</style></head><body><div id="root" class="${format}">${body}</div></body></html>`;
}

// Documents never navigate this page. The app asks before it opens a link elsewhere.
document.addEventListener(
  'click',
  (event) => {
    const link = (event.target as Element | null)?.closest?.('a[href], a[*|href]');
    if (!link) return;
    const href = link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? '';
    if (href.startsWith('#')) return; // A place in this document.
    event.preventDefault();
    post({ type: 'link', url: href });
  },
  true,
);

window.viewer = api;
post({ type: 'ready' });
