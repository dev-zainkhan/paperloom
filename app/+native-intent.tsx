import { setIncomingLink } from '@/features/incomingLink';

/** Sends files that other apps hand us ("Open with", "Share") to the incoming screen. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (/^(content|file):/i.test(path)) {
    setIncomingLink(path);
    return `/incoming?open=${Date.now()}`;
  }
  if (path.includes('expo-sharing')) return `/incoming?shared=${Date.now()}`;
  return path;
}
