/**
 * What a backup file contains: a list of documents, and their files under names of our
 * own. No React Native imports, so scripts/check-documents.mts can run it in Node.
 */
import type { Doc, FileDoc, Page, PageLook, Quad, ScanDoc } from '@/types';

export const MANIFEST = 'paperloom-backup.json';
const VERSION = 1;

/** Archive.kt only unpacks names like these. */
const SAFE_NAME = /^(pages|files|covers)\/[A-Za-z0-9][\w.-]*$/;
const SAFE_ID = /^[A-Za-z0-9][\w-]*$/;
const KINDS = ['pdf', 'word', 'slides', 'sheet', 'text'];
const LOOKS: PageLook[] = ['original', 'clean', 'vivid', 'gray', 'bw'];

export interface Packed {
  manifest: string;
  /** Name in the backup -> file on the phone. */
  files: Record<string, string>;
}

/** Lists every document that still has its files. `exists` checks a file on the phone. */
export function packLibrary(docs: Doc[], exists: (uri: string) => boolean, textUri: (page: Page) => string): Packed {
  const files: Record<string, string> = {};
  const put = (name: string, uri: string) => {
    files[name] = uri;
    return name;
  };

  const packPage = (page: Page): Page => {
    const uri = put(`pages/${page.id}.jpg`, page.uri);
    const sourceUri = page.sourceUri !== page.uri && exists(page.sourceUri) ? put(`pages/${page.id}-source.jpg`, page.sourceUri) : uri;
    const hasText = !!page.textAt && exists(textUri(page));
    if (hasText) put(`pages/${page.id}-text.json`, textUri(page));
    return { ...page, uri, sourceUri, textAt: hasText ? page.textAt : undefined };
  };

  const packed = docs.flatMap((doc): Doc[] => {
    if (doc.kind === 'scan') {
      const pages = doc.pages.filter((p) => exists(p.uri)).map(packPage);
      return pages.length ? [{ ...doc, pages }] : [];
    }
    if (!exists(doc.uri)) return [];
    return [{
      ...doc,
      uri: put(`files/${doc.id}.${doc.ext}`, doc.uri),
      coverUri: doc.coverUri && exists(doc.coverUri) ? put(`covers/${doc.id}.jpg`, doc.coverUri) : undefined,
    }];
  });
  return { manifest: JSON.stringify({ app: 'paperloom', version: VERSION, docs: packed }), files };
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isName = (v: unknown): v is string => typeof v === 'string' && SAFE_NAME.test(v);
const isId = (v: unknown): v is string => typeof v === 'string' && SAFE_ID.test(v);
const range = (v: unknown, limit: number) => (isNumber(v) ? Math.max(-limit, Math.min(limit, v)) : 0);

function readPage(p: any): Page | null {
  if (!isId(p?.id) || !isName(p.uri) || !(p.width > 0) || !(p.height > 0)) return null;
  const quad = Array.isArray(p.quad) && p.quad.length === 4 && p.quad.every((q: any) => isNumber(q?.x) && isNumber(q?.y));
  return {
    id: p.id,
    uri: p.uri,
    sourceUri: isName(p.sourceUri) ? p.sourceUri : p.uri,
    width: p.width,
    height: p.height,
    createdAt: isNumber(p.createdAt) ? p.createdAt : Date.now(),
    look: LOOKS.includes(p.look) ? p.look : 'original',
    rotation: [0, 90, 180, 270].includes(p.rotation) ? p.rotation : 0,
    quad: quad ? (p.quad.map((q: any) => ({ x: q.x, y: q.y })) as Quad) : undefined,
    brightness: range(p.brightness, 1),
    contrast: range(p.contrast, 1),
    textAt: isNumber(p.textAt) ? p.textAt : undefined,
  };
}

/** Reads the list back. A backup is a file from outside, so nothing in it is taken on trust. */
export function readManifest(json: string): Doc[] {
  let saved: any;
  try {
    saved = JSON.parse(json);
  } catch {
    throw new Error('This backup is damaged and cannot be read.');
  }
  if (saved?.app !== 'paperloom' || !Array.isArray(saved.docs)) throw new Error('This is not a Paperloom backup.');
  if (saved.version > VERSION) throw new Error('This backup was made by a newer version of Paperloom. Update the app first.');

  return saved.docs.flatMap((d: any): Doc[] => {
    if (!isId(d?.id)) return [];
    const base = {
      id: d.id,
      title: typeof d.title === 'string' && d.title.trim() ? d.title : 'Document',
      createdAt: isNumber(d.createdAt) ? d.createdAt : Date.now(),
      updatedAt: isNumber(d.updatedAt) ? d.updatedAt : Date.now(),
      openedAt: isNumber(d.openedAt) ? d.openedAt : undefined,
      starred: d.starred === true,
    };
    if (d.kind === 'scan') {
      const pages = (Array.isArray(d.pages) ? d.pages : []).map(readPage).filter((p: Page | null): p is Page => !!p);
      return pages.length ? [{ ...base, kind: 'scan', pages, ...(d.layout === 'card' ? { layout: 'card' } : null) } satisfies ScanDoc] : [];
    }
    if (!KINDS.includes(d.kind) || !isName(d.uri) || typeof d.ext !== 'string') return [];
    return [{
      ...base,
      kind: d.kind,
      uri: d.uri,
      ext: d.ext,
      size: isNumber(d.size) ? d.size : 0,
      pageCount: isNumber(d.pageCount) ? d.pageCount : undefined,
      coverUri: isName(d.coverUri) ? d.coverUri : undefined,
      locked: d.locked === true,
    } satisfies FileDoc];
  });
}

/**
 * Points a document from a backup at its new files. `place` puts one of them where it
 * belongs and returns its address, or undefined when it is not in the backup.
 */
export function placeDoc(doc: Doc, place: (name: string) => string | undefined): Doc | null {
  if (doc.kind !== 'scan') {
    const uri = place(doc.uri);
    return uri ? { ...doc, uri, coverUri: doc.coverUri && place(doc.coverUri) } : null;
  }
  const pages = doc.pages.flatMap((page): Page[] => {
    const uri = place(page.uri);
    if (!uri) return [];
    const sourceUri = page.sourceUri === page.uri ? uri : (place(page.sourceUri) ?? uri);
    const text = page.textAt ? place(`pages/${page.id}-text.json`) : undefined;
    return [{ ...page, uri, sourceUri, textAt: text ? page.textAt : undefined }];
  });
  return pages.length ? { ...doc, pages } : null;
}
