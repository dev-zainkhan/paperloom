import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useCameraPermissions } from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSequence, withTiming, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PageCamera, type CameraHint, type PageCameraHandle } from '../modules/doc-kit';
import { Button, type IconName } from '@/components/ui';
import { cameraSession, closeCamera, forgetCamera } from '@/features/camera';
import { pickPhotos } from '@/features/capture';
import { newId, newWorkDir } from '@/lib/files';
import { plural } from '@/lib/format';
import { createPage, deletePageFiles } from '@/lib/pages';
import { usePrefs } from '@/store/prefs';
import { runTask, showToast } from '@/store/ui';
import { createStyles, font, radius } from '@/theme';
import type { Page, Quad } from '@/types';

interface Shot {
  key: string;
  photo: string;
  /** Missing while the page is being cleaned up. */
  page?: Page;
}

/** The camera keeps its dark look in both themes, so the picture is easy to judge. */
const DARK = { ground: '#0B0C0F', chip: 'rgba(255, 255, 255, 0.13)', text: '#FFFFFF', dim: 'rgba(255, 255, 255, 0.66)' };

export default function CameraScreen() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [access, askAccess] = useCameraPermissions();
  const [session] = useState(cameraSession);
  const { look = usePrefs.getState().look, limit = 0, card = false } = session?.options ?? {};
  const auto = usePrefs((p) => p.autoCapture);
  const setPrefs = usePrefs((p) => p.set);

  const camera = useRef<PageCameraHandle>(null);
  const [folder] = useState(() => newWorkDir().uri);
  const [shots, setShots] = useState<Shot[]>([]);
  const [hint, setHint] = useState<CameraHint>('search');
  const [taking, setTaking] = useState(false);
  const [live, setLive] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Photos are cleaned up one after the other while the next page is already in view.
  const list = useRef<Shot[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const leaving = useRef(false);
  const strip = useRef<ScrollView>(null);
  const change = useCallback((next: Shot[]) => {
    list.current = next;
    setShots(next);
  }, []);

  useEffect(() => {
    if (access && !access.granted && access.canAskAgain) void askAccess();
    // Only once: after a "no", the button below asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access === null]);

  const finish = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    if (list.current.some((shot) => !shot.page)) {
      await runTask('Cleaning up the pages', () => queue.current);
    }
    closeCamera(list.current.flatMap((shot) => shot.page ?? []));
  }, []);

  const add = (photo: string, quad?: Quad) => {
    const shot: Shot = { key: newId(), photo };
    change([...list.current, shot]);
    queue.current = queue.current.then(async () => {
      if (!list.current.some((x) => x.key === shot.key)) return;
      try {
        const page = await createPage(photo, look, true, quad);
        // Removed, or the screen was left, while the page was being made.
        if (list.current.some((x) => x.key === shot.key)) change(list.current.map((x) => (x.key === shot.key ? { ...x, page } : x)));
        else deletePageFiles(page);
      } catch {
        change(list.current.filter((x) => x.key !== shot.key));
        showToast("That photo couldn't be read. Take it again.");
      }
    });
    if (limit && list.current.length >= limit) void finish();
  };

  const remove = (shot: Shot) => {
    if (shot.page) deletePageFiles(shot.page);
    change(list.current.filter((x) => x.key !== shot.key));
  };

  const leave = useCallback(() => {
    if (leaving.current) return;
    const discard = () => {
      leaving.current = true;
      const pages = list.current.flatMap((shot) => shot.page ?? []);
      list.current = [];
      pages.forEach(deletePageFiles);
      closeCamera([]);
    };
    if (!list.current.length) return discard();
    Alert.alert(`Discard ${plural(list.current.length, 'page')}?`, 'The photos you just took will be deleted.', [
      { text: 'Keep scanning', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discard },
    ]);
  }, []);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => {
      back.remove();
      forgetCamera(session);
    };
  }, [leave, session]);

  const importPhotos = async () => {
    const pages = await pickPhotos({ look, limit: limit ? Math.max(1, limit - list.current.length) : undefined });
    if (!pages.length) return;
    change([...list.current, ...pages.map((page) => ({ key: page.id, photo: page.uri, page }))]);
    if (limit && list.current.length >= limit) void finish();
  };

  const flash = useSharedValue(0);
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  const press = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));

  const count = shots.length;
  const side = count ? 'back' : 'front';
  const say: Record<CameraHint, string> = {
    search: card ? `Point the camera at the ${side} of the card` : 'Point the camera at a page',
    dark: torch === null ? "It's too dark here" : "It's dark. Turn on the light",
    hold: auto ? 'Hold still' : card ? `Ready for the ${side}` : 'Page found. Tap the button',
    next: card ? 'Now turn the card over' : 'Got it. Next page',
  };
  const lit = hint === 'hold' && !taking;

  return (
    <View style={[s.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + 10 }]}>
      <StatusBar style="light" />
      <View style={s.top}>
        <Round icon="close" label="Close the camera" onPress={leave} />
        <Text style={s.title} numberOfLines={1} accessibilityRole="header">{card ? 'ID card' : count ? plural(count, 'page') : 'Scan'}</Text>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: auto }}
          accessibilityLabel="Take photos automatically"
          hitSlop={8}
          onPress={() => setPrefs({ autoCapture: !auto })}
          style={({ pressed }) => [s.auto, auto && { backgroundColor: SUN }, pressed && { opacity: 0.7 }]}
        >
          <Text style={[s.autoText, auto && { color: '#15171C' }]}>Auto</Text>
        </Pressable>
        {torch !== null ? <Round icon={torch ? 'flash' : 'flash-off'} label="Light" on={torch} onPress={() => setTorch(!torch)} /> : null}
      </View>

      <View style={s.view}>
        {access?.granted && !problem ? (
          <PageCamera
            ref={camera}
            style={{ flex: 1 }}
            outputDir={folder}
            auto={auto && !(limit && count >= limit)}
            torch={!!torch}
            onState={({ nativeEvent: e }) => {
              if (e.ready) {
                setLive(true);
                setTorch(e.torch ? false : null);
              }
              if (e.hint) setHint(e.hint);
              if (e.missed) setTaking(false);
            }}
            onShutter={() => {
              setTaking(true);
              flash.value = withSequence(withTiming(0.85, { duration: 50 }), withTiming(0, { duration: 260 }));
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            }}
            onPhoto={({ nativeEvent: e }) => {
              setTaking(false);
              const q = e.quad;
              add(e.uri, q?.length === 8 ? ([0, 2, 4, 6].map((i) => ({ x: q[i], y: q[i + 1] })) as Quad) : undefined);
            }}
            onProblem={({ nativeEvent: e }) => {
              setTaking(false);
              if (list.current.length) showToast(e.message);
              else setProblem(e.message);
            }}
          />
        ) : access || problem ? (
          <View style={s.empty}>
            <Ionicons name="camera-outline" size={46} color={DARK.dim} />
            <Text style={s.emptyTitle}>{problem ? 'The camera is not available' : 'Paperloom needs the camera'}</Text>
            <Text style={s.emptyText}>{problem ?? 'It is used only while this screen is open. You can also choose photos you already have.'}</Text>
            {problem ? (
              <Button label="Try again" tone="sun" onPress={() => {
                setLive(false);
                setProblem(null);
              }} />
            ) : (
              <Button label="Allow the camera" tone="sun" onPress={() => (access?.canAskAgain ? askAccess() : Linking.openSettings())} />
            )}
          </View>
        ) : null}

        <Animated.View pointerEvents="none" style={[s.flash, flashStyle]} />
        {access?.granted && !problem ? (
          <View pointerEvents="none" style={s.hintRow}>
            <View style={[s.hint, lit && s.hintLit]}>
              <Text style={[s.hintText, lit && { color: '#15171C' }]} accessibilityLiveRegion="polite">{taking ? 'Taking the photo' : live ? say[hint] : 'Starting the camera'}</Text>
            </View>
          </View>
        ) : null}
      </View>

      <View style={s.strip}>
        {count ? (
          <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.stripInner} onContentSizeChange={() => strip.current?.scrollToEnd()}>
            {shots.map((shot, i) => (
              <Animated.View key={shot.key} entering={ZoomIn.duration(180)} style={s.thumb}>
                <Image source={{ uri: shot.page?.uri ?? shot.photo }} style={[s.thumbImage, !shot.page && { opacity: 0.55 }]} contentFit="cover" transition={120} />
                <Text style={s.thumbNumber}>{i + 1}</Text>
                <Pressable onPress={() => remove(shot)} hitSlop={10} style={s.thumbRemove} accessibilityRole="button" accessibilityLabel={`Remove page ${i + 1}`}>
                  <Ionicons name="close" size={14} color="#FFFFFF" />
                </Pressable>
              </Animated.View>
            ))}
          </ScrollView>
        ) : (
          <Text style={s.tip}>{auto ? 'The photo is taken when the page is still' : 'Press the button to take the photo'}</Text>
        )}
      </View>

      <View style={s.bottom}>
        <Pressable style={s.side} onPress={importPhotos} accessibilityRole="button" accessibilityLabel="Choose from photos">
          <View style={s.round}><Ionicons name="images-outline" size={22} color="#FFFFFF" /></View>
          <Text style={s.sideText}>Photos</Text>
        </Pressable>
        <Animated.View style={pressStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take the photo"
            accessibilityState={{ disabled: taking || !access?.granted }}
            disabled={taking || !access?.granted || !!problem}
            onPressIn={() => (press.value = withTiming(0.92, { duration: 80 }))}
            onPressOut={() => (press.value = withTiming(1, { duration: 120 }))}
            onPress={() => camera.current?.takePhoto().catch(() => {})}
            style={[s.shutter, (!access?.granted || !!problem) && { opacity: 0.35 }]}
          >
            <View style={[s.shutterInner, taking && { opacity: 0.5 }]} />
          </Pressable>
        </Animated.View>
        <View style={s.side}>
          {count ? (
            <Animated.View entering={FadeIn.duration(160)}>
              <Pressable onPress={finish} disabled={taking} style={({ pressed }) => [s.done, (pressed || taking) && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`Done, ${plural(count, 'page')}`}>
                <Text style={s.doneText}>Done</Text>
                <Ionicons name="arrow-forward" size={18} color="#15171C" />
              </Pressable>
            </Animated.View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function Round({ icon, label, on, onPress }: { icon: IconName; label: string; on?: boolean; onPress: () => void }) {
  const s = useStyles();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} accessibilityState={on === undefined ? undefined : { selected: on }} style={({ pressed }) => [s.round, on && { backgroundColor: SUN }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={22} color={on ? '#15171C' : '#FFFFFF'} />
    </Pressable>
  );
}

const SUN = '#FFC531';
const useStyles = createStyles(() => ({
  screen: { flex: 1, backgroundColor: DARK.ground },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  title: { ...font.heading, color: DARK.text, flex: 1 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: DARK.chip },
  view: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  flash: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#FFFFFF' },
  hintRow: { position: 'absolute', left: 16, right: 16, bottom: 16, alignItems: 'center' },
  hint: { backgroundColor: 'rgba(11, 12, 15, 0.78)', borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 9 },
  hintLit: { backgroundColor: SUN },
  hintText: { ...font.small, fontSize: 14.5, color: DARK.text, textAlign: 'center' },
  strip: { height: 88, justifyContent: 'center' },
  stripInner: { paddingHorizontal: 14, gap: 10, alignItems: 'center' },
  thumb: { width: 54, height: 72, borderRadius: 8, overflow: 'hidden', backgroundColor: '#24272E' },
  thumbImage: { width: 54, height: 72 },
  thumbNumber: { ...font.tiny, position: 'absolute', left: 4, bottom: 4, minWidth: 18, textAlign: 'center', color: '#FFFFFF', backgroundColor: 'rgba(11, 12, 15, 0.72)', borderRadius: 5, paddingHorizontal: 4 },
  thumbRemove: { position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11, 12, 15, 0.72)' },
  auto: { height: 44, borderRadius: 22, paddingHorizontal: 18, justifyContent: 'center', backgroundColor: DARK.chip },
  autoText: { ...font.strong, color: DARK.text },
  tip: { ...font.small, color: DARK.dim, textAlign: 'center', paddingHorizontal: 16 },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 6 },
  side: { width: 98, alignItems: 'center', gap: 5 },
  sideText: { ...font.tiny, color: DARK.dim },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: SUN },
  done: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: SUN, borderRadius: radius.pill, paddingLeft: 17, paddingRight: 13, minHeight: 48 },
  doneText: { ...font.strong, color: '#15171C' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  emptyTitle: { ...font.title, color: DARK.text, textAlign: 'center' },
  emptyText: { ...font.body, color: DARK.dim, textAlign: 'center', marginBottom: 8 },
}));
