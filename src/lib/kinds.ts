import type { DocKind, FileKind } from '@/types';

/** How viewer/main.ts should read a file. */
export type ViewerFormat = 'docx' | 'doc' | 'odt' | 'rtf' | 'pptx' | 'ppt' | 'sheet' | 'csv' | 'text' | 'pages';

interface TypeInfo {
  kind: FileKind;
  mime: string;
  format: ViewerFormat;
}

const TYPES: Record<string, TypeInfo> = {
  pdf: { kind: 'pdf', mime: 'application/pdf', format: 'pages' },
  docx: { kind: 'word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', format: 'docx' },
  docm: { kind: 'word', mime: 'application/vnd.ms-word.document.macroenabled.12', format: 'docx' },
  dotx: { kind: 'word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template', format: 'docx' },
  doc: { kind: 'word', mime: 'application/msword', format: 'doc' },
  odt: { kind: 'word', mime: 'application/vnd.oasis.opendocument.text', format: 'odt' },
  rtf: { kind: 'word', mime: 'application/rtf', format: 'rtf' },
  pptx: { kind: 'slides', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', format: 'pptx' },
  ppsx: { kind: 'slides', mime: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow', format: 'pptx' },
  pptm: { kind: 'slides', mime: 'application/vnd.ms-powerpoint.presentation.macroenabled.12', format: 'pptx' },
  ppt: { kind: 'slides', mime: 'application/vnd.ms-powerpoint', format: 'ppt' },
  pps: { kind: 'slides', mime: 'application/vnd.ms-powerpoint', format: 'ppt' },
  xlsx: { kind: 'sheet', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', format: 'sheet' },
  xlsm: { kind: 'sheet', mime: 'application/vnd.ms-excel.sheet.macroenabled.12', format: 'sheet' },
  xls: { kind: 'sheet', mime: 'application/vnd.ms-excel', format: 'sheet' },
  ods: { kind: 'sheet', mime: 'application/vnd.oasis.opendocument.spreadsheet', format: 'sheet' },
  csv: { kind: 'sheet', mime: 'text/csv', format: 'csv' },
  tsv: { kind: 'sheet', mime: 'text/tab-separated-values', format: 'csv' },
  txt: { kind: 'text', mime: 'text/plain', format: 'text' },
  md: { kind: 'text', mime: 'text/markdown', format: 'text' },
  log: { kind: 'text', mime: 'text/plain', format: 'text' },
  json: { kind: 'text', mime: 'application/json', format: 'text' },
  xml: { kind: 'text', mime: 'text/xml', format: 'text' },
};

export function typeOf(ext: string): TypeInfo | undefined {
  return TYPES[ext.toLowerCase()];
}

export function extForMime(mime: string | null | undefined): string | undefined {
  if (!mime) return undefined;
  const wanted = mime.toLowerCase();
  if (wanted === 'text/rtf') return 'rtf';
  if (wanted === 'text/comma-separated-values') return 'csv';
  return Object.keys(TYPES).find((ext) => TYPES[ext].mime === wanted);
}

export const PDF_MIME = TYPES.pdf.mime;
export const OPENABLE_MIMES = [...new Set([...Object.values(TYPES).map((t) => t.mime), 'text/rtf', 'text/comma-separated-values'])];
export const OFFICE_MIMES = [
  ...new Set(Object.values(TYPES).filter((t) => t.kind !== 'pdf' && t.kind !== 'text').map((t) => t.mime)),
];

export const KIND_LABEL: Record<DocKind, string> = {
  scan: 'Scan',
  pdf: 'PDF',
  word: 'Word',
  slides: 'PowerPoint',
  sheet: 'Excel',
  text: 'Text',
};
