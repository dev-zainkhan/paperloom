import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Overlays } from '@/components/Overlays';
import { clearWork } from '@/lib/files';
import { useLibrary } from '@/store/library';
import { useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});
// Before any screen can write there: yesterday's exports and previews.
clearWork();

export default function RootLayout() {
  const { c, dark } = useTheme();

  // The splash stays until icons and documents are there, so nothing pops in.
  const [icons, iconError] = useFonts(Ionicons.font);
  const [library, setLibrary] = useState(useLibrary.persist.hasHydrated());
  useEffect(() => {
    // A failed load (for example, a full disk) must not leave people on the splash screen.
    const fallback = setTimeout(() => setLibrary(true), 5000);
    const stop = useLibrary.persist.onFinishHydration(() => setLibrary(true));
    return () => {
      clearTimeout(fallback);
      stop();
    };
  }, []);
  const ready = library && (icons || !!iconError);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(c.bg).catch(() => {});
  }, [c.bg]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <SafeAreaProvider>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right', animationDuration: 220 }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="page/[id]" options={{ animation: 'fade' }} />
          {/* Not with navigationBarHidden: Android then covers the camera with an explanation. */}
          <Stack.Screen name="camera" options={{ animation: 'fade', contentStyle: { backgroundColor: '#0B0C0F' } }} />
          <Stack.Screen name="incoming" options={{ animation: 'none' }} />
        </Stack>
        <Overlays />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
