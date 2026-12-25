import { type ReactNode, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, View } from 'react-native';
import { File } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { docKit } from '../../modules/doc-kit';
import { DocPicker } from '@/components/DocPicker';
import { DocRow } from '@/components/DocRow';
import { Button, Empty, Field, Header, Row, Segmented } from '@/components/ui';
import { pickPhotos, scanPages, startCard } from '@/features/capture';
import { openDoc, runSave, runShare, scanToPdf, shareDoc, saveDoc, sizeNote, toExcel } from '@/features/documents';
import { TOOLS, type Tool, type ToolId } from '@/features/tools';
import { newWorkFile, sanitizeFileName } from '@/lib/files';
import { defaultTitle, parsePageRange, plural } from '@/lib/format';
import { addResult } from '@/lib/importer';
import { buildDocx, type WordPage } from '@/lib/officeWrite';
import * as pdf from '@/lib/pdfEdit';
import type { OutFile } from '@/lib/share';
import { toParagraphs } from '@/lib/textLayout';
import { useLibrary } from '@/store/library';
import { runTask, type Report } from '@/store/ui';
import { createStyles, font, radius, space, useTheme } from '@/theme';
import type { Doc, FileDoc, TextBlock } from '@/types';

type Level = 'light' | 'medium' | 'strong';
const LEVELS: Record<Level, { label: string; detail: string; maxEdge: number; quality: number }> = {
  light: { label: 'Light', detail: 'Looks the same. Good for printing.', maxEdge: 2400, quality: 78 },
  medium: { label: 'Medium', detail: 'Good on screen and for everyday printing.', maxEdge: 1700, quality: 62 },
  strong: { label: 'Strong', detail: 'Smallest file. Photos lose some detail.', maxEdge: 1150, quality: 45 },
};

interface Options {
  split: 'range' | 'each';
  range: string;
  level: Level;
  position: pdf.NumberPosition;
  style: 'number' | 'of';
  startAt: string;
  watermark: string;
  strength: 'light' | 'medium' | 'strong';
  password: string;
  again: string;
}

const START: Options = {
  split: 'range', range: '', level: 'medium', position: 'center', style: 'number', startAt: '1',
  watermark: '', strength: 'light', password: '', again: '',
};

interface Result {
  title: string;
  note?: string;
  docs: FileDoc[];
  pictures?: OutFile[];
}

/** PDF bytes of a library document; scans are turned into a PDF first. */
async function bytesOf(doc: Doc, report?: Report): Promise<Uint8Array> {
  return doc.kind === 'scan' ? scanToPdf(doc, report) : new File(doc.uri).bytes();
}

export default function ToolScreen() {
  const { id, docs: given } = useLocalSearchParams<{ id: ToolId; docs?: string }>();
  const tool = TOOLS[id];
  const router = useRouter();
  const library = useLibrary((l) => l.docs);
  const [picked, setPicked] = useState<string[]>(given ? given.split(',') : []);
  const [confirmed, setConfirmed] = useState(!!given && !tool?.multiple);
  const [options, setOptions] = useState<Options>(START);
  const [result, setResult] = useState<Result | null>(null);
  const [trouble, setTrouble] = useState('');

  if (!tool) return <Header title="" />;
  const docs = picked.map((x) => library.find((d) => d.id === x)).filter((d): d is Doc => !!d);

  const choose = (ids: string[]) => {
    setPicked(ids);
    if (tool.multiple || !ids.length) return;
    const doc = useLibrary.getState().docs.find((d) => d.id === ids[0]);
    if (!doc) return;
    // These have a screen of their own.
    if (tool.id === 'sign') router.replace(`/sign/${doc.id}`);
    else if (tool.id === 'organize') router.replace(`/organize/${doc.id}`);
    else if (tool.id === 'to-pdf') router.replace(`/view/${doc.id}?pdf=1`);
    else setConfirmed(true);
  };

  const run = async () => {
    setTrouble('');
    const wrong = check(tool, docs, options);
    if (wrong) return setTrouble(wrong);
    const done = await runTask(BUSY[tool.id] ?? 'Working', (report) => execute(tool, docs, options, report));
    if (done) setResult(done);
  };

  const back = () => {
    if (result || !confirmed || (given && !tool.multiple)) return router.back();
    setConfirmed(false);
    if (!tool.multiple) setPicked([]);
    setTrouble('');
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Header title={tool.title} subtitle={result ? undefined : tool.detail} onBack={back} />
      {result ? (
        <Done result={result} onClose={() => router.back()} />
      ) : tool.id === 'id-card' ? (
        <CardStart />
      ) : confirmed ? (
        <OptionsStep tool={tool} docs={docs} options={options} trouble={trouble} onChange={(patch) => { setTrouble(''); setOptions((o) => ({ ...o, ...patch })); }} onRun={run} />
      ) : (
        <>
          <DocPicker accepts={tool.accepts} multiple={tool.multiple} picked={picked} onChange={choose} />
          {tool.multiple ? (
            <StickyFooter>
              <Button label={docs.length < 2 ? 'Choose at least two' : `Continue with ${docs.length}`} disabled={docs.length < 2} onPress={() => setConfirmed(true)} />
            </StickyFooter>
          ) : null}
        </>
      )}
    </KeyboardAvoidingView>
  );
}

const BUSY: Partial<Record<ToolId, string>> = {
  merge: 'Merging',
  split: 'Splitting',
  compress: 'Compressing',
  numbers: 'Adding page numbers',
  watermark: 'Adding the watermark',
  lock: 'Adding the password',
  unlock: 'Removing the password',
  'to-word': 'Reading the pages',
  'to-excel': 'Reading the pages',
  'to-images': 'Making pictures',
};

/** Pages with a picture of their own. */
function pagesIn(doc: Doc | undefined): number {
  return doc?.kind === 'scan' ? doc.pages.length : (doc?.pageCount ?? 0);
}

/** Pages the PDF has: both sides of an ID card go on one. */
function sheetsIn(doc: Doc | undefined): number {
  const pages = pagesIn(doc);
  return doc?.kind === 'scan' && doc.layout === 'card' ? Math.ceil(pages / pdf.CARDS_PER_SHEET) : pages;
}

function check(tool: Tool, docs: Doc[], o: Options): string {
  const locked = docs.find((d) => d.kind !== 'scan' && d.locked);
  if (locked && tool.id !== 'unlock') return `"${locked.title}" is protected with a password. Remove the password first.`;
  switch (tool.id) {
    case 'split':
      if (sheetsIn(docs[0]) < 2) return 'This document has only one page.';
      if (o.split === 'range' && !parsePageRange(o.range, sheetsIn(docs[0]))) return `Write page numbers from 1 to ${sheetsIn(docs[0])}, for example 1-3, 5.`;
      return '';
    case 'numbers':
      return /^\d{1,5}$/.test(o.startAt.trim()) ? '' : 'Start with a whole number.';
    case 'watermark':
      return o.watermark.trim() ? '' : 'Write the text for the watermark.';
    case 'lock':
      if (o.password.length < 4) return 'Use at least 4 characters.';
      return o.password === o.again ? '' : 'The two passwords are different.';
    case 'unlock':
      return o.password ? '' : 'Enter the password of this PDF.';
    default:
      return '';
  }
}

async function execute(tool: Tool, docs: Doc[], o: Options, report: Report): Promise<Result> {
  const [doc] = docs;
  const one = async (bytes: Uint8Array, suffix: string, title: string, note?: string): Promise<Result> => ({
    title,
    note,
    docs: [await addResult(bytes, `${doc.title} (${suffix})`, 'pdf')],
  });

  switch (tool.id) {
    case 'merge': {
      const parts: Uint8Array[] = [];
      for (const [i, d] of docs.entries()) {
        parts.push(await bytesOf(d));
        report((i + 1) / (docs.length + 1));
      }
      const merged = await addResult(await pdf.mergePdfs(parts), defaultTitle('Merged'), 'pdf');
      return { title: 'Merged into one PDF', note: `${docs.length} documents, ${plural(merged.pageCount ?? 0, 'page')}`, docs: [merged] };
    }
    case 'split': {
      const bytes = await bytesOf(doc);
      const total = sheetsIn(doc);
      if (o.split === 'range') {
        const pages = parsePageRange(o.range, total)!;
        return one(await pdf.arrangePages(bytes, pages.map((index) => ({ index }))), `pages ${o.range.trim().replace(/\s+/g, ' ')}`, `${plural(pages.length, 'page')} taken out`);
      }
      const made: FileDoc[] = [];
      for (let index = 0; index < total; index++) {
        made.push(await addResult(await pdf.arrangePages(bytes, [{ index }]), `${doc.title} (page ${index + 1})`, 'pdf'));
        report((index + 1) / total);
      }
      return { title: `Split into ${made.length} PDFs`, docs: made };
    }
    case 'compress': {
      const before = await bytesOf(doc);
      const { maxEdge, quality } = LEVELS[o.level];
      const after = await pdf.shrinkImages(
        before,
        async (jpeg, size) => {
          if (jpeg.length < 24 * 1024) return null;
          const input = newWorkFile('in.jpg');
          input.create();
          input.write(jpeg);
          const image = await docKit().enhance({ source: input.uri, target: newWorkFile('out.jpg').uri, maxEdge: Math.min(maxEdge, Math.max(size.width, size.height, 200)), quality, ignoreOrientation: true });
          const output = new File(image.uri);
          const result = { jpeg: await output.bytes(), width: image.width, height: image.height };
          input.delete();
          output.delete();
          return result;
        },
        (done, total) => report(done / total),
      );
      if (after.length > before.length * 0.97) {
        throw new Error('This PDF is already as small as it gets at this level. Files made mostly of text have no photos to shrink.');
      }
      return one(after, 'compressed', 'Smaller now', sizeNote(before.length, after.length));
    }
    case 'numbers':
      return one(await pdf.addPageNumbers(await bytesOf(doc), { position: o.position, style: o.style, startAt: Number(o.startAt) }), 'numbered', 'Page numbers added');
    case 'watermark':
      return one(await pdf.addWatermark(await bytesOf(doc), o.watermark, { light: 0.12, medium: 0.24, strong: 0.45 }[o.strength]), 'watermark', 'Watermark added');
    case 'lock':
      return one(await pdf.lockPdf(await bytesOf(doc), o.password), 'locked', 'Password added', 'Nobody can open this file without the password, and it cannot be recovered. Keep it somewhere safe.');
    case 'unlock':
      return {
        title: 'Password removed',
        docs: [await addResult(await pdf.unlockPdf(await bytesOf(doc), o.password), `${doc.title.replace(/ \(locked\)$/, '')} (unlocked)`, 'pdf')],
      };
    case 'to-word': {
      const pages: WordPage[] = [];
      await readPages(doc, report, async (text, image) => {
        const paragraphs = toParagraphs(text);
        pages.push(paragraphs.length ? { paragraphs } : { jpeg: await new File(image.uri).bytes(), width: image.width, height: image.height });
      });
      const word = await addResult(buildDocx(pages, doc.title), doc.title, 'docx');
      return { title: 'Word file ready', note: 'The text can be edited. Pages without readable text were added as pictures.', docs: [word] };
    }
    case 'to-excel': {
      const pages: TextBlock[][] = [];
      await readPages(doc, report, (text) => pages.push(text));
      const sheet = await addResult(toExcel(pages, doc.title), doc.title, 'xlsx');
      return { title: 'Excel file ready', note: 'Each page is a sheet of its own. Compare the numbers with the original before you rely on them.', docs: [sheet] };
    }
    case 'to-images': {
      const pictures: OutFile[] = [];
      const total = pagesIn(doc);
      for (let i = 0; i < total; i++) {
        const name = sanitizeFileName(`${doc.title} ${i + 1}.jpg`);
        const target = newWorkFile(name);
        if (doc.kind === 'scan') await new File(doc.pages[i].uri).copy(target);
        else await docKit().renderPdfPage(doc.uri, i, 2200, target.uri, 92);
        pictures.push({ uri: target.uri, name, mime: 'image/jpeg' });
        report((i + 1) / total);
      }
      return { title: `${plural(total, 'picture')} ready`, docs: [], pictures };
    }
    default:
      throw new Error('This tool is not available.');
  }
}

/** Recognizes the text of every page, one after the other. */
async function readPages(doc: Doc, report: Report, use: (text: TextBlock[], image: { uri: string; width: number; height: number }) => unknown) {
  const total = pagesIn(doc);
  for (let i = 0; i < total; i++) {
    report(i / total, `Reading page ${i + 1} of ${total}`);
    const image = doc.kind === 'scan'
      ? doc.pages[i]
      : await docKit().renderPdfPage(doc.uri, i, 2000, newWorkFile('page.jpg').uri, 90);
    await use(await docKit().recognizeText(image.uri), image);
  }
}

function CardStart() {
  const s = useStyles();
  return (
    <>
      <ScrollView contentContainerStyle={s.options}>
        <Text style={s.note}>Photograph the front, turn the card over, then photograph the back. Both sides go on one page, in the size of the real card.</Text>
      </ScrollView>
      <StickyFooter>
        <Button label="Scan the card" icon="scan" tone="sun" onPress={() => startCard(scanPages)} />
        <Button label="Choose two photos" icon="images-outline" tone="quiet" onPress={() => startCard(pickPhotos)} />
      </StickyFooter>
    </>
  );
}

function StickyFooter({ children }: { children: ReactNode }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>{children}</View>;
}

function OptionsStep({ tool, docs, options: o, trouble, onChange, onRun }: {
  tool: Tool;
  docs: Doc[];
  options: Options;
  trouble: string;
  onChange: (patch: Partial<Options>) => void;
  onRun: () => void;
}) {
  const s = useStyles();
  const { c } = useTheme();
  const total = sheetsIn(docs[0]);
  if (!docs.length) return <Empty icon="document-outline" title="This document is gone" body="Go back and choose another one." />;

  const labelled = (label: string, field: ReactNode) => (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{label}</Text>
      {field}
    </View>
  );

  const fields: Partial<Record<ToolId, ReactNode>> = {
    split: (
      <>
        <Segmented value={o.split} onChange={(split) => onChange({ split })} options={[{ id: 'range', label: 'Take out pages' }, { id: 'each', label: 'Every page alone' }]} />
        {o.split === 'range'
          ? labelled(`Pages (1 to ${total})`, <Field value={o.range} onChangeText={(range) => onChange({ range })} placeholder="For example 1-3, 5" keyboardType="numbers-and-punctuation" accessibilityLabel="Pages" />)
          : <Text style={s.note}>You get {total} separate PDFs.</Text>}
      </>
    ),
    compress: (
      <View style={s.card}>
        {(Object.keys(LEVELS) as Level[]).map((level) => (
          <Row key={level} icon={o.level === level ? 'radio-button-on' : 'radio-button-off'} title={LEVELS[level].label} detail={LEVELS[level].detail} onPress={() => onChange({ level })} />
        ))}
      </View>
    ),
    numbers: (
      <>
        {labelled('Where', <Segmented value={o.position} onChange={(position) => onChange({ position })} options={[{ id: 'left', label: 'Left' }, { id: 'center', label: 'Middle' }, { id: 'right', label: 'Right' }]} />)}
        {labelled('Style', <Segmented value={o.style} onChange={(style) => onChange({ style })} options={[{ id: 'number', label: '1' }, { id: 'of', label: `1 of ${total || 10}` }]} />)}
        {labelled('First number', <Field value={o.startAt} onChangeText={(startAt) => onChange({ startAt })} keyboardType="number-pad" accessibilityLabel="First number" />)}
      </>
    ),
    watermark: (
      <>
        {labelled('Text', <Field value={o.watermark} onChangeText={(watermark) => onChange({ watermark })} placeholder="For example Draft or Copy" maxLength={40} accessibilityLabel="Watermark text" />)}
        {labelled('Strength', <Segmented value={o.strength} onChange={(strength) => onChange({ strength })} options={[{ id: 'light', label: 'Light' }, { id: 'medium', label: 'Medium' }, { id: 'strong', label: 'Strong' }]} />)}
      </>
    ),
    lock: (
      <>
        {labelled('Password', <Field value={o.password} onChangeText={(password) => onChange({ password })} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Password" />)}
        {labelled('Same password again', <Field value={o.again} onChangeText={(again) => onChange({ again })} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Password again" />)}
      </>
    ),
    unlock: labelled('Password of this PDF', <Field value={o.password} onChangeText={(password) => onChange({ password })} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Password" />),
    'to-word': <Text style={s.note}>Printed text in Latin letters is recognised on this phone. Table rows stay together; other layout is not kept.</Text>,
    'to-excel': <Text style={s.note}>Best for printed tables, bills and statements in Latin letters. Text is recognised on this phone and put into rows and columns.</Text>,
    'to-images': <Text style={s.note}>You get {plural(pagesIn(docs[0]), 'picture')} in high quality, to save or share.</Text>,
    merge: <Text style={s.note}>They are joined in this order.</Text>,
  };

  const action: Partial<Record<ToolId, string>> = {
    merge: 'Merge', split: 'Split', compress: 'Compress', numbers: 'Add numbers', watermark: 'Add watermark',
    lock: 'Add password', unlock: 'Remove password', 'to-word': 'Make Word file', 'to-excel': 'Make Excel file', 'to-images': 'Make pictures',
  };

  return (
    <>
      <ScrollView contentContainerStyle={s.options} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 8 }}>
          {docs.map((d) => <DocRow key={d.id} doc={d} onPress={() => openDoc(d)} />)}
        </View>
        {fields[tool.id]}
        {trouble ? <Text style={[font.small, { color: c.danger }]} accessibilityLiveRegion="polite">{trouble}</Text> : null}
      </ScrollView>
      <StickyFooter>
        <Button label={action[tool.id] ?? 'Start'} onPress={onRun} />
      </StickyFooter>
    </>
  );
}

function Done({ result, onClose }: { result: Result; onClose: () => void }) {
  const s = useStyles();
  const single = result.docs.length === 1 ? result.docs[0] : null;
  return (
    <>
      <ScrollView contentContainerStyle={s.options}>
        <View style={{ gap: 6 }}>
          <Text style={s.doneTitle} accessibilityRole="header">{result.title}</Text>
          {result.note ? <Text style={s.note}>{result.note}</Text> : null}
        </View>
        {result.docs.length ? (
          <View style={{ gap: 8 }}>
            {result.docs.map((d) => <DocRow key={d.id} doc={d} onPress={() => openDoc(d)} />)}
            <Text style={s.note}>Kept in your files. Nothing you started from was changed.</Text>
          </View>
        ) : null}
      </ScrollView>
      <StickyFooter>
        {single ? (
          <>
            <Button label="Open" onPress={() => openDoc(single, true)} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Share" icon="share-social-outline" tone="quiet" style={{ flex: 1 }} onPress={() => shareDoc(single)} />
              <Button label="Save" icon="download-outline" tone="quiet" style={{ flex: 1 }} onPress={() => saveDoc(single)} />
            </View>
          </>
        ) : result.pictures ? (
          <>
            <Button label="Save to Pictures" icon="download-outline" onPress={() => runSave(result.pictures!)} />
            <Button label="Share" icon="share-social-outline" tone="quiet" onPress={() => runShare(result.pictures!, result.pictures![0].name.replace(/ \d+\.jpg$/, ''))} />
          </>
        ) : (
          <Button label="Done" onPress={onClose} />
        )}
      </StickyFooter>
    </>
  );
}

const useStyles = createStyles((c) => ({
  options: { padding: space.lg, paddingTop: 6, paddingBottom: 40, gap: 22 },
  card: { backgroundColor: c.surface, borderRadius: radius.lg, overflow: 'hidden', paddingVertical: 4 },
  label: { ...font.strong, color: c.ink },
  note: { ...font.body, color: c.dim },
  doneTitle: { ...font.title, color: c.ink },
  footer: { paddingHorizontal: space.lg, paddingTop: 12, gap: 10, backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border },
}));
