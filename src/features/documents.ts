import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { formatBytes } from '@/lib/format';
import { importFile, isImage } from '@/lib/importer';
import { OPENABLE_MIMES, typeOf } from '@/lib/kinds';
import { buildDocx, buildPptx, buildXlsx, type WordPage } from '@/lib/officeWrite';
import { recognizePage, readPageText } from '@/lib/pages';
import { cardsToPdf, imagesToPdf } from '@/lib/pdfEdit';
import { openInOtherApp, saveFiles, shareFiles, withName, writeOut, type OutFile } from '@/lib/share';
import { toParagraphs, toPlainText, toTable } from '@/lib/textLayout';
import { useLibrary } from '@/store/library';
import { usePrefs } from '@/store/prefs';
import { runTask, showToast, type Report } from '@/store/ui';
import type { Doc, FileDoc, Page, ScanDoc, TextBlock } from '@/types';
import { openNewScan, pagesFromPhotos } from './capture';

export function openDoc(doc: Doc, replace = false) {
  useLibrary.getState().update(doc.id, { openedAt: Date.now() });
  const path = doc.kind === 'scan' ? (`/scan/${doc.id}` as const) : (`/view/${doc.id}` as const);
  if (replace) router.replace(path);
  else router.push(path);
}

/** System file picker. Files are copied into the library. */
export async function pickFiles(types: string[] = OPENABLE_MIMES, multiple = false): Promise<FileDoc[]> {
  const picked = await DocumentPicker.getDocumentAsync({ type: types, multiple, copyToCacheDirectory: true });
  if (picked.canceled) return [];
  const docs = await runTask('Opening', async () => {
    const done: FileDoc[] = [];
    for (const a of picked.assets) done.push(await importFile({ uri: a.uri, name: a.name, mime: a.mimeType }));
    return done;
  }, "This file couldn't be opened");
  return docs ?? [];
}

export async function openFromPhone() {
  const [doc] = await pickFiles();
  if (doc) openDoc(doc);
}

/** Files handed over by another app through "Open with" or "Share". */
export async function openIncoming(files: { uri: string; name: string; mime?: string | null }[]) {
  const photos = files.filter(isImage);
  if (photos.length) {
    const pages = await pagesFromPhotos(photos.map((f) => f.uri));
    if (pages.length) {
      router.dismissTo('/');
      openNewScan(pages, 'Photos');
      return true;
    }
    return false;
  }
  const docs = await runTask('Opening', async () => {
    const done: FileDoc[] = [];
    for (const f of files) done.push(await importFile(f));
    return done;
  }, "This file couldn't be opened");
  if (!docs?.length) return false;
  router.dismissTo('/');
  if (docs.length === 1) openDoc(docs[0]);
  else showToast(`${docs.length} files added to your library`);
  return true;
}

// --- Text ------------------------------------------------------------------------

/** Recognizes any pages that don't have text yet. Resolves with the text of every page. */
export async function ensureText(doc: ScanDoc, report?: Report): Promise<Map<string, TextBlock[]>> {
  const result = new Map<string, TextBlock[]>();
  const fresh: string[] = [];
  let done = 0;
  for (const page of doc.pages) {
    let blocks = readPageText(page);
    if (!blocks) {
      report?.(done / doc.pages.length, `Reading page ${done + 1} of ${doc.pages.length}`);
      blocks = await recognizePage(page);
      fresh.push(page.id);
    }
    result.set(page.id, blocks);
    done++;
  }
  if (fresh.length) {
    const now = Date.now();
    useLibrary.getState().setPages(doc.id, (pages) => pages.map((p) => (fresh.includes(p.id) ? { ...p, textAt: now } : p)));
  }
  return result;
}

// --- Exports ----------------------------------------------------------------------

const pageBytes = async (page: Page) => ({
  jpeg: await new File(page.uri).bytes(),
  width: page.width,
  height: page.height,
});

export async function scanToPdf(doc: ScanDoc, report?: Report): Promise<Uint8Array> {
  const { searchable, paper } = usePrefs.getState();
  let text = new Map<string, TextBlock[]>();
  if (searchable) {
    // Text is a bonus: without it the PDF is still complete.
    text = await ensureText(doc, (p, label) => report?.(p * 0.8, label)).catch(() => text);
  }
  report?.(0.85, 'Making the PDF');
  const pages = [];
  for (const page of doc.pages) {
    pages.push({ ...(await pageBytes(page)), lines: text.get(page.id)?.flatMap((b) => b.lines) });
  }
  return doc.layout === 'card' ? cardsToPdf(pages, doc.title, paper) : imagesToPdf(pages, doc.title, paper);
}

export type ExportFormat = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'jpg' | 'txt';

export async function exportScan(doc: ScanDoc, format: ExportFormat, report: Report): Promise<OutFile[]> {
  const mime = typeOf(format)?.mime ?? 'image/jpeg';
  switch (format) {
    case 'pdf':
      return [writeOut(await scanToPdf(doc, report), `${doc.title}.pdf`, mime)];
    case 'docx': {
      const text = await ensureText(doc, report);
      const pages: WordPage[] = [];
      for (const page of doc.pages) {
        const paragraphs = toParagraphs(text.get(page.id) ?? []);
        // A page without words (a photo, a drawing) goes in as a picture.
        pages.push(paragraphs.length ? { paragraphs } : await pageBytes(page));
      }
      return [writeOut(buildDocx(pages, doc.title), `${doc.title}.docx`, mime)];
    }
    case 'xlsx': {
      const text = await ensureText(doc, report);
      return [writeOut(toExcel(doc.pages.map((p) => text.get(p.id) ?? []), doc.title), `${doc.title}.xlsx`, mime)];
    }
    case 'pptx': {
      const slides = [];
      for (const page of doc.pages) slides.push({ ...(await pageBytes(page)), text: toPlainText(readPageText(page) ?? []) });
      return [writeOut(buildPptx(slides, doc.title), `${doc.title}.pptx`, mime)];
    }
    case 'txt': {
      const text = await ensureText(doc, report);
      const all = doc.pages.map((p) => toPlainText(text.get(p.id) ?? [])).filter(Boolean).join('\n\n');
      if (!all) throw new Error('No text was found on these pages.');
      return [writeOut(new TextEncoder().encode(all), `${doc.title}.txt`, mime)];
    }
    case 'jpg': {
      const files: OutFile[] = [];
      for (const [i, page] of doc.pages.entries()) {
        const suffix = doc.pages.length > 1 ? ` ${i + 1}` : '';
        files.push(await withName(page.uri, `${doc.title}${suffix}.jpg`, 'image/jpeg'));
      }
      return files;
    }
  }
}

/** An Excel file from the recognized text of each page, one sheet per page. */
export function toExcel(pages: TextBlock[][], title: string): Uint8Array {
  const sheets = pages.map((blocks, i) => ({ name: `Page ${i + 1}`, rows: toTable(blocks) })).filter((sheet) => sheet.rows.length);
  if (!sheets.length) throw new Error('No text was found on these pages.');
  return buildXlsx(sheets, title);
}

/** The document as a file people can use elsewhere: scans become PDFs, files stay as they are. */
async function asFile(doc: Doc, report: Report): Promise<OutFile> {
  if (doc.kind === 'scan') return (await exportScan(doc, 'pdf', report))[0];
  return withName(doc.uri, `${doc.title}.${doc.ext}`, typeOf(doc.ext)!.mime);
}

export async function shareDoc(doc: Doc) {
  const file = await runTask('Getting the file ready', (report) => asFile(doc, report));
  if (file) await runShare([file], doc.title);
}

export async function saveDoc(doc: Doc) {
  const file = await runTask('Getting the file ready', (report) => asFile(doc, report));
  if (file) await runSave([file]);
}

export async function openDocElsewhere(doc: Doc) {
  const file = await runTask('Getting the file ready', (report) => asFile(doc, report));
  if (!file) return;
  await openInOtherApp(file).catch(() => Alert.alert('No app found', 'No other app on this phone can open this type of file.'));
}

export async function runShare(files: OutFile[], title: string) {
  try {
    await shareFiles(files, title);
  } catch (err) {
    Alert.alert("Sharing didn't work", err instanceof Error ? err.message : String(err));
  }
}

export async function runSave(files: OutFile[]) {
  try {
    const where = await saveFiles(files);
    if (where) showToast(files.length > 1 ? `${files.length} files saved to ${where}` : `Saved to ${where}`);
  } catch (err) {
    Alert.alert("Saving didn't work", err instanceof Error ? err.message : String(err));
  }
}

export function confirmDelete(docs: Doc[], onDone?: () => void) {
  const one = docs.length === 1;
  Alert.alert(
    one ? `Delete "${docs[0].title}"?` : `Delete ${docs.length} documents?`,
    'This removes the copy inside Paperloom. It cannot be undone. Files you saved elsewhere stay where they are.',
    [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          onDone?.();
          useLibrary.getState().remove(docs.map((d) => d.id));
          showToast(one ? 'Document deleted' : `${docs.length} documents deleted`);
        },
      },
    ],
  );
}

export function sizeNote(before: number, after: number): string {
  const saved = Math.round((1 - after / before) * 100);
  return `${formatBytes(before)} to ${formatBytes(after)}, ${saved}% smaller`;
}
