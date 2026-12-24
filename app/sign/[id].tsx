import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { docKit } from '../../modules/doc-kit';
import { renderPdfPage } from '@/components/PdfThumb';
import { ActionBar, BarAction, Button, Empty, Header, IconButton, ToggleRow } from '@/components/ui';
import { scanToPdf } from '@/features/documents';
import { newWorkFile } from '@/lib/files';
import { addResult } from '@/lib/importer';
import { placeSignature, type Signature } from '@/lib/pdfEdit';
import { useDoc } from '@/store/library';
import { usePrefs } from '@/store/prefs';
import { errorText, runTask, showToast } from '@/store/ui';
import { createStyles, font, radius, space, useTheme } from '@/theme';
import type { Point } from '@/types';

const COLORS = ['#15171C', '#1B3FA8', '#B3202A'];

export default function SignScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useDoc(id);
  const signature = usePrefs((p) => p.signature);
  const setPrefs = usePrefs((p) => p.set);
  const [drawing, setDrawing] = useState(!signature);

  if (!doc || (doc.kind !== 'scan' && doc.kind !== 'pdf')) {
    return (
      <View style={{ flex: 1 }}>
        <Header title="Sign" />
        <Empty icon="document-outline" title="This document is gone" body="It may have been deleted." />
      </View>
    );
  }
  if (drawing || !signature) {
    return (
      <Pad
        onDone={(next) => {
          setPrefs({ signature: next });
          setDrawing(false);
        }}
        onCancel={signature ? () => setDrawing(false) : undefined}
      />
    );
  }
  return <Place docId={doc.id} signature={signature} onRedraw={() => setDrawing(true)} />;
}

const STROKE = 5;

/** Curves through the midpoints of the finger's path: smooth, without lagging behind. */
function strokePath(points: Point[]): string {
  const f = (n: number) => n.toFixed(1);
  if (points.length === 1) return `M${f(points[0].x)} ${f(points[0].y)}l0.1 0.1`;
  let d = `M${f(points[0].x)} ${f(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mid = { x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 };
    d += `Q${f(points[i].x)} ${f(points[i].y)} ${f(mid.x)} ${f(mid.y)}`;
  }
  const last = points[points.length - 1];
  return `${d}L${f(last.x)} ${f(last.y)}`;
}

function Pad({ onDone, onCancel }: { onDone: (s: Signature) => void; onCancel?: () => void }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const p = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        setStrokes((all) => [...all, [p]]);
      },
      onPanResponderMove: (e) => {
        const p = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        setStrokes((all) => {
          const line = all[all.length - 1];
          const last = line[line.length - 1];
          // Skip jitter; it makes the line look nervous.
          if (Math.hypot(p.x - last.x, p.y - last.y) < 2.5) return all;
          return [...all.slice(0, -1), [...line, p]];
        });
      },
    }),
  ).current;

  const finish = () => {
    const all = strokes.flat();
    const x = Math.min(...all.map((p) => p.x)) - STROKE;
    const y = Math.min(...all.map((p) => p.y)) - STROKE;
    onDone({
      path: strokes.map((line) => strokePath(line.map((p) => ({ x: p.x - x, y: p.y - y })))).join(''),
      width: Math.max(20, Math.max(...all.map((p) => p.x)) - x + STROKE),
      height: Math.max(20, Math.max(...all.map((p) => p.y)) - y + STROKE),
      strokeWidth: STROKE,
    });
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Draw your signature" onBack={onCancel}>
        <IconButton icon="arrow-undo" label="Undo last line" disabled={!strokes.length} onPress={() => setStrokes((all) => all.slice(0, -1))} />
      </Header>
      <View style={s.pad} {...pan.panHandlers} accessibilityLabel="Signature area. Draw with your finger.">
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Svg width="100%" height="100%">
            {strokes.map((line, i) => (
              <Path key={i} d={strokePath(line)} fill="none" stroke="#15171C" strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </Svg>
          <View style={s.baseline} />
          {strokes.length ? null : <Text style={s.padHint}>Sign here with your finger</Text>}
        </View>
      </View>
      <View style={[s.padActions, { paddingBottom: insets.bottom + 16 }]}>
        <Button label="Clear" tone="quiet" disabled={!strokes.length} onPress={() => setStrokes([])} style={{ flex: 1 }} />
        <Button label="Use signature" disabled={!strokes.length} onPress={finish} style={{ flex: 2 }} />
      </View>
    </View>
  );
}

function Place({ docId, signature, onRedraw }: { docId: string; signature: Signature; onRedraw: () => void }) {
  const s = useStyles();
  const { c } = useTheme();
  const router = useRouter();
  const doc = useDoc(docId)!;
  const [source, setSource] = useState<{ uri: string; sizes: [number, number][] } | null>(null);
  const [problem, setProblem] = useState('');
  const [index, setIndex] = useState(0);
  const [image, setImage] = useState<string | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [color, setColor] = useState(COLORS[1]);
  const [everyPage, setEveryPage] = useState(false);
  // Fractions of the page: left, top and width.
  const [spot, setSpot] = useState({ x: 0.52, y: 0.78, w: 0.36 });

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        let uri: string;
        if (doc.kind === 'scan') {
          const bytes = await runTask('Preparing the pages', (report) => scanToPdf(doc, report));
          if (!bytes) return router.back();
          const file = newWorkFile('sign.pdf');
          file.create();
          file.write(bytes);
          uri = file.uri;
        } else uri = doc.uri;
        const sizes = await docKit().pdfPageSizes(uri);
        if (!live) return;
        setSource({ uri, sizes });
        setIndex(sizes.length - 1); // Signatures usually go on the last page.
      } catch (err) {
        if (live) setProblem(errorText(err));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  useEffect(() => {
    if (!source) return;
    let live = true;
    setImage(null);
    renderPdfPage(source.uri, index, 1300).then((u) => live && setImage(u), (err) => live && setProblem(errorText(err)));
    return () => {
      live = false;
    };
  }, [source, index]);

  const [pw, ph] = source?.sizes[index] ?? [1, 1.414];
  const fit = Math.min(area.w / pw, area.h / ph) || 0;
  const page = { w: pw * fit, h: ph * fit };
  const signRatio = signature.height / signature.width;

  const live = useRef({ spot, page, signRatio });
  live.current = { spot, page, signRatio };
  const drag = (kind: 'move' | 'size') => {
    let from = spot;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from = live.current.spot;
      },
      onPanResponderMove: (_, g) => {
        const { page: p, signRatio: r } = live.current;
        const dx = g.dx / p.w;
        const dy = g.dy / p.h;
        if (kind === 'size') {
          const w = Math.min(1 - from.x, Math.max(0.1, from.w + dx));
          setSpot({ ...from, w });
        } else {
          const h = (from.w * p.w * r) / p.h;
          setSpot({ ...from, x: Math.min(1 - from.w, Math.max(0, from.x + dx)), y: Math.min(1 - h, Math.max(0, from.y + dy)) });
        }
      },
    });
  };
  const move = useRef(drag('move')).current;
  const size = useRef(drag('size')).current;

  const save = async () => {
    if (!source) return;
    const result = await runTask('Signing', async () => {
      const pages = everyPage ? source.sizes.map((_, i) => i) : [index];
      const bytes = await placeSignature(
        await new File(source.uri).bytes(),
        signature,
        pages.map((p) => ({ page: p, x: spot.x, y: spot.y, width: spot.w, color })),
      );
      return addResult(bytes, `${doc.title} (signed)`, 'pdf');
    });
    if (!result) return;
    showToast('Signed copy saved. The original is unchanged.');
    router.replace(`/view/${result.id}`);
  };

  if (problem) {
    return (
      <View style={{ flex: 1 }}>
        <Header title="Sign" />
        <Empty icon="alert-circle-outline" title="This PDF can't be signed" body={problem} />
      </View>
    );
  }

  const total = source?.sizes.length ?? 1;
  return (
    <View style={{ flex: 1 }}>
      <Header title="Place your signature" subtitle="Drag it, or pull the corner to resize" />
      <View style={{ flex: 1, margin: space.lg, marginTop: 6 }} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {image && page.w ? (
          <View style={{ width: page.w, height: page.h, alignSelf: 'center', backgroundColor: '#FFFFFF' }}>
            <Image source={{ uri: image }} style={{ position: 'absolute', width: page.w, height: page.h }} contentFit="fill" />
            <View
              {...move.panHandlers}
              accessibilityLabel="Your signature. Drag to move."
              style={[s.mark, { left: spot.x * page.w, top: spot.y * page.h, width: spot.w * page.w, height: spot.w * page.w * signRatio }]}
            >
              <Svg pointerEvents="none" width="100%" height="100%" viewBox={`0 0 ${signature.width} ${signature.height}`}>
                <Path d={signature.path} fill="none" stroke={color} strokeWidth={signature.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <View {...size.panHandlers} hitSlop={14} style={s.grip} accessibilityLabel="Resize">
                <Ionicons name="resize" size={14} color="#15171C" style={{ transform: [{ scaleX: -1 }] }} />
              </View>
            </View>
          </View>
        ) : (
          <ActivityIndicator size="large" color={c.dim} style={{ flex: 1 }} />
        )}
      </View>

      <View style={s.controls}>
        {total > 1 ? (
          <View style={s.pager}>
            <IconButton icon="chevron-back" label="Previous page" disabled={index === 0} onPress={() => setIndex(index - 1)} />
            <Text style={[font.strong, { color: c.ink }]}>Page {index + 1} of {total}</Text>
            <IconButton icon="chevron-forward" label="Next page" disabled={index === total - 1} onPress={() => setIndex(index + 1)} />
          </View>
        ) : null}
        <View style={s.colors}>
          {COLORS.map((value, i) => (
            <Pressable
              key={value}
              onPress={() => setColor(value)}
              accessibilityRole="radio"
              accessibilityLabel={['Black', 'Blue', 'Red'][i]}
              accessibilityState={{ checked: color === value }}
              hitSlop={6}
              style={[s.swatch, { borderColor: color === value ? c.sun : 'transparent' }]}
            >
              <View style={[s.swatchInk, { backgroundColor: value }]} />
            </Pressable>
          ))}
        </View>
      </View>
      {total > 1 ? <ToggleRow icon="copy-outline" title="Sign every page" value={everyPage} onChange={setEveryPage} /> : null}
      <ActionBar>
        <BarAction icon="create-outline" label="Draw again" onPress={onRedraw} />
        <BarAction icon="checkmark" label="Save signed copy" strong disabled={!image} onPress={save} />
      </ActionBar>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  pad: { height: 300, marginHorizontal: space.lg, marginTop: 8, borderRadius: radius.lg, backgroundColor: '#FFFFFF', overflow: 'hidden', borderWidth: 1, borderColor: c.border },
  baseline: { position: 'absolute', left: 28, right: 28, bottom: 74, height: 1, backgroundColor: '#C9CED8' },
  padHint: { ...font.small, color: '#7A8190', position: 'absolute', bottom: 40, left: 0, right: 0, textAlign: 'center' },
  padActions: { flexDirection: 'row', gap: 12, padding: space.lg },
  mark: { position: 'absolute', borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#8A91A0' },
  grip: { position: 'absolute', right: -14, bottom: -14, width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFC531', alignItems: 'center', justifyContent: 'center' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: 8 },
  pager: { flexDirection: 'row', alignItems: 'center' },
  colors: { flexDirection: 'row', gap: 10 },
  swatch: { width: 38, height: 38, borderRadius: 19, borderWidth: 2.5, padding: 3 },
  swatchInk: { flex: 1, borderRadius: 16, borderWidth: 1, borderColor: c.border },
}));
