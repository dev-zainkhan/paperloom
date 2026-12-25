import type { ComponentType, Ref } from 'react';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';

/** What the camera sees: no page, too dark, a page to hold still on, or one already taken. */
export type CameraHint = 'search' | 'dark' | 'hold' | 'next';

export interface PageCameraHandle {
  takePhoto(): Promise<void>;
}

export interface PageCameraProps extends ViewProps {
  ref?: Ref<PageCameraHandle>;
  /** Folder (file://) for the photos. */
  outputDir: string;
  /** Take the photo as soon as the page is held still. */
  auto: boolean;
  torch: boolean;
  /** `missed`: an automatic photo showed no page and was thrown away. */
  onState?: (event: NativeSyntheticEvent<{ ready?: boolean; torch?: boolean; hint?: CameraHint; missed?: boolean }>) => void;
  onShutter?: () => void;
  /** `quad`: where the page was in the live picture, like `EnhanceOptions.quad`. */
  onPhoto?: (event: NativeSyntheticEvent<{ uri: string; quad?: number[] }>) => void;
  onProblem?: (event: NativeSyntheticEvent<{ message: string }>) => void;
}

/** Live camera with an outline around the page. */
export const PageCamera: ComponentType<PageCameraProps> = requireNativeViewManager('DocKit');
