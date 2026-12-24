import { type ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName } from '@/components/ui';
import { startScan } from '@/features/capture';
import { createStyles, font, useTheme } from '@/theme';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const TABS: Record<string, { label: string; icon: IconName; on: IconName }> = {
  index: { label: 'Home', icon: 'home-outline', on: 'home' },
  files: { label: 'Files', icon: 'folder-outline', on: 'folder' },
  tools: { label: 'Tools', icon: 'construct-outline', on: 'construct' },
  settings: { label: 'Settings', icon: 'options-outline', on: 'options' },
};

function TabBar({ state, navigation }: TabBarProps) {
  const s = useStyles();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();

  const tabs = state.routes.filter((r) => TABS[r.name]).map((route) => {
    const tab = TABS[route.name];
    const on = state.routes[state.index].key === route.key;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={tab.label}
        style={s.tab}
        onPress={() => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!on && !event.defaultPrevented) navigation.navigate(route.name);
        }}
      >
        <Ionicons name={on ? tab.on : tab.icon} size={23} color={on ? c.ink : c.faint} />
        <Text style={[font.tiny, { color: on ? c.ink : c.dim }]}>{tab.label}</Text>
      </Pressable>
    );
  });

  return (
    <View style={[s.bar, { paddingBottom: insets.bottom + 4 }]}>
      {tabs.slice(0, 2)}
      <View style={s.tab}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scan"
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            void startScan();
          }}
          style={({ pressed }) => [s.scan, pressed && { opacity: 0.85 }]}
        >
          <Ionicons name="scan" size={29} color={c.onSun} />
        </Pressable>
      </View>
      {tabs.slice(2)}
    </View>
  );
}

export default function TabsLayout() {
  const { c } = useTheme();
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="files" />
      <Tabs.Screen name="tools" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}

const useStyles = createStyles((c) => ({
  bar: { flexDirection: 'row', alignItems: 'flex-end', backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 7 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 48 },
  scan: { width: 62, height: 62, marginTop: -26, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sun },
}));
