import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CropView } from '@/components/CropView';
import { Slider } from '@/components/Slider';
import type { IconName } from '@/components/ui';
import { Zoomable } from '@/components/Zoomable';
import { getImageRatio } from '@/lib/imageSize';
import { applyEdits, findPage, FULL_QUAD, LOOKS, previewEdits } from '@/lib/pages';
import { useDoc, useLibrary } from '@/store/library';
import { errorText, runTask, showToast } from '@/store/ui';
import { font, space } from '@/theme';
import type { Page, PageEdits, PageLook, Quad, Rotation } from '@/types';

const BACK = '#0E0F12';
const PANEL = '#1A1C21';
const PAPER = '#FFFFFF';
const DIM = '#A7AEBB';
const SUN = '#FFC531';

type Mode = 'look' | 'crop' | 'adjust';

const editsOf = (p: Page): PageEdits => ({ look: p.look, rotation: p.rotation, quad: p.quad, brightness: p.brightness, contrast: p.contrast });
const sameEdits = (a: PageEdits, b: PageEdits) => JSON.stringify(a) === JSON.stringify(b);

/** Always dark, whatever the app theme: paper is easiest to judge against black. */
export default function PageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string; page?: string }>();
  const doc = useDoc(params.id);
  const setPages = useLibrary((l) => l.setPages);
  const pages = doc?.kind === 'scan' ? doc.pages : [];

  const [pageId, setPageId] = useState(params.page ?? pages[0]?.id);
  const index = Math.max(0, pages.findIndex((p) => p.id === pageId));
  const page = pages[index] as Page | undefined;

  const [edits, setEdits] = useState<PageEdits | null>(page ? editsOf(page) : null);
  const [mode, setMode] = useState<Mode>('look');
  const [crop, setCrop] = useState<Quad>(FULL_QUAD);
  const [ratio, setRatio] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Partial<Record<PageLook, string>>>({});
  const [working, setWorking] = useState(false);

  // A different page, or the same page saved with new edits.
  useEffect(() => {
    if (!page) return;
    setEdits(editsOf(page));
    setPreview(null);
    let live = true;
    getImageRatio(page.sourceUri).then((r) => live && setRatio(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id, page?.uri]);

  const dirty = !!page && !!edits && !sameEdits(edits, editsOf(page));

  // Live preview. Only the newest request may win.
  const ticket = useRef(0);
  useEffect(() => {
    if (!page || !edits) return;
    const mine = ++ticket.current;
    if (sameEdits(edits, editsOf(page))) {
      setPreview(null);
      setWorking(false);
      return;
    }
    setWorking(true);
    const timer = setTimeout(() => {
      previewEdits(page.sourceUri, edits, 1400)
        .then((image) => mine === ticket.current && setPreview(image.uri))
        .catch((err) => mine === ticket.current && Alert.alert("This change didn't work", errorText(err)))
        .finally(() => mine === ticket.current && setWorking(false));
    }, 70);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits, page?.id, page?.uri]);

  // Small samples of every look, for the strip.
  const sampleKey = page ? `${page.id}|${JSON.stringify(edits?.quad)}|${edits?.rotation}` : '';
  useEffect(() => {
    if (!page || !edits) return;
    let live = true;
    setThumbs({});
    (async () => {
      for (const { id } of LOOKS) {
        const image = await previewEdits(page.sourceUri, { ...edits, look: id, brightness: 0, contrast: 0 }, 260).catch(() => null);
        if (!live) return;
        if (image) setThumbs((t) => ({ ...t, [id]: image.uri }));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleKey]);

  /** Writes pending edits at full size. True when it is safe to move on. */
  const save = async (): Promise<boolean> => {
    if (!page || !edits || !dirty || !doc) return true;
    const next = await runTask('Saving the page', () => applyEdits(page, edits));
    if (!next) return false;
    setPages(doc.id, (all) => all.map((p) => (p.id === page.id ? next : p)));
    return true;
  };

  const leave = async () => {
    if (mode === 'crop') return setMode('look');
    if (await save()) router.back();
  };
  const latestLeave = useRef(leave);
  latestLeave.current = leave;
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      void latestLeave.current();
      return true;
    });
    return () => back.remove();
  }, []);

  const go = async (step: 1 | -1) => {
    const next = pages[index + step];
    if (next && (await save())) setPageId(next.id);
  };

  const applyLookToAll = async () => {
    if (!doc || !edits) return;
    const { look, brightness, contrast } = edits;
    const done = await runTask('Updating every page', async (report) => {
      const next = new Map<string, Page>();
      for (const [i, p] of pages.entries()) {
        const wanted: PageEdits = p.id === page?.id ? edits : { ...editsOf(p), look, brightness, contrast };
        next.set(p.id, sameEdits(wanted, editsOf(p)) ? p : await applyEdits(p, wanted));
        report((i + 1) / pages.length);
      }
      return next;
    });
    if (!done) return;
    setPages(doc.id, (all) => all.map((p) => done.get(p.id) ?? p));
    showToast(`All ${pages.length} pages use this look`);
  };

  const removePage = () => {
    if (!page || !doc) return;
    Alert.alert(`Delete page ${index + 1}?`, 'This cannot be undone.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const next = pages[index + 1] ?? pages[index - 1];
          setPages(doc.id, (all) => all.filter((p) => p.id !== page.id));
          if (next) setPageId(next.id);
          else router.back();
        },
      },
    ]);
  };

  const change = (patch: Partial<PageEdits>) => setEdits((e) => (e ? { ...e, ...patch } : e));
  const shown = useMemo(() => preview ?? page?.uri, [preview, page?.uri]);

  if (!page || !edits) return <View style={{ flex: 1, backgroundColor: BACK }} />;

  return (
    <View style={{ flex: 1, backgroundColor: BACK }}>
      <StatusBar style="light" />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: insets.top + 6, paddingHorizontal: space.sm, paddingBottom: 6, zIndex: 2, backgroundColor: BACK }}>
        <DarkIcon icon={mode === 'crop' ? 'close' : 'arrow-back'} label={mode === 'crop' ? 'Cancel cropping' : 'Back'} onPress={leave} />
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
          {mode === 'crop' ? (
            <Text style={[font.heading, { color: PAPER }]}>Drag the corners</Text>
          ) : (
            <>
              <DarkIcon icon="chevron-back" label="Previous page" onPress={() => go(-1)} disabled={index === 0} />
              <Text style={[font.strong, { color: PAPER, minWidth: 64, textAlign: 'center' }]}>{index + 1} of {pages.length}</Text>
              <DarkIcon icon="chevron-forward" label="Next page" onPress={() => go(1)} disabled={index === pages.length - 1} />
            </>
          )}
        </View>
        {mode === 'crop' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              const whole = crop.every((p, i) => Math.abs(p.x - FULL_QUAD[i].x) + Math.abs(p.y - FULL_QUAD[i].y) < 0.004);
              change({ quad: whole ? undefined : crop });
              setMode('look');
            }}
            style={{ height: 44, paddingHorizontal: 18, borderRadius: 12, backgroundColor: SUN, justifyContent: 'center' }}
          >
            <Text style={[font.strong, { color: BACK }]}>Crop</Text>
          </Pressable>
        ) : (
          <DarkIcon icon="trash-outline" label="Delete this page" onPress={removePage} />
        )}
      </View>

      <View style={{ flex: 1, overflow: 'hidden' }}>
        {mode === 'crop' && ratio ? (
          <CropView uri={page.sourceUri} ratio={ratio} quad={crop} onChange={setCrop} />
        ) : (
          <Zoomable key={page.id} onSwipe={go}>
            <Image source={{ uri: shown }} style={{ flex: 1, margin: 14 }} contentFit="contain" transition={70} accessibilityLabel={`Page ${index + 1}`} />
          </Zoomable>
        )}
        {working ? <ActivityIndicator color={SUN} style={{ position: 'absolute', top: 14, right: 18 }} /> : null}
      </View>

      <View style={{ backgroundColor: PANEL, paddingBottom: insets.bottom + 6 }}>
        {mode === 'look' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: 12, gap: 12 }}>
            {LOOKS.map((l) => {
              const on = edits.look === l.id;
              return (
                <Pressable key={l.id} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={l.label} onPress={() => change({ look: l.id })} style={{ alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 62, height: 78, borderRadius: 9, overflow: 'hidden', borderWidth: 2.5, borderColor: on ? SUN : 'transparent', backgroundColor: '#2A2E36' }}>
                    <Image source={thumbs[l.id] ? { uri: thumbs[l.id] } : null} style={{ flex: 1 }} contentFit="cover" />
                  </View>
                  <Text style={[font.tiny, { color: on ? PAPER : DIM }]}>{l.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : mode === 'adjust' ? (
          <View style={{ paddingHorizontal: space.lg, paddingTop: 10 }}>
            <Slider label="Brightness" value={edits.brightness} onChange={(brightness) => change({ brightness })} />
            <Slider label="Contrast" value={edits.contrast} onChange={(contrast) => change({ contrast })} />
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', paddingTop: 10, paddingHorizontal: space.sm }}>
          {mode === 'crop' ? (
            <>
              <DarkTool icon="expand" label="Whole photo" onPress={() => setCrop(FULL_QUAD)} />
              <DarkTool
                icon="scan"
                label="Find edges"
                onPress={async () => {
                  const quad = await findPage(page.sourceUri);
                  if (quad) setCrop(quad);
                  else showToast('No clear page edges in this photo');
                }}
              />
            </>
          ) : (
            <>
              <DarkTool icon="color-wand" label="Look" on={mode === 'look'} onPress={() => setMode('look')} />
              <DarkTool icon="crop" label="Crop" onPress={() => { setCrop(edits.quad ?? FULL_QUAD); setMode('crop'); }} />
              <DarkTool icon="reload" label="Rotate" onPress={() => change({ rotation: ((edits.rotation + 90) % 360) as Rotation })} />
              <DarkTool icon="sunny" label="Adjust" on={mode === 'adjust'} onPress={() => setMode('adjust')} />
              {pages.length > 1 ? <DarkTool icon="copy" label="Use for all" onPress={applyLookToAll} /> : null}
            </>
          )}
        </View>
      </View>
    </View>
  );
}

function DarkIcon({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1 })}>
      <Ionicons name={icon} size={23} color={PAPER} />
    </Pressable>
  );
}

function DarkTool({ icon, label, onPress, on }: { icon: IconName; label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} onPress={onPress} style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 5, paddingVertical: 7, opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name={icon} size={22} color={on ? SUN : PAPER} />
      <Text style={[font.tiny, { color: on ? SUN : DIM }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}
