import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { DocMenu } from '@/components/DocMenu';
import { FileMark } from '@/components/DocThumb';
import { PageGrid } from '@/components/PageGrid';
import { ActionBar, BarAction, Button, Empty, Header, IconButton, Prompt, Row, Sheet } from '@/components/ui';
import { CARD, pickPhotos, scanPages } from '@/features/capture';
import { exportScan, runSave, runShare, type ExportFormat } from '@/features/documents';
import { formatBytes, plural } from '@/lib/format';
import { fileSize } from '@/lib/files';
import type { OutFile } from '@/lib/share';
import { useDoc, useLibrary } from '@/store/library';
import { usePrefs } from '@/store/prefs';
import { runTask } from '@/store/ui';
import { createStyles, font, radius, space, useTheme } from '@/theme';
import type { DocKind } from '@/types';

const FORMATS: { id: ExportFormat; mark: DocKind | 'image'; title: string; detail: string }[] = [
  { id: 'pdf', mark: 'pdf', title: 'PDF', detail: 'Best for sending and printing' },
  { id: 'docx', mark: 'word', title: 'Word', detail: 'The recognised text, ready to edit' },
  { id: 'xlsx', mark: 'sheet', title: 'Excel', detail: 'Tables, in rows and columns' },
  { id: 'pptx', mark: 'slides', title: 'PowerPoint', detail: 'One page on each slide' },
  { id: 'jpg', mark: 'image', title: 'Pictures', detail: 'Each page as a JPG' },
  { id: 'txt', mark: 'text', title: 'Plain text', detail: 'Only the words' },
];

export default function ScanScreen() {
  const s = useStyles();
  const { c } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useDoc(id);
  const setPages = useLibrary((l) => l.setPages);
  const update = useLibrary((l) => l.update);
  const searchable = usePrefs((p) => p.searchable);
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [ready, setReady] = useState<{ files: OutFile[]; label: string } | null>(null);

  if (doc?.kind !== 'scan') {
    return (
      <View style={{ flex: 1 }}>
        <Header title="" />
        <Empty icon="document-outline" title="This scan is gone" body="It may have been deleted." />
      </View>
    );
  }

  const isCard = doc.layout === 'card';
  const add = async (source: typeof scanPages) => {
    setAdding(false);
    const pages = await source(isCard ? CARD : undefined);
    if (pages.length) setPages(doc.id, (old) => [...old, ...pages]);
  };

  const make = async (format: ExportFormat, label: string) => {
    setExporting(false);
    const files = await runTask('Making the file', (report) => exportScan(doc, format, report));
    if (files) setReady({ files, label });
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title={doc.title} subtitle={isCard ? 'ID card, both sides on one page' : plural(doc.pages.length, 'page')} onTitlePress={() => setRenaming(true)}>
        <IconButton icon="ellipsis-vertical" label="More" onPress={() => setMenu(true)} />
      </Header>

      {doc.pages.length ? (
        <PageGrid
          ids={doc.pages.map((p) => p.id)}
          onReorder={(ids) => setPages(doc.id, (old) => ids.map((x) => old.find((p) => p.id === x)!))}
          render={(pageId, index, size) => {
            const page = doc.pages.find((p) => p.id === pageId);
            if (!page) return null;
            return (
              <Pressable
                onPress={() => router.push(`/page/${doc.id}?page=${page.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Page ${index + 1}. Opens the editor. Hold to move.`}
                style={s.page}
              >
                <Image source={{ uri: page.uri }} style={{ width: size.width, height: size.height - 30 }} contentFit="contain" transition={90} />
                <Text style={s.number}>{index + 1}</Text>
              </Pressable>
            );
          }}
          footer={isCard && doc.pages.length === 1
            ? <Text style={s.hint}>Only one side so far. Add the other with Add pages.</Text>
            : doc.pages.length > 1 ? <Text style={s.hint}>Hold a page to move it</Text> : null}
        />
      ) : (
        <View style={{ flex: 1 }}>
          <Empty icon="scan" title="No pages left" body="Add a page to keep using this document.">
            <Button label="Scan a page" icon="scan" tone="sun" onPress={() => add(scanPages)} style={{ marginTop: 8 }} />
          </Empty>
        </View>
      )}

      <ActionBar>
        <BarAction icon="add" label="Add pages" onPress={() => setAdding(true)} />
        <BarAction icon="text" label="Text" disabled={!doc.pages.length} onPress={() => router.push(`/text/${doc.id}`)} />
        <BarAction icon="pencil" label="Sign" disabled={!doc.pages.length} onPress={() => router.push(`/sign/${doc.id}`)} />
        <BarAction icon="share-outline" label="Export" strong disabled={!doc.pages.length} onPress={() => setExporting(true)} />
      </ActionBar>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add pages">
        <Row icon="scan" title="Scan with the camera" onPress={() => add(scanPages)} />
        <Row icon="images-outline" title="Choose from photos" onPress={() => add(pickPhotos)} />
      </Sheet>

      <Sheet open={exporting} onClose={() => setExporting(false)} title="Export as">
        {FORMATS.map((f) => (
          <Pressable key={f.id} accessibilityRole="button" onPress={() => make(f.id, f.title)} style={({ pressed }) => [s.format, pressed && { backgroundColor: c.sunken }]}>
            <FileMark kind={f.mark} width={34} />
            <View style={{ flex: 1 }}>
              <Text style={[font.strong, { color: c.ink }]}>{f.title}</Text>
              <Text style={[font.small, { color: c.dim }]}>{f.id === 'pdf' && searchable ? 'With text you can search and copy' : f.detail}</Text>
            </View>
          </Pressable>
        ))}
      </Sheet>

      <Sheet open={!!ready} onClose={() => setReady(null)} title={ready && ready.files.length > 1 ? `${ready.files.length} pictures ready` : ready?.label === 'Pictures' ? 'Picture ready' : `${ready?.label ?? ''} ready`}>
        {ready ? (
          <View style={s.ready}>
            <Text style={[font.body, { color: c.dim }]} numberOfLines={2}>
              {ready.files.length > 1 ? '' : `${ready.files[0].name}, `}
              {formatBytes(ready.files.reduce((n, f) => n + fileSize(f.uri), 0))}
            </Text>
            <Button
              label="Share"
              icon="share-social-outline"
              onPress={() => {
                setReady(null);
                void runShare(ready.files, doc.title);
              }}
            />
            <Button
              label="Save to phone"
              icon="download-outline"
              tone="quiet"
              onPress={() => {
                setReady(null);
                void runSave(ready.files);
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <DocMenu id={menu ? doc.id : null} onClose={() => setMenu(false)} onDeleted={() => router.dismissTo('/')} />
      <Prompt open={renaming} title="Rename" initial={doc.title} action="Save" onClose={() => setRenaming(false)} onSubmit={(title) => update(doc.id, { title })} />
    </View>
  );
}

const useStyles = createStyles((c) => ({
  page: { flex: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.surface },
  number: { ...font.small, color: c.dim, height: 30, lineHeight: 29, textAlign: 'center' },
  hint: { ...font.small, color: c.faint, textAlign: 'center' },
  format: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: space.lg, paddingVertical: 9 },
  ready: { padding: space.lg, paddingTop: 0, gap: 12 },
}));
