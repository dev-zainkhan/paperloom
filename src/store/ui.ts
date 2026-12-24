import { Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { create } from 'zustand';

interface Busy {
  label: string;
  /** 0..1, or undefined while the length is unknown. */
  progress?: number;
}

interface Toast {
  id: number;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface UiStore {
  busy: Busy | null;
  toast: Toast | null;
}

export const useUi = create<UiStore>()(() => ({ busy: null, toast: null }));

let toastId = 0;
export function showToast(text: string, action?: { label: string; onPress: () => void }) {
  useUi.setState({ toast: { id: ++toastId, text, actionLabel: action?.label, onAction: action?.onPress } });
}

export function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  // Expo prefixes native errors with "Call to function 'X' has been rejected. → Caused by: ...".
  return message.split(/→ Caused by:\s*/).pop()!.replace(/^[\w.]+Exception:\s*/, '').trim();
}

export type Report = (progress: number, label?: string) => void;

/**
 * Runs a longer job behind a progress panel and shows any error. Returns undefined when
 * it failed, so callers only handle the good case.
 */
export async function runTask<T>(label: string, job: (report: Report) => Promise<T>, failTitle = "That didn't work"): Promise<T | undefined> {
  if (useUi.getState().busy) return undefined;
  useUi.setState({ busy: { label } });
  // Let the panel appear before heavy work blocks the JavaScript thread.
  await new Promise((r) => setTimeout(r, 60));
  try {
    const result = await job((progress, next) => useUi.setState((s) => ({ busy: { label: next ?? s.busy?.label ?? label, progress } })));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    return result;
  } catch (err) {
    useUi.setState({ busy: null });
    Alert.alert(failTitle, errorText(err));
    return undefined;
  } finally {
    useUi.setState({ busy: null });
  }
}
