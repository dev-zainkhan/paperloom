import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { PaperSize, Signature } from '@/lib/pdfEdit';
import type { PageLook } from '@/types';
import { fileStorage } from './storage';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type LibrarySort = 'recent' | 'name' | 'size';

interface Prefs {
  theme: ThemeChoice;
  layout: 'list' | 'grid';
  sort: LibrarySort;
  /** Take the photo as soon as the page is held still. */
  autoCapture: boolean;
  /** Use the camera screen of Google Play services instead of ours. */
  googleScanner: boolean;
  /** Look applied to newly scanned pages. */
  look: PageLook;
  paper: PaperSize;
  /** Recognize text while exporting, so PDFs can be searched. */
  searchable: boolean;
  signature: Signature | null;
}

interface PrefsStore extends Prefs {
  set: (patch: Partial<Prefs>) => void;
}

export const usePrefs = create<PrefsStore>()(
  persist(
    (set) => ({
      theme: 'system',
      layout: 'list',
      sort: 'recent',
      autoCapture: true,
      googleScanner: false,
      look: 'clean',
      paper: 'a4',
      searchable: true,
      signature: null,
      set: (patch) => set(patch),
    }),
    {
      name: 'settings',
      version: 1,
      storage: createJSONStorage(() => fileStorage()),
      partialize: ({ set: _set, ...prefs }) => prefs,
    },
  ),
);
