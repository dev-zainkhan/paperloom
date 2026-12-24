import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { createStyles, KIND_COLOR, radius } from '@/theme';
import type { Doc, DocKind } from '@/types';

type MarkKind = DocKind | 'image';
const LETTERS: Record<MarkKind, string> = { scan: '', pdf: 'PDF', word: 'W', slides: 'P', sheet: 'X', text: 'TXT', image: 'JPG' };

/** A coloured page with a cut corner; the colour and letter tell the file type. */
export function FileMark({ kind, width = 40 }: { kind: MarkKind; width?: number }) {
  const s = useStyles();
  const long = LETTERS[kind].length > 1;
  return (
    <View style={{ width, height: width * 1.25 }}>
      <Svg width={width} height={width * 1.25} viewBox="0 0 40 50">
        <Path d="M5 0H27L40 13V45a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5Z" fill={KIND_COLOR[kind]} />
        <Path d="M27 0 40 13H30a3 3 0 0 1-3-3Z" fill="#FFFFFF" opacity={0.38} />
      </Svg>
      <Text style={[s.letters, { fontSize: width * (long ? 0.3 : 0.5), lineHeight: width * 0.56, bottom: width * 0.14 }]} allowFontScaling={false}>
        {LETTERS[kind]}
      </Text>
    </View>
  );
}

/** Picture of the first page when there is one, otherwise the file mark. */
export function DocThumb({ doc, width, ratio = 1.3 }: { doc: Doc; width: number; ratio?: number }) {
  const s = useStyles();
  const cover = doc.kind === 'scan' ? doc.pages[0]?.uri : doc.coverUri;
  const height = width * ratio;
  if (!cover) {
    return (
      <View style={[s.frame, s.center, { width, height }]}>
        <FileMark kind={doc.kind} width={Math.min(width * 0.62, 64)} />
        {doc.kind !== 'scan' && doc.locked ? (
          <View style={s.lock}><Ionicons name="lock-closed" size={11} color="#FFFFFF" /></View>
        ) : null}
      </View>
    );
  }
  return (
    <View style={[s.frame, { width, height }]}>
      <Image source={{ uri: cover }} style={s.image} contentFit="cover" contentPosition="top" recyclingKey={doc.id} transition={80} />
    </View>
  );
}

const useStyles = createStyles((c) => ({
  frame: { borderRadius: radius.sm, overflow: 'hidden', backgroundColor: c.sunken, borderWidth: 1, borderColor: c.border },
  center: { alignItems: 'center', justifyContent: 'center' },
  image: { flex: 1 },
  letters: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#FFFFFF', fontFamily: 'Figtree', fontWeight: '700' },
  lock: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#15171C',
  },
}));
