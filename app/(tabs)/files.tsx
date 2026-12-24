import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, FlatList, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DocMenu } from '@/components/DocMenu';
import { DocRow, DocTile } from '@/components/DocRow';
import { Button, Chip, Empty, Field, IconButton, Row, Sheet } from '@/components/ui';
import { confirmDelete, openDoc, openFromPhone } from '@/features/documents';
import { KIND_LABEL } from '@/lib/kinds';
import { docSize, lastUsed, useLibrary } from '@/store/library';
import { usePrefs, type LibrarySort } from '@/store/prefs';
import { createStyles, font, KIND_COLOR, space, useTheme } from '@/theme';
import type { Doc, DocKind } from '@/types';

type Filter = 'all' | 'starred' | DocKind;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'scan', label: 'Scans' },
  { id: 'pdf', label: KIND_LABEL.pdf },
  { id: 'word', label: KIND_LABEL.word },
  { id: 'slides', label: KIND_LABEL.slides },
  { id: 'sheet', label: KIND_LABEL.sheet },
  { id: 'text', label: KIND_LABEL.text },
  { id: 'starred', label: 'Starred' },
];

const SORTS: { id: LibrarySort; label: string }[] = [
  { id: 'recent', label: 'Last used first' },
  { id: 'name', label: 'Name, A to Z' },
  { id: 'size', label: 'Largest first' },
];

export default function Files() {
  const s = useStyles();
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { search } = useLocalSearchParams<{ search?: string }>();
  const docs = useLibrary((l) => l.docs);
  const { layout, sort, set } = usePrefs();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [menu, setMenu] = useState<string | null>(null);
  const [sorting, setSorting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const selecting = picked.length > 0;

  const present = useMemo(() => new Set<Filter>(docs.flatMap((d) => (d.starred ? [d.kind, 'starred' as const] : [d.kind]))), [docs]);
  // Don't get stuck on a filter whose last document was just deleted.
  const active = filter === 'all' || present.has(filter) ? filter : 'all';

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const order: Record<LibrarySort, (a: Doc, b: Doc) => number> = {
      recent: (a, b) => lastUsed(b) - lastUsed(a),
      name: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
      size: (a, b) => docSize(b) - docSize(a),
    };
    return docs
      .filter((d) => (active === 'all' ? true : active === 'starred' ? d.starred : d.kind === active))
      .filter((d) => words.every((w) => d.title.toLowerCase().includes(w)))
      .sort(order[sort]);
  }, [docs, query, active, sort]);

  useFocusEffect(
    useMemo(
      () => () => {
        const back = BackHandler.addEventListener('hardwareBackPress', () => {
          if (!selecting) return false;
          setPicked([]);
          return true;
        });
        return () => back.remove();
      },
      [selecting],
    ),
  );

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const press = (doc: Doc) => (selecting ? toggle(doc.id) : openDoc(doc));
  const pickedDocs = docs.filter((d) => picked.includes(d.id));
  const canMerge = pickedDocs.length > 1 && pickedDocs.every((d) => d.kind === 'scan' || d.kind === 'pdf');
  const grid = layout === 'grid';
  const columns = Math.max(2, Math.floor(width / 190));
  const tileWidth = (width - space.lg * 2 - 12 * (columns - 1)) / columns;

  return (
    <View style={{ flex: 1, paddingTop: insets.top + 8 }}>
      <View style={s.top}>
        {selecting ? (
          <>
            <IconButton icon="close" label="Stop selecting" onPress={() => setPicked([])} />
            <Text style={s.title}>{picked.length} selected</Text>
            {canMerge ? (
              <IconButton
                icon="git-merge"
                label="Merge selected into one PDF"
                onPress={() => {
                  setPicked([]);
                  router.push(`/tool/merge?docs=${picked.join(',')}`);
                }}
              />
            ) : null}
            <IconButton icon="trash-outline" label="Delete selected" color={c.danger} onPress={() => confirmDelete(pickedDocs, () => setPicked([]))} />
          </>
        ) : (
          <>
            <Text style={[s.title, { marginLeft: 8 }]} accessibilityRole="header">Files</Text>
            <IconButton icon="add" label="Add a file from your phone" onPress={openFromPhone} size={27} />
            <IconButton icon="swap-vertical" label="Sort" onPress={() => setSorting(true)} />
            <IconButton icon={grid ? 'list' : 'grid-outline'} label={grid ? 'Show as list' : 'Show as grid'} onPress={() => set({ layout: grid ? 'list' : 'grid' })} />
          </>
        )}
      </View>

      <View style={{ paddingHorizontal: space.lg }}>
        <SearchField value={query} onChange={setQuery} focus={search} />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters} keyboardShouldPersistTaps="handled">
          {FILTERS.filter((f) => f.id === 'all' || present.has(f.id)).map((f) => (
            <Chip
              key={f.id}
              label={f.label}
              selected={f.id === active}
              dot={f.id === 'all' || f.id === 'starred' ? undefined : KIND_COLOR[f.id]}
              onPress={() => setFilter(f.id)}
            />
          ))}
        </ScrollView>
      </View>

      <FlatList
        // A different number of columns needs a fresh list.
        key={grid ? `grid${columns}` : 'list'}
        data={shown}
        numColumns={grid ? columns : 1}
        keyExtractor={(d) => d.id}
        columnWrapperStyle={grid ? { gap: 12 } : undefined}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 48, gap: grid ? 12 : 8 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) =>
          grid ? (
            <DocTile doc={item} width={tileWidth} onPress={() => press(item)} onLongPress={() => toggle(item.id)} selected={selecting ? picked.includes(item.id) : undefined} />
          ) : (
            <DocRow
              doc={item}
              onPress={() => press(item)}
              onLongPress={() => toggle(item.id)}
              onMenu={selecting ? undefined : () => setMenu(item.id)}
              selected={selecting ? picked.includes(item.id) : undefined}
            />
          )
        }
        ListEmptyComponent={
          query ? (
            <Empty icon="search" title={`Nothing called "${query}"`} body="Check the spelling, or choose All to search every type of file." />
          ) : (
            <Empty icon="folder-open-outline" title="No files yet" body="Add a PDF, Word, PowerPoint or Excel file, or scan something.">
              <Button label="Add a file" icon="add" tone="quiet" onPress={openFromPhone} style={{ marginTop: 8 }} />
            </Empty>
          )
        }
      />

      <DocMenu id={menu} onClose={() => setMenu(null)} />
      <Sheet open={sorting} onClose={() => setSorting(false)} title="Sort by">
        {SORTS.map((o) => (
          <Row
            key={o.id}
            icon={o.id === sort ? 'radio-button-on' : 'radio-button-off'}
            title={o.label}
            onPress={() => {
              set({ sort: o.id });
              setSorting(false);
            }}
          />
        ))}
      </Sheet>
    </View>
  );
}

/** Remounts to take focus when Home's search button is used. */
function SearchField({ value, onChange, focus }: { value: string; onChange: (v: string) => void; focus?: string }) {
  const router = useRouter();
  const [key, setKey] = useState(0);
  const wanted = useRef(false);
  useEffect(() => {
    if (!focus) return;
    wanted.current = true;
    setKey((k) => k + 1);
    router.setParams({ search: undefined });
  }, [focus, router]);
  return (
    <Field key={key} icon="search" value={value} onChangeText={onChange} placeholder="Search by name" autoCapitalize="none" autoCorrect={false} returnKeyType="search" autoFocus={wanted.current} />
  );
}

const useStyles = createStyles((c) => ({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, minHeight: 48, marginBottom: 6 },
  title: { ...font.hero, color: c.ink, flex: 1, fontSize: 27 },
  filters: { gap: 8, paddingHorizontal: space.lg, paddingVertical: 12 },
}));
