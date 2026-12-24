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
