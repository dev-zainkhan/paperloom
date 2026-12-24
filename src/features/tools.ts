import type { IconName } from '@/components/ui';
import { KIND_COLOR } from '@/theme';
import type { DocKind } from '@/types';

export type ToolId =
  | 'merge' | 'split' | 'organize' | 'compress' | 'numbers' | 'watermark'
  | 'sign' | 'lock' | 'unlock'
  | 'id-card' | 'to-pdf' | 'to-images' | 'to-word' | 'to-excel';

export interface Tool {
  id: ToolId;
  title: string;
  /** What you get, in a few words. */
  detail: string;
  icon: IconName;
  color: string;
  /** Library documents this tool can start from. */
  accepts: DocKind[];
  multiple?: boolean;
}

const PDF_LIKE: DocKind[] = ['pdf', 'scan'];

export const TOOLS: Record<ToolId, Tool> = {
  merge: { id: 'merge', title: 'Merge', detail: 'Several files into one PDF', icon: 'git-merge', color: KIND_COLOR.pdf, accepts: PDF_LIKE, multiple: true },
  split: { id: 'split', title: 'Split', detail: 'Take out pages or cut into parts', icon: 'cut', color: KIND_COLOR.pdf, accepts: PDF_LIKE },
  organize: { id: 'organize', title: 'Organise pages', detail: 'Reorder, rotate or delete', icon: 'grid', color: KIND_COLOR.pdf, accepts: ['pdf'] },
  compress: { id: 'compress', title: 'Compress', detail: 'Smaller file, text stays sharp', icon: 'contract', color: KIND_COLOR.pdf, accepts: PDF_LIKE },
  numbers: { id: 'numbers', title: 'Page numbers', detail: 'At the bottom of every page', icon: 'list', color: KIND_COLOR.pdf, accepts: PDF_LIKE },
  watermark: { id: 'watermark', title: 'Watermark', detail: 'Your own text across each page', icon: 'text', color: KIND_COLOR.pdf, accepts: PDF_LIKE },
  sign: { id: 'sign', title: 'Sign', detail: 'Draw your signature and place it', icon: 'pencil', color: KIND_COLOR.text, accepts: PDF_LIKE },
  lock: { id: 'lock', title: 'Add password', detail: 'Only people who know it can open', icon: 'lock-closed', color: KIND_COLOR.text, accepts: PDF_LIKE },
  unlock: { id: 'unlock', title: 'Remove password', detail: 'When you know the password', icon: 'lock-open', color: KIND_COLOR.text, accepts: ['pdf'] },
  // Starts with the camera, not with a document.
  'id-card': { id: 'id-card', title: 'ID card', detail: 'Front and back on one page', icon: 'card', color: KIND_COLOR.image, accepts: [] },
  'to-pdf': { id: 'to-pdf', title: 'Office to PDF', detail: 'Word, PowerPoint or Excel', icon: 'document-text', color: KIND_COLOR.word, accepts: ['word', 'slides', 'sheet', 'text'] },
  'to-word': { id: 'to-word', title: 'PDF to Word', detail: 'Editable text from any PDF or scan', icon: 'create', color: KIND_COLOR.word, accepts: PDF_LIKE },
  'to-excel': { id: 'to-excel', title: 'PDF to Excel', detail: 'Tables from any PDF or scan', icon: 'calculator', color: KIND_COLOR.sheet, accepts: PDF_LIKE },
  'to-images': { id: 'to-images', title: 'PDF to pictures', detail: 'Every page as a JPG', icon: 'images', color: KIND_COLOR.image, accepts: PDF_LIKE },
};

export const TOOL_GROUPS: { title: string; tools: ToolId[] }[] = [
  { title: 'Work on a PDF', tools: ['merge', 'split', 'organize', 'compress', 'numbers', 'watermark'] },
  { title: 'Sign and protect', tools: ['sign', 'lock', 'unlock'] },
  { title: 'Scan and convert', tools: ['id-card', 'to-pdf', 'to-word', 'to-excel', 'to-images'] },
];
