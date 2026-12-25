import { router } from 'expo-router';
import type { Page } from '@/types';
import type { CaptureOptions } from './capture';

export interface CameraSession {
  options: CaptureOptions;
  resolve: (pages: Page[]) => void;
}

/** Who asked for pages, while app/camera.tsx is open. */
let session: CameraSession | null = null;

export const cameraSession = () => session;

/** Opens our camera screen. Empty when the user backs out. */
export function openCamera(options: CaptureOptions): Promise<Page[]> {
  if (session) return Promise.resolve([]);
  return new Promise((resolve) => {
    session = { options, resolve };
    router.push('/camera');
  });
}

/** Leaves the camera screen and hands over the pages. */
export function closeCamera(pages: Page[]) {
  const asked = session;
  session = null;
  router.back();
  asked?.resolve(pages);
}

/** For when the screen disappears in any other way. */
export function forgetCamera(mine: CameraSession | null) {
  if (!mine || session !== mine) return;
  session = null;
  mine.resolve([]);
}
