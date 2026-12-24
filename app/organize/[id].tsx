import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { docKit } from '../../modules/doc-kit';
import { PageGrid } from '@/components/PageGrid';
import { PdfThumb } from '@/components/PdfThumb';
import { ActionBar, BarAction, Empty, Header } from '@/components/ui';
import { addResult } from '@/lib/importer';
import { arrangePages } from '@/lib/pdfEdit';
import { plural } from '@/lib/format';
import { useDoc } from '@/store/library';
import { errorText, runTask, showToast } from '@/store/ui';
import { createStyles, font, radius, useTheme } from '@/theme';

interface Item {
  id: string;
  index: number;
  rotate: number;
}

export default function OrganizeScreen() {
  const s = useStyles();
  const { c } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useDoc(id);
  const file = doc?.kind === 'pdf' ? doc : undefined;
  const [items, setItems] = useState<Item[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    if (!file) return;
    docKit().pdfPageSizes(file.uri).then(
      (sizes) => setItems(sizes.map((_, index) => ({ id: `p${index}`, index, rotate: 0 }))),
      (err) => setProblem(errorText(err)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  if (!file || problem) {
    return (
      <View style={{ flex: 1 }}>
        <Header title="Organise pages" />
        <Empty icon="alert-circle-outline" title="This PDF can't be changed" body={problem || 'It may have been deleted.'} />
      </View>
    );
  }

  const edit = (next: Item[]) => {
    setItems(next);
    setChanged(true);
  };
  const back = () => {
    if (!changed) return router.back();
    Alert.alert('Leave without saving?', 'Your page changes will be lost.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => router.back() },
    ]);
  };
  const save = async () => {
    const result = await runTask('Saving the pages', async () =>
      addResult(await arrangePages(await new File(file.uri).bytes(), items!.map((i) => ({ index: i.index, rotate: i.rotate }))), `${file.title} (edited)`, 'pdf'),
    );
    if (!result) return;
    showToast('Saved as a new PDF. The original is unchanged.');
    router.dismissTo('/');
    router.push(`/view/${result.id}`);
  };

  return (
    <View style={{ flex: 1 }}>
      <Header
        title="Organise pages"
        subtitle={picked.length ? `${picked.length} selected` : items ? `${plural(items.length, 'page')}. Hold to move, tap to select` : file.title}
        onBack={back}
      />
      {items ? (
        <PageGrid
          ids={items.map((i) => i.id)}
          columns={3}
          ratio={1.45}
          onReorder={(ids) => edit(ids.map((x) => items.find((i) => i.id === x)!))}
          render={(itemId, position, size) => {
            const item = items.find((i) => i.id === itemId);
            if (!item) return null;
            const on = picked.includes(item.id);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Page ${position + 1}`}
                onPress={() => setPicked((p) => (on ? p.filter((x) => x !== item.id) : [...p, item.id]))}
                style={[s.page, on && { borderColor: c.sun }]}
              >
                <PdfThumb uri={file.uri} index={item.index} rotation={item.rotate} width={size.width - 5} height={size.height - 29} />
                <Text style={s.number}>{position + 1}</Text>
                {on ? <Ionicons name="checkmark-circle" size={24} color={c.sun} style={s.check} /> : null}
              </Pressable>
            );
          }}
        />
      ) : (
        <ActivityIndicator size="large" color={c.dim} style={{ flex: 1 }} />
      )}
      <ActionBar>
        <BarAction icon="reload" label="Rotate" disabled={!picked.length} onPress={() => edit(items!.map((i) => (picked.includes(i.id) ? { ...i, rotate: (i.rotate + 90) % 360 } : i)))} />
        <BarAction
          icon="trash-outline"
          label="Remove"
          disabled={!picked.length || picked.length === items?.length}
          onPress={() => {
            edit(items!.filter((i) => !picked.includes(i.id)));
            setPicked([]);
          }}
        />
        <BarAction icon="checkmark" label="Save" strong disabled={!changed} onPress={save} />
      </ActionBar>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  page: { flex: 1, borderRadius: radius.sm, overflow: 'hidden', borderWidth: 2.5, borderColor: 'transparent', backgroundColor: c.surface },
  number: { ...font.tiny, color: c.dim, height: 24, lineHeight: 23, textAlign: 'center' },
  check: { position: 'absolute', top: 4, right: 4 },
}));
