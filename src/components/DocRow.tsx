import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatBytes, plural, relativeDate } from '@/lib/format';
import { KIND_LABEL } from '@/lib/kinds';
import { lastUsed } from '@/store/library';
import { createStyles, font, radius, space, useTheme } from '@/theme';
import type { Doc } from '@/types';
import { DocThumb } from './DocThumb';
import { IconButton } from './ui';

export function docDetail(doc: Doc): string {
  if (doc.kind === 'scan') return doc.layout === 'card' ? 'ID card' : `Scan, ${plural(doc.pages.length, 'page')}`;
  const pages = doc.pageCount ? `, ${plural(doc.pageCount, 'page')}` : '';
  return `${KIND_LABEL[doc.kind]}${pages}, ${formatBytes(doc.size)}`;
}

interface Props {
  doc: Doc;
  onPress: () => void;
  onLongPress?: () => void;
  onMenu?: () => void;
  selected?: boolean;
  /** Place in the chosen order, shown instead of a tick. */
  order?: number;
}

function a11y(doc: Doc, selected?: boolean) {
  return {
    accessibilityRole: 'button' as const,
    accessibilityLabel: `${doc.title}. ${docDetail(doc)}`,
    accessibilityState: { selected: !!selected },
  };
}

export function DocRow({ doc, onPress, onLongPress, onMenu, selected, order }: Props) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} {...a11y(doc, selected)}
      style={({ pressed }) => [s.row, pressed && s.pressed, selected && s.selected]}>
      <DocThumb doc={doc} width={46} />
      <View style={s.text}>
        <View style={s.titleLine}>
          <Text style={s.title} numberOfLines={1}>{doc.title}</Text>
          {doc.starred ? <Ionicons name="star" size={14} color={c.sun} /> : null}
        </View>
        <Text style={s.detail} numberOfLines={1}>{docDetail(doc)}</Text>
        <Text style={s.date} numberOfLines={1}>{relativeDate(lastUsed(doc))}</Text>
      </View>
      {order ? (
        <View style={s.order}><Text style={s.orderText}>{order}</Text></View>
      ) : selected !== undefined && !onMenu ? (
        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? c.ink : c.faint} style={s.check} />
      ) : null}
      {onMenu ? <IconButton icon="ellipsis-vertical" label={`Actions for ${doc.title}`} onPress={onMenu} color={c.dim} size={19} /> : null}
    </Pressable>
  );
}

export function DocTile({ doc, width, onPress, onLongPress, selected }: Props & { width: number }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} {...a11y(doc, selected)}
      style={({ pressed }) => [s.tile, { width }, pressed && s.pressed, selected && s.selected]}>
      <DocThumb doc={doc} width={width - 16} ratio={1.18} />
      {selected ? <Ionicons name="checkmark-circle" size={26} color={c.ink} style={s.tileCheck} /> : null}
      <Text style={[s.title, { marginTop: 9 }]} numberOfLines={1}>{doc.title}</Text>
      <Text style={s.date} numberOfLines={1}>{docDetail(doc)}</Text>
    </Pressable>
  );
}

const useStyles = createStyles((c) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 9, paddingLeft: 10, paddingRight: 4, borderRadius: radius.md, backgroundColor: c.surface },
  pressed: { backgroundColor: c.sunken },
  selected: { backgroundColor: c.sunSoft },
  text: { flex: 1 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { ...font.strong, color: c.ink, flexShrink: 1 },
  detail: { ...font.small, color: c.dim, marginTop: 2 },
  date: { ...font.small, color: c.faint, marginTop: 1 },
  check: { marginRight: space.md },
  order: { marginRight: space.md, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sun },
  orderText: { ...font.small, fontWeight: '700', color: c.onSun },
  tile: { padding: 8, paddingBottom: 11, borderRadius: radius.lg, backgroundColor: c.surface },
  tileCheck: { position: 'absolute', top: 14, right: 14 },
}));
