import { File } from 'expo-file-system';
import { docKit } from '../../modules/doc-kit';
import { deleteFile, newId, newWorkFile, pagesDir } from './files';
import type { Page, PageEdits, PageLook, Quad, TextBlock } from '@/types';

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const LOOKS: { id: PageLook; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'clean', label: 'Clean' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'gray', label: 'Grey' },
  { id: 'bw', label: 'B&W' },
];

const NO_EDITS: PageEdits = { look: 'original', rotation: 0, brightness: 0, contrast: 0 };

const flat = (quad?: Quad) => quad?.flatMap((p) => [p.x, p.y]);

function isUntouched(e: PageEdits): boolean {
  return e.look === 'original' && !e.rotation && !e.quad && !e.brightness && !e.contrast;
}

async function render(id: string, sourceUri: string, edits: PageEdits) {
  // A new name every time, so no image cache can show the old version.
  const target = new File(pagesDir(), `${id}-${newId()}.jpg`);
  return docKit().enhance({
    source: sourceUri,
    target: target.uri,
    quad: flat(edits.quad),
    rotation: edits.rotation,
    look: edits.look,
    brightness: edits.brightness,
    contrast: edits.contrast,
    maxEdge: 3400,
    quality: 88,
  });
}

/** Corners of the sheet of paper in a photo. Undefined when there is no clear page. */
export async function findPage(photoUri: string): Promise<Quad | undefined> {
  const c = await docKit().findPage(photoUri).catch(() => null);
  if (c?.length !== 8) return undefined;
  return [0, 2, 4, 6].map((i) => ({ x: c[i], y: c[i + 1] })) as Quad;
}

/**
 * Makes a page from a photo file: keeps the photo, and applies the look on top. The scanner
 * has already cropped its pages; for other photos, `findEdges` crops to the paper. `seen` is
 * where our camera saw the page, for when it can't be found in the photo.
 */
export async function createPage(photoUri: string, look: PageLook, findEdges: boolean, seen?: Quad): Promise<Page> {
  const id = newId();
  // Bakes in the camera's rotation tag, so corners and pixels agree on which way is up.
  const source = await docKit().enhance({
    source: photoUri,
    target: new File(pagesDir(), `${id}-source.jpg`).uri,
    look: 'original',
    maxEdge: 3600,
    quality: 93,
  });
  const plain: Page = { id, createdAt: Date.now(), sourceUri: source.uri, ...NO_EDITS, ...source };
  const edits: PageEdits = { ...NO_EDITS, look, quad: findEdges ? ((await findPage(source.uri)) ?? seen) : undefined };
  if (isUntouched(edits)) return plain;
  try {
    return { ...plain, ...edits, ...(await render(id, source.uri, edits)) };
  } catch {
    // Not enough memory to clean this page up. The photo itself is safe, so keep that.
    return plain;
  }
}

/** Renders a page again from its original photo. */
export async function applyEdits(page: Page, edits: PageEdits): Promise<Page> {
  const finished = isUntouched(edits)
    ? await docKit().enhance({ source: page.sourceUri, target: new File(pagesDir(), `${page.id}-${newId()}.jpg`).uri, look: 'original', maxEdge: 3400, quality: 92 })
    : await render(page.id, page.sourceUri, edits);
  deleteFile(pageTextFile(page).uri);
  return { ...page, ...edits, quad: edits.quad, ...finished, textAt: undefined };
}

/** A quick, small version for the editor. */
export function previewEdits(sourceUri: string, edits: PageEdits, maxEdge = 1200) {
  return docKit().enhance({
    source: sourceUri,
    target: newWorkFile('preview.jpg').uri,
    quad: flat(edits.quad),
    rotation: edits.rotation,
    look: edits.look,
    brightness: edits.brightness,
    contrast: edits.contrast,
    maxEdge,
    quality: 82,
  });
}

// --- Recognized text --------------------------------------------------------------

export const pageTextFile = (page: Page) => new File(pagesDir(), `${page.id}-text.json`);

export async function recognizePage(page: Page): Promise<TextBlock[]> {
  const blocks = await docKit().recognizeText(page.uri);
  const file = pageTextFile(page);
  if (!file.exists) file.create();
  file.write(JSON.stringify(blocks));
  return blocks;
}

export function readPageText(page: Page): TextBlock[] | null {
  if (!page.textAt) return null;
  const file = pageTextFile(page);
  if (!file.exists) return null;
  try {
    return JSON.parse(file.textSync()) as TextBlock[];
  } catch {
    return null;
  }
}

export function deletePageFiles(page: Page): void {
  deleteFile(page.uri);
  deleteFile(page.sourceUri);
  deleteFile(pageTextFile(page).uri);
}
