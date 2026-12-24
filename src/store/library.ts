import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { deleteFile, newId } from '@/lib/files';
import { defaultTitle } from '@/lib/format';
import { deletePageFiles } from '@/lib/pages';
import type { Doc, Page, ScanDoc } from '@/types';
import { fileStorage } from './storage';

interface LibraryStore {
  docs: Doc[];
  addScan: (pages: Page[], title?: string, layout?: ScanDoc['layout']) => ScanDoc;
  add: (doc: Doc) => void;
  /** Adds the documents of a backup. */
  restore: (docs: Doc[]) => void;
  update: (id: string, patch: { title?: string; starred?: boolean; openedAt?: number }) => void;
  /** Replaces the pages of a scan. Files of pages that disappear are deleted. */
  setPages: (id: string, change: (pages: Page[]) => Page[]) => void;
  remove: (ids: string[]) => void;
}

/** Version 1 stored `documents` with bare pages; 1.1 added looks under other names. */
function migrate(saved: any): { docs: Doc[] } {
  if (Array.isArray(saved?.docs)) return { docs: saved.docs };
  const looks: Record<string, Page['look']> = { magic: 'clean', gray: 'gray', bw: 'bw' };
  const docs = (saved?.documents ?? []).map(
    (d: any): ScanDoc => ({
      id: d.id,
      kind: 'scan',
      title: d.title,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      pages: (d.pages ?? []).map(
        (p: any): Page => ({
          id: p.id,
          uri: p.uri,
          width: p.width || 1240,
          height: p.height || 1754,
          createdAt: p.createdAt,
          sourceUri: p.sourceUri ?? p.uri,
          look: looks[p.filter] ?? 'original',
          rotation: p.rotation ?? 0,
          quad: p.crop,
          brightness: 0,
          contrast: 0,
        }),
      ),
    }),
  );
  return { docs };
}

export const useLibrary = create<LibraryStore>()(
  persist(
    (set, get) => ({
      docs: [],

      addScan: (pages, title, layout) => {
        const now = Date.now();
        const doc: ScanDoc = {
          id: newId(),
          kind: 'scan',
          title: title ?? defaultTitle('Scan'),
          pages,
          ...(layout ? { layout } : null),
          createdAt: now,
          updatedAt: now,
        };
        set((s) => ({ docs: [doc, ...s.docs] }));
        return doc;
      },

      add: (doc) => set((s) => ({ docs: [doc, ...s.docs] })),

      restore: (docs) => set((s) => ({ docs: [...s.docs, ...docs] })),

      update: (id, patch) =>
        set((s) => ({
          docs: s.docs.map((d) =>
            d.id === id ? { ...d, ...patch, updatedAt: patch.title ? Date.now() : d.updatedAt } : d,
          ),
        })),

      setPages: (id, change) => {
        const doc = get().docs.find((d) => d.id === id);
        if (doc?.kind !== 'scan') return;
        const pages = change(doc.pages);
        const kept = new Set(pages.flatMap((p) => [p.uri, p.sourceUri]));
        for (const old of doc.pages) {
          if (!pages.some((p) => p.id === old.id)) deletePageFiles(old);
          else if (!kept.has(old.uri)) deleteFile(old.uri);
        }
        set((s) => ({ docs: s.docs.map((d) => (d.id === id ? { ...doc, pages, updatedAt: Date.now() } : d)) }));
      },

      remove: (ids) => {
        for (const doc of get().docs) {
          if (!ids.includes(doc.id)) continue;
          if (doc.kind === 'scan') doc.pages.forEach(deletePageFiles);
          else {
            deleteFile(doc.uri);
            deleteFile(doc.coverUri);
          }
        }
        set((s) => ({ docs: s.docs.filter((d) => !ids.includes(d.id)) }));
      },
    }),
    {
      name: 'library',
      version: 10,
      storage: createJSONStorage(() => fileStorage('documents')),
      partialize: (s) => ({ docs: s.docs }),
      migrate,
    },
  ),
);

export function useDoc(id: string | undefined): Doc | undefined {
  return useLibrary((s) => s.docs.find((d) => d.id === id));
}

export function lastUsed(doc: Doc): number {
  return Math.max(doc.openedAt ?? 0, doc.updatedAt);
}

export function docSize(doc: Doc): number {
  return doc.kind === 'scan' ? doc.pages.length : doc.size;
}
