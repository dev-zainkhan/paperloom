import { File, Paths } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StateStorage } from 'zustand/middleware';

/**
 * Keeps a store in one JSON file. AsyncStorage can't be used for the library: Android
 * refuses to read back a row over 2 MB, which would lose every document at once.
 */
export function fileStorage(legacyKey?: string): StateStorage {
  const file = (name: string) => new File(Paths.document, `${name}.json`);
  return {
    getItem: (name) => {
      // The second file is only there alone if the app was killed in the middle of a save.
      for (const saved of [file(name), file(`${name}.next`)]) {
        if (!saved.exists) continue;
        try {
          const text = saved.textSync();
          JSON.parse(text);
          return text;
        } catch {
          // Unreadable: set it aside instead of writing over it.
          saved.moveSync(file(`${name}.damaged`), { overwrite: true });
        }
      }
      // First start after an update from version 1.
      return legacyKey ? AsyncStorage.getItem(legacyKey) : null;
    },
    setItem: (name, value) => {
      // Write aside, then swap: at every moment one of the two files is complete.
      const next = file(`${name}.next`);
      if (!next.exists) next.create();
      next.write(value);
      next.moveSync(file(name), { overwrite: true });
    },
    removeItem: (name) => {
      const saved = file(name);
      if (saved.exists) saved.delete();
    },
  };
}
