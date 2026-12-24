import { File } from 'expo-file-system';
import { docKit, errorCode } from '../../modules/doc-kit';
import { useLibrary } from '@/store/library';
import type { FileDoc } from '@/types';
import { coversDir, filesDir, newId, newWorkDir, splitName } from './files';
import { extForMime, typeOf } from './kinds';

export interface Incoming {
  uri: string;
  name: string;
  mime?: string | null;
}

export function isImage(file: Incoming): boolean {
  return !!file.mime?.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name);
}

/** Copies a file from another app next to ours, so its access can't expire. */
export async function receive(uri: string): Promise<Incoming> {
  return docKit().importUri(uri, newWorkDir().uri);
}

/** Page count, cover and lock state of a PDF. */
async function inspectPdf(id: string, uri: string) {
  try {
    const sizes = await docKit().pdfPageSizes(uri);
    const cover = await docKit().renderPdfPage(uri, 0, 480, new File(coversDir(), `${id}-${newId()}.jpg`).uri, 82);
    return { pageCount: sizes.length, coverUri: cover.uri, locked: false };
  } catch (err) {
    if (errorCode(err) === 'ERR_PDF_PASSWORD') return { locked: true };
    throw err;
  }
}

function sameContent(source: File, uri: string): boolean {
  const saved = new File(uri);
  return saved.exists && saved.md5 !== null && saved.md5 === source.md5;
}

/** Adds a file to the library, or returns the copy that is already there. */
export async function importFile(incoming: Incoming): Promise<FileDoc> {
  const { title, ext: nameExt } = splitName(incoming.name);
  const ext = typeOf(nameExt) ? nameExt : (extForMime(incoming.mime) ?? nameExt);
  const type = typeOf(ext);
  if (!type) {
    throw new Error(ext ? `Paperloom can't open .${ext} files.` : "Paperloom doesn't recognise this type of file.");
  }
  const source = new File(incoming.uri);
  if (!source.exists || !source.size) throw new Error('This file is empty or no longer available.');

  const { docs, add } = useLibrary.getState();
  const known = docs.find(
    (d): d is FileDoc =>
      d.kind !== 'scan' && d.ext === ext && d.title === title && d.size === source.size && sameContent(source, d.uri),
  );
  if (known) return known;

  const id = newId();
  const target = new File(filesDir(), `${id}.${ext}`);
  await source.copy(target);
  try {
    const now = Date.now();
    const doc: FileDoc = {
      id,
      kind: type.kind,
      title: title.trim() || 'Document',
      ext,
      uri: target.uri,
      size: target.size,
      createdAt: now,
      updatedAt: now,
      ...(type.kind === 'pdf' ? await inspectPdf(id, target.uri) : null),
    };
    add(doc);
    return doc;
  } catch (err) {
    if (target.exists) target.delete();
    throw err;
  }
}

/** Keeps a file made by a tool in the library. */
export async function addResult(bytes: Uint8Array, title: string, ext: string): Promise<FileDoc> {
  const id = newId();
  const target = new File(filesDir(), `${id}.${ext}`);
  target.create();
  target.write(bytes);
  const now = Date.now();
  const doc: FileDoc = {
    id,
    kind: typeOf(ext)!.kind,
    title,
    ext,
    uri: target.uri,
    size: bytes.length,
    createdAt: now,
    updatedAt: now,
    ...(ext === 'pdf' ? await inspectPdf(id, target.uri) : null),
  };
  useLibrary.getState().add(doc);
  return doc;
}
