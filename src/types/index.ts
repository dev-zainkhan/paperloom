import type { PageLook, TextBlock, TextLine } from '../../modules/doc-kit';

export type { PageLook, TextBlock, TextLine };

export type Rotation = 0 | 90 | 180 | 270;

export interface Point {
  x: number;
  y: number;
}

/** Page corners, normalized 0..1: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

/** Everything the page editor can change. The untouched photo is kept, so all of it can be undone. */
export interface PageEdits {
  look: PageLook;
  rotation: Rotation;
  /** Missing means the whole image. */
  quad?: Quad;
  /** -1..1, 0 is neutral. */
  brightness: number;
  contrast: number;
}

export interface Page extends PageEdits {
  id: string;
  /** The finished image. What the app shows and exports. */
  uri: string;
  width: number;
  height: number;
  /** The photo as captured. */
  sourceUri: string;
  createdAt: number;
  /** Set once text recognition has run; the text itself is in a file next to the page. */
  textAt?: number;
}

interface DocBase {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  openedAt?: number;
  starred?: boolean;
}

/** Pages captured with the camera or imported from photos. */
export interface ScanDoc extends DocBase {
  kind: 'scan';
  pages: Page[];
  /** ID cards: front and back go on one sheet of paper, in real size. */
  layout?: 'card';
}

export type FileKind = 'pdf' | 'word' | 'slides' | 'sheet' | 'text';

/** A file copied into the app's library. */
export interface FileDoc extends DocBase {
  kind: FileKind;
  uri: string;
  /** Lower case, without the dot. */
  ext: string;
  size: number;
  pageCount?: number;
  coverUri?: string;
  /** PDFs that need a password to open. */
  locked?: boolean;
}

export type Doc = ScanDoc | FileDoc;
export type DocKind = Doc['kind'];
