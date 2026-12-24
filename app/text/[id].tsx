import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { ActionBar, BarAction, Button, Empty, Header } from '@/components/ui';
import { ensureText, exportScan, runShare } from '@/features/documents';
import { readPageText } from '@/lib/pages';
import { toPlainText } from '@/lib/textLayout';
import { useDoc } from '@/store/library';
import { runTask, showToast } from '@/store/ui';
import { createStyles, font, radius, space } from '@/theme';

export default function TextScreen() {
  const s = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useDoc(id);
  const scan = doc?.kind === 'scan' ? doc : undefined;
  const [failed, setFailed] = useState(false);

  const read = useCallback(async () => {
    if (!scan || scan.pages.every((p) => p.textAt)) return;
    setFailed(false);
    const done = await runTask('Reading the pages', (report) => ensureText(scan, report));
    if (!done) setFailed(true);
  }, [scan]);

  useEffect(() => {
    void read();
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!scan) return <Header title="Text" />;

  const texts = scan.pages.map((p) => ({ id: p.id, ready: !!p.textAt, text: toPlainText(readPageText(p) ?? []) }));
  const all = texts.map((t) => t.text).filter(Boolean).join('\n\n');
  const finished = texts.every((t) => t.ready);

  const share = async (format: 'docx' | 'txt') => {
    const files = await runTask('Getting the file ready', (report) => exportScan(scan, format, report));
    if (files) await runShare(files, scan.title);
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Text" subtitle={scan.title} />
      {finished && !all ? (
        <Empty icon="text" title="No text found" body="Recognition works with printed text in Latin letters, such as English, French or Spanish. Handwriting and other alphabets are not supported." />
      ) : failed ? (
        <Empty icon="alert-circle-outline" title="The text couldn't be read" body="Try again. If it keeps failing, scan the page once more in better light.">
          <Button label="Try again" onPress={read} style={{ marginTop: 8 }} />
        </Empty>
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: 14 }}>
          {texts.filter((t) => t.text).map((t) => (
            <View key={t.id} style={s.card}>
              {scan.pages.length > 1 ? <Text style={s.page}>Page {scan.pages.findIndex((p) => p.id === t.id) + 1}</Text> : null}
              <Text style={s.text} selectable>{t.text}</Text>
            </View>
          ))}
        </ScrollView>
      )}
      <ActionBar>
        <BarAction
          icon="copy-outline"
          label="Copy all"
          disabled={!all}
          onPress={async () => {
            await Clipboard.setStringAsync(all);
            showToast('Text copied');
          }}
        />
        <BarAction icon="document-outline" label="Share as text" disabled={!all} onPress={() => share('txt')} />
        <BarAction icon="create-outline" label="Share as Word" strong disabled={!all} onPress={() => share('docx')} />
      </ActionBar>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  card: { backgroundColor: c.surface, borderRadius: radius.md, padding: space.lg },
  page: { ...font.small, color: c.dim, marginBottom: 8 },
  text: { ...font.body, color: c.ink },
}));
