import { Directory, File, Paths } from 'expo-file-system';

function ensure(dir: Directory): Directory {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Page photos and finished pages. Private to the app and kept until deleted. */
export const pagesDir = () => ensure(new Directory(Paths.document, 'pages'));
/** Files the user opened or a tool created. */
export const filesDir = () => ensure(new Directory(Paths.document, 'files'));
/** First-page pictures of library files. */
export const coversDir = () => ensure(new Directory(Paths.document, 'covers'));
/** Scratch space: exports, previews, rendered PDF pages. Emptied on every start. */
const workDir = () => ensure(new Directory(Paths.cache, 'work'));

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function sanitizeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim();
  // Shorten the title, never the extension.
  const ext = /\.[a-z0-9]{1,5}$/i.exec(clean)?.[0] ?? '';
  return `${clean.slice(0, clean.length - ext.length).slice(0, 110).trim() || 'document'}${ext}`;
}

export function splitName(fileName: string): { title: string; ext: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return { title: fileName, ext: '' };
  return { title: fileName.slice(0, dot), ext: fileName.slice(dot + 1).toLowerCase() };
}

/** A unique scratch folder, so a file can keep a readable name in the share sheet. */
export function newWorkDir(): Directory {
  return ensure(new Directory(workDir(), newId()));
}

export function newWorkFile(name: string): File {
  return new File(newWorkDir(), sanitizeFileName(name));
}

export function clearWork(): void {
  // Ours, and the copies Expo's pickers and printer leave behind.
  for (const name of ['work', 'DocumentPicker', 'ImagePicker', 'Print']) {
    try {
      const dir = new Directory(Paths.cache, name);
      if (dir.exists) dir.delete();
    } catch {
      // Leftovers are harmless; Android clears the cache when space runs low.
    }
  }
}

/** Best-effort delete; never throws. */
export function deleteFile(uri: string | undefined): void {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Nothing the user could do about it.
  }
}

export function fileSize(uri: string): number {
  const file = new File(uri);
  return file.exists ? file.size : 0;
}
