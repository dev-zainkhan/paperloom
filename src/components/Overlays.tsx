import { useEffect } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUi } from '@/store/ui';
import { createStyles, font, radius, useTheme } from '@/theme';

/** Progress panel and short messages, drawn above every screen. */
export function Overlays() {
  const busy = useUi((u) => u.busy);
  const toast = useUi((u) => u.toast);
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const s = useStyles();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => useUi.setState((u) => (u.toast?.id === toast.id ? { toast: null } : u)), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <>
      {toast ? (
        <Animated.View
          key={toast.id}
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(140)}
          style={[s.toast, { bottom: insets.bottom + 92 }]}
          accessibilityLiveRegion="polite"
        >
          <Text style={[font.small, s.toastText]}>{toast.text}</Text>
          {toast.actionLabel ? (
            <Pressable
              hitSlop={12}
              accessibilityRole="button"
              onPress={() => {
                useUi.setState({ toast: null });
                toast.onAction?.();
              }}
            >
              <Text style={[font.small, { color: c.sun, fontWeight: '700' }]}>{toast.actionLabel}</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      ) : null}
      <Modal visible={!!busy} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
        <View style={s.scrim}>
          <View style={s.panel} accessibilityLiveRegion="polite">
            {busy?.progress === undefined ? <ActivityIndicator size="large" color={c.ink} /> : null}
            <Text style={[font.strong, { color: c.ink, textAlign: 'center' }]}>{busy?.label}</Text>
            {busy?.progress !== undefined ? (
              <View style={s.track}>
                <View style={[s.bar, { width: `${Math.round(Math.min(1, busy.progress) * 100)}%` }]} />
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

const useStyles = createStyles((c) => ({
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#24272E',
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  toastText: { flex: 1, color: '#FFFFFF' },
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.scrim },
  panel: { width: 264, padding: 24, gap: 16, borderRadius: radius.lg, backgroundColor: c.surface, alignItems: 'center' },
  track: { alignSelf: 'stretch', height: 8, borderRadius: 4, backgroundColor: c.sunken, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4, backgroundColor: c.sun },
}));
