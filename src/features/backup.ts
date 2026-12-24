import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { docKit } from '../../modules/doc-kit';
import { MANIFEST, packLibrary, placeDoc, readManifest } from '@/lib/backupFormat';
import { coversDir, deleteFile, filesDir, fileSize, newId, newWorkDir, newWorkFile, pagesDir } from '@/lib/files';
import { defaultTitle, formatBytes, plural } from '@/lib/format';
import { pageTextFile } from '@/lib/pages';
import { writeOut, type OutFile } from '@/lib/share';
import { useLibrary } from '@/store/library';
import { runTask, showToast } from '@/store/ui';
import type { Doc } from '@/types';

const ZIP = 'application/zip';
const SPARE = 30 * 1024 * 1024;

function needSpace(bytes: number) {
  if (Paths.availableDiskSpace > bytes + SPARE) return;
  throw new Error(`There is not enough free space on this phone. About ${formatBytes(bytes + SPARE)} is needed.`);
}

/** Puts every document into one file. */
export async function makeBackup(): Promise<OutFile | undefined> {
  const { docs } = useLibrary.getState();
  if (!docs.length) {
    showToast('There is nothing to back up yet');
    return undefined;
  }
  return runTask('Making the backup', async () => {
    const { manifest, files } = packLibrary(docs, (uri) => new File(uri).exists, (page) => pageTextFile(page).uri);
    needSpace(Object.values(files).reduce((sum, uri) => sum + fileSize(uri), 0));
    const list = writeOut(new TextEncoder().encode(manifest), MANIFEST, 'application/json');
    const name = `${defaultTitle('Paperloom backup')}.zip`;
    const target = newWorkFile(name);
    await docKit().pack({ [MANIFEST]: list.uri, ...files }, target.uri);
    deleteFile(list.uri);
    return { uri: target.uri, name, mime: ZIP };
  }, "The backup couldn't be made");
}

/** Adds the documents of a backup to the library. Nothing already there is changed. */
export async function restoreBackup(): Promise<void> {
  // Some file managers and cloud drives don't know that a .zip is a zip.
  const picked = await DocumentPicker.getDocumentAsync({ type: [ZIP, 'application/x-zip-compressed', 'application/octet-stream'], copyToCacheDirectory: true });
  if (picked.canceled) return;
  const copy = picked.assets[0].uri;

  const note = await runTask('Restoring', async () => {
    const dir = newWorkDir();
    const moved: string[] = [];
    try {
      needSpace(fileSize(copy));
      await docKit().unpack(copy, dir.uri);
      const list = new File(dir, MANIFEST);
      if (!list.exists) throw new Error('This is not a Paperloom backup.');
      const saved = readManifest(await list.text());

      const place = (name: string): string | undefined => {
        const source = new File(dir, name);
        if (!source.exists) return undefined;
        const [folder, file] = name.split('/');
        // Recognized text is found by its name. Pictures get a new one, so no cache shows an old version.
        const target = name.endsWith('-text.json')
          ? new File(pagesDir(), file)
          : new File(folder === 'pages' ? pagesDir() : folder === 'covers' ? coversDir() : filesDir(), `${newId()}-${file}`);
        source.moveSync(target, { overwrite: true });
        moved.push(target.uri);
        return target.uri;
      };

      const here = new Set(useLibrary.getState().docs.map((d) => d.id));
      const added: Doc[] = [];
      let known = 0;
      for (const doc of saved) {
        if (here.has(doc.id)) {
          known++;
          continue;
        }
        const placed = placeDoc(doc, place);
        if (!placed) continue;
        here.add(doc.id);
        added.push(placed);
      }
      useLibrary.getState().restore(added);
      const lost = saved.length - known - added.length;
      return [
        added.length ? `${plural(added.length, 'document')} restored` : 'Nothing new in this backup',
        known ? `${known} already here` : '',
        lost ? `${lost} damaged` : '',
      ].filter(Boolean).join(', ');
    } catch (err) {
      // The library was not touched yet, so nothing points at these.
      moved.forEach(deleteFile);
      throw err;
    } finally {
      if (dir.exists) dir.delete();
      deleteFile(copy);
    }
  }, "The backup couldn't be restored");
  if (note) showToast(note);
}
