import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { docKit, errorCode } from '../../modules/doc-kit';
import { newWorkDir } from '@/lib/files';
import { defaultTitle, plural } from '@/lib/format';
import { createPage } from '@/lib/pages';
import { useLibrary } from '@/store/library';
import { usePrefs } from '@/store/prefs';
import { errorText, runTask, showToast } from '@/store/ui';
import type { Page, PageLook } from '@/types';
import { openCamera } from './camera';

export interface CaptureOptions {
  /** Instead of the look chosen in the settings. */
  look?: PageLook;
  /** The most pages to take. */
  limit?: number;
  /** Speak of a card with two sides instead of pages. */
  card?: boolean;
}

/** Turns photos into pages, cleaning each one up. */
export async function pagesFromPhotos(uris: string[], findEdges = true, look = usePrefs.getState().look): Promise<Page[]> {
  if (!uris.length) return [];
  const pages = await runTask(uris.length === 1 ? 'Cleaning up the page' : `Cleaning up ${uris.length} pages`, async (report) => {
    const done: Page[] = [];
    let problem: unknown;
    for (const [i, uri] of uris.entries()) {
      try {
        done.push(await createPage(uri, look, findEdges));
      } catch (err) {
        // One unreadable photo must not cost the others.
        problem = err;
      }
      if (uris.length > 1) report((i + 1) / uris.length);
    }
    if (!done.length) throw problem;
    const lost = uris.length - done.length;
    if (lost) showToast(`${plural(lost, 'page')} couldn't be read and ${lost === 1 ? 'was' : 'were'} left out`);
    return done;
  });
  return pages ?? [];
}

let scanning = false;

/** Opens the camera. Empty when the user backs out. */
export async function scanPages(options: CaptureOptions = {}): Promise<Page[]> {
  if (!usePrefs.getState().googleScanner) return openCamera(options);
  if (scanning) return [];
  scanning = true;
  const { look, limit } = options;
  try {
    return await pagesFromPhotos(await docKit().scan({ outputDir: newWorkDir().uri, ...(limit ? { pageLimit: limit } : null) }), false, look);
  } catch (err) {
    if (errorCode(err) !== 'ERR_SCAN_UNAVAILABLE') {
      Alert.alert('The scanner stopped', errorText(err));
      return [];
    }
    // No Google Play services, too little memory, or the scanner is still downloading.
    showToast("Google's scanner is not available. Using Paperloom's camera.");
    return openCamera(options);
  } finally {
    scanning = false;
  }
}

export async function pickPhotos({ look, limit }: CaptureOptions = {}): Promise<Page[]> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: limit ?? 0,
    quality: 1,
  });
  return picked.canceled ? [] : pagesFromPhotos(picked.assets.map((a) => a.uri), true, look);
}

export function openNewScan(pages: Page[], prefix: 'Scan' | 'Photos') {
  if (!pages.length) return;
  const doc = useLibrary.getState().addScan(pages, defaultTitle(prefix));
  router.push(`/scan/${doc.id}`);
}

export const startScan = async () => openNewScan(await scanPages(), 'Scan');
export const startFromPhotos = async () => openNewScan(await pickPhotos(), 'Photos');

/** Page clean-up would wash out the pattern and the photo on a card. */
export const CARD: CaptureOptions = { look: 'original', limit: 2, card: true };

/** Front and back of an ID card, kept as one document that prints on one sheet. */
export async function startCard(source: (options: CaptureOptions) => Promise<Page[]>) {
  const pages = await source(CARD);
  if (!pages.length) return;
  const doc = useLibrary.getState().addScan(pages, defaultTitle('ID card'), 'card');
  router.replace(`/scan/${doc.id}`);
}
