import * as Sharing from 'expo-sharing';
import * as LegacyFiles from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { zipSync } from 'fflate';
import { docKit } from '../../modules/doc-kit';
import { newWorkFile, sanitizeFileName } from './files';
import { uniqueNames } from './format';

/** A finished file, ready to save or share under a readable name. */
export interface OutFile {
  uri: string;
  name: string;
  mime: string;
}

export function writeOut(bytes: Uint8Array, name: string, mime: string): OutFile {
  const file = newWorkFile(name);
  file.create();
  file.write(bytes);
  return { uri: file.uri, name: sanitizeFileName(name), mime };
}

/** Library files have technical names on disk; give the copy the title people see. */
export async function withName(uri: string, name: string, mime: string): Promise<OutFile> {
  const copy = newWorkFile(name);
  await new File(uri).copy(copy);
  return { uri: copy.uri, name: sanitizeFileName(name), mime };
}

export async function shareFiles(files: OutFile[], zipName: string): Promise<void> {
  let file = files[0];
  if (files.length > 1) {
    // Android's share sheet takes one file here, so several travel as a zip.
    const entries: Record<string, [Uint8Array, { level: 0 }]> = {};
    // Long titles are cut short, which can leave several pages with the same name.
    const names = uniqueNames(files.map((f) => f.name));
    for (const [i, f] of files.entries()) entries[names[i]] = [await new File(f.uri).bytes(), { level: 0 }];
    file = writeOut(zipSync(entries), `${zipName}.zip`, 'application/zip');
  }
  await Sharing.shareAsync(file.uri, { mimeType: file.mime, dialogTitle: file.name });
}

/** Saves to Downloads/Paperloom (pictures: Pictures/Paperloom). Returns where, or null if cancelled. */
export async function saveFiles(files: OutFile[]): Promise<string | null> {
  const kit = docKit();
  let folder: string | null = null;
  for (const f of files) {
    if (await kit.saveToDevice(f.uri, f.name, f.mime)) continue;
    // Android 9 and older: the user picks a folder.
    const saf = LegacyFiles.StorageAccessFramework;
    if (!folder) {
      const picked = await saf.requestDirectoryPermissionsAsync();
      if (!picked.granted) return null;
      folder = picked.directoryUri;
    }
    const target = await saf.createFileAsync(folder, f.name.replace(/\.[^.]+$/, ''), f.mime);
    await kit.copyToContentUri(f.uri, target);
  }
  if (folder) return 'the folder you chose';
  return files[0].mime.startsWith('image/') ? 'Pictures/Paperloom' : 'Downloads/Paperloom';
}

export async function openInOtherApp(file: OutFile): Promise<void> {
  await docKit().openInOtherApp(new File(file.uri).contentUri, file.mime);
}
