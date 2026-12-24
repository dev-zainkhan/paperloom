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
import type { Page } from '@/types';

/** Turns photos into pages, cleaning each one up. */
export async function pagesFromPhotos(uris: string[], findEdges = true): Promise<Page[]> {
  if (!uris.length) return [];
  const { look } = usePrefs.getState();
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

/** Opens the scanner. Empty when the user backs out. */
export async function scanPages(): Promise<Page[]> {
  if (scanning) return [];
  scanning = true;
  try {
    return await pagesFromPhotos(await docKit().scan({ outputDir: newWorkDir().uri }), false);
  } catch (err) {
    if (errorCode(err) !== 'ERR_SCAN_UNAVAILABLE') {
      Alert.alert('The scanner stopped', errorText(err));
      return [];
    }
    // No Google Play services, too little memory, or the scanner is still downloading.
    return await new Promise((resolve) =>
      Alert.alert(
        'Automatic scanning is not available',
        "This phone couldn't start Google's scanner. If it is still being installed, try again in a minute. You can also take a photo; the page edges are found for you.",
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve([]) },
          { text: 'Take a photo', onPress: () => photographPage().then(resolve) },
        ],
        { onDismiss: () => resolve([]) },
      ),
    );
  } finally {
    scanning = false;
  }
}

async function photographPage(): Promise<Page[]> {
  const access = await ImagePicker.requestCameraPermissionsAsync();
  if (!access.granted) {
    Alert.alert('Camera access is off', 'Allow the camera for Paperloom in the phone settings to photograph pages.');
    return [];
  }
  const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.95 });
  return shot.canceled ? [] : pagesFromPhotos(shot.assets.map((a) => a.uri));
}

export async function pickPhotos(): Promise<Page[]> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: 0,
    quality: 1,
  });
  return picked.canceled ? [] : pagesFromPhotos(picked.assets.map((a) => a.uri));
}

export function openNewScan(pages: Page[], prefix: 'Scan' | 'Photos') {
  if (!pages.length) return;
  const doc = useLibrary.getState().addScan(pages, defaultTitle(prefix));
  router.push(`/scan/${doc.id}`);
}

export const startScan = async () => openNewScan(await scanPages(), 'Scan');
export const startFromPhotos = async () => openNewScan(await pickPhotos(), 'Photos');
