import { StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';
import { usePrefs } from '@/store/prefs';
import type { DocKind } from '@/types';

export interface Palette {
  bg: string;
  surface: string;
  /** Fields, wells and pressed rows. */
  sunken: string;
  border: string;
  ink: string;
  dim: string;
  faint: string;
  /** Main buttons: ink on light, paper on dark. */
  primary: string;
  onPrimary: string;
  /** The brand yellow. Reserved for scanning and for "selected". */
  sun: string;
  sunSoft: string;
  onSun: string;
  danger: string;
  success: string;
  scrim: string;
}

const light: Palette = {
  bg: '#F3F4F7',
  surface: '#FFFFFF',
  sunken: '#E9EBF0',
  border: '#DFE2E9',
  ink: '#15171C',
  dim: '#5A6170',
  faint: '#8A91A0',
  primary: '#15171C',
  onPrimary: '#FFFFFF',
  sun: '#FFC531',
  sunSoft: '#FFF0C7',
  onSun: '#15171C',
  danger: '#C8242B',
  success: '#147A46',
  scrim: 'rgba(12, 13, 16, 0.5)',
};

const dark: Palette = {
  bg: '#0E0F12',
  surface: '#1A1C21',
  sunken: '#262930',
  border: '#2D313A',
  ink: '#F1F2F5',
  dim: '#A7AEBB',
  faint: '#79808E',
  primary: '#F1F2F5',
  onPrimary: '#15171C',
  sun: '#FFC531',
  sunSoft: '#3A3118',
  onSun: '#15171C',
  danger: '#FF7A7A',
  success: '#5FCB92',
  scrim: 'rgba(0, 0, 0, 0.64)',
};

/** One colour per file type, the same everywhere in the app. */
export const KIND_COLOR: Record<DocKind | 'image', string> = {
  scan: '#FFC531',
  pdf: '#E5383B',
  word: '#2563D9',
  slides: '#DD5B1E',
  sheet: '#178A50',
  text: '#6A7180',
  image: '#0F8C9C',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 };

const display = 'Bricolage';
const text = 'Figtree';
export const font = {
  hero: { fontFamily: display, fontWeight: '700', fontSize: 30, lineHeight: 35, letterSpacing: -0.6 },
  title: { fontFamily: display, fontWeight: '700', fontSize: 22, lineHeight: 27, letterSpacing: -0.3 },
  heading: { fontFamily: display, fontWeight: '600', fontSize: 17, lineHeight: 22 },
  body: { fontFamily: text, fontWeight: '400', fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: text, fontWeight: '600', fontSize: 16, lineHeight: 21 },
  small: { fontFamily: text, fontWeight: '500', fontSize: 13.5, lineHeight: 18 },
  tiny: { fontFamily: text, fontWeight: '600', fontSize: 12, lineHeight: 15 },
} satisfies Record<string, TextStyle>;

export interface Theme {
  dark: boolean;
  c: Palette;
}

const LIGHT: Theme = { dark: false, c: light };
const DARK: Theme = { dark: true, c: dark };

export function useTheme(): Theme {
  const system = useColorScheme();
  const choice = usePrefs((s) => s.theme);
  return (choice === 'system' ? system === 'dark' : choice === 'dark') ? DARK : LIGHT;
}

type Named<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

/** StyleSheet.create that follows the light or dark palette. */
export function createStyles<T extends Named<T>>(build: (c: Palette, dark: boolean) => T): () => T {
  let forLight: T | undefined;
  let forDark: T | undefined;
  return function useStyles() {
    const { dark: isDark } = useTheme();
    if (isDark) return (forDark ??= StyleSheet.create(build(dark, true)) as T);
    return (forLight ??= StyleSheet.create(build(light, false)) as T);
  };
}
