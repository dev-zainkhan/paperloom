import { requireOptionalNativeModule } from 'expo-modules-core';

export type PageLook = 'original' | 'clean' | 'vivid' | 'gray' | 'bw';

export interface ImageFile {
  uri: string;
  width: number;
  height: number;
}

export interface EnhanceOptions {
  source: string;
  target: string;
  /** x0,y0 .. x3,y3: top-left, then clockwise, normalized 0..1. */
  quad?: number[];
  /** Clockwise degrees: 0, 90, 180 or 270. */
  rotation?: number;
  look?: PageLook;
  brightness?: number;
  contrast?: number;
  maxEdge?: number;
  quality?: number;
  /** Set for pictures taken out of a PDF, where the camera's rotation tag has no effect. */
  ignoreOrientation?: boolean;
}

export interface TextLine {
  text: string;
  /** Box normalized to 0..1 of the image. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextBlock {
  text: string;
  lines: TextLine[];
}

export interface ImportedFile {
  uri: string;
  name: string;
  mime: string | null;
  size: number;
}

interface DocKitNative {
  scan(options: { outputDir: string; pageLimit?: number }): Promise<string[]>;
  enhance(options: EnhanceOptions): Promise<ImageFile>;
  /** Corners like `EnhanceOptions.quad`, or null when the photo shows no clear page. */
  findPage(uri: string): Promise<number[] | null>;
  recognizeText(uri: string): Promise<TextBlock[]>;
  pdfPageSizes(uri: string): Promise<[number, number][]>;
  renderPdfPage(uri: string, index: number, width: number, target: string, quality: number): Promise<ImageFile>;
  importUri(uri: string, targetDir: string): Promise<ImportedFile>;
  /** False on Android 9 and older, where the user has to pick a folder instead. */
  saveToDevice(uri: string, name: string, mime: string): Promise<boolean>;
  copyToContentUri(uri: string, target: string): Promise<void>;
  openInOtherApp(contentUri: string, mime: string): Promise<void>;
  /** Puts files into one zip: name inside it -> file. */
  pack(files: Record<string, string>, target: string): Promise<void>;
  /** Only unpacks the names a backup uses, see Archive.kt. */
  unpack(source: string, targetDir: string): Promise<void>;
}

const native = requireOptionalNativeModule<DocKitNative>('DocKit');

/** The native engine: scanner, page clean-up, text recognition and PDF rendering. */
export function docKit(): DocKitNative {
  if (!native) throw new Error('This needs the installed Android app. Rebuild it with: npm run dev:rebuild');
  return native;
}

export function errorCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null ? (err as { code?: string }).code : undefined;
}
