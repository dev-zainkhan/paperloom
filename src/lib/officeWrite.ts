/**
 * Writes Word, PowerPoint and Excel files. Only the parts Office requires, zipped by hand,
 * so no heavy library has to ship in the app. No React Native imports (see pdfEdit.ts).
 */
import { strToU8, zipSync, type Zippable } from 'fflate';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG = 'http://schemas.openxmlformats.org/package/2006';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NS_S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const EMU = 12700; // per point

const esc = (s: string) =>
  s
    // Control characters are not allowed in XML at all.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const rels = (items: { id: string; type: string; target: string }[]) =>
  `${XML}<Relationships xmlns="${NS_PKG}/relationships">${items
    .map((r) => `<Relationship Id="${r.id}" Type="${r.type.startsWith('http') ? r.type : `${NS_REL}/${r.type}`}" Target="${r.target}"/>`)
    .join('')}</Relationships>`;

const contentTypes = (overrides: [string, string][]) =>
  `${XML}<Types xmlns="${NS_PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>${overrides
    .map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`)
    .join('')}</Types>`;

const coreProps = (title: string) => {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return `${XML}<cp:coreProperties xmlns:cp="${NS_PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>Paperloom</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`;
};

const rootRels = (main: string) =>
  rels([
    { id: 'rId1', type: 'officeDocument', target: main },
    { id: 'rId2', type: `${NS_PKG}/relationships/metadata/core-properties`, target: 'docProps/core.xml' },
  ]);

function zip(files: Record<string, string | Uint8Array>): Uint8Array {
  const input: Zippable = {};
  for (const [name, data] of Object.entries(files)) {
    // JPEGs don't get smaller; storing them keeps big exports fast.
    input[name] = typeof data === 'string' ? strToU8(data) : [data, { level: 0 }];
  }
  return zipSync(input);
}

export interface WordParagraph {
  text: string;
  heading?: 1 | 2;
}

export type WordPage =
  | { paragraphs: WordParagraph[] }
  | { jpeg: Uint8Array; width: number; height: number };

const drawing = (rid: string, id: number, cx: number, cy: number) =>
  `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Page ${id}"/><a:graphic xmlns:a="${NS_A}"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Page ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;

/** An editable Word document: recognized text as paragraphs, one source page per page. */
export function buildDocx(pages: WordPage[], title: string): Uint8Array {
  const files: Record<string, string | Uint8Array> = {};
  const docRels = [{ id: 'rIdStyles', type: 'styles', target: 'styles.xml' }];
  const body: string[] = [];

  pages.forEach((page, i) => {
    const pageBreak = i > 0 ? '<w:pageBreakBefore/>' : '';
    if ('jpeg' in page) {
      const rid = `rId${i + 1}`;
      files[`word/media/page${i + 1}.jpeg`] = page.jpeg;
      docRels.push({ id: rid, type: 'image', target: `media/page${i + 1}.jpeg` });
      // Fit inside A4 with 2 cm margins.
      const k = Math.min(481 / page.width, 700 / page.height);
      body.push(
        `<w:p><w:pPr>${pageBreak}</w:pPr><w:r>${drawing(rid, i + 1, Math.round(page.width * k * EMU), Math.round(page.height * k * EMU))}</w:r></w:p>`,
      );
      return;
    }
    const paragraphs = page.paragraphs.length ? page.paragraphs : [{ text: '' }];
    paragraphs.forEach((p, n) => {
      const style = 'heading' in p && p.heading ? `<w:pStyle w:val="Heading${p.heading}"/>` : '';
      const runs = p.text
        .split('\n')
        .map((line) => line.split('\t').map((cell) => `<w:t xml:space="preserve">${esc(cell)}</w:t>`).join('<w:tab/>'))
        .join('<w:br/>');
      body.push(`<w:p><w:pPr>${style}${n === 0 ? pageBreak : ''}</w:pPr><w:r>${runs}</w:r></w:p>`);
    });
  });

  const heading = (n: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;

  Object.assign(files, {
    '[Content_Types].xml': contentTypes([
      ['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
      ['/word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
      ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
    ]),
    '_rels/.rels': rootRels('word/document.xml'),
    'docProps/core.xml': coreProps(title),
    'word/_rels/document.xml.rels': rels(docRels),
    'word/styles.xml': `${XML}<w:styles xmlns:w="${NS_W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="269" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading(1, 34)}${heading(2, 27)}</w:styles>`,
    'word/document.xml': `${XML}<w:document xmlns:w="${NS_W}" xmlns:r="${NS_REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
  return zip(files);
}

const EMPTY_TREE =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const THEME = (() => {
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = `<a:ln w="9525">${solid}</a:ln>`;
  const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  const color = (name: string, hex: string) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`;
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  return `${XML}<a:theme xmlns:a="${NS_A}" name="Paperloom"><a:themeElements><a:clrScheme name="Paperloom">${[
    ['dk1', '15171C'], ['lt1', 'FFFFFF'], ['dk2', '3A3F4A'], ['lt2', 'F3F4F7'], ['accent1', 'FFC531'], ['accent2', '2563D9'],
    ['accent3', 'E5383B'], ['accent4', '178A50'], ['accent5', 'DD5B1E'], ['accent6', '5D6470'], ['hlink', '2563D9'], ['folHlink', '5D6470'],
  ].map(([n, h]) => color(n, h)).join('')}</a:clrScheme><a:fontScheme name="Paperloom"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Paperloom"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
})();

export interface SlideImage {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** Recognized text, saved as the alt text of the picture. */
  text?: string;
}

/** A PowerPoint file with one picture per slide, slides shaped like the first page. */
export function buildPptx(slides: SlideImage[], title: string): Uint8Array {
  if (!slides.length) throw new Error('There are no pages to export.');
  const ratio = slides[0].height / slides[0].width;
  const slideW = ratio > 1 ? Math.round((720 * EMU) / ratio) : 960 * EMU;
  const slideH = ratio > 1 ? 720 * EMU : Math.round(960 * EMU * ratio);
  const xmlns = `xmlns:a="${NS_A}" xmlns:r="${NS_REL}" xmlns:p="${NS_P}"`;
  const files: Record<string, string | Uint8Array> = {};
  const type = (name: string) => `application/vnd.openxmlformats-officedocument.presentationml.${name}+xml`;
  const overrides: [string, string][] = [
    ['/ppt/presentation.xml', type('presentation.main')],
    ['/ppt/slideMasters/slideMaster1.xml', type('slideMaster')],
    ['/ppt/slideLayouts/slideLayout1.xml', type('slideLayout')],
    ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
  ];

  slides.forEach((slide, i) => {
    const n = i + 1;
    const k = Math.min(slideW / slide.width, slideH / slide.height);
    const w = Math.round(slide.width * k);
    const h = Math.round(slide.height * k);
    const alt = slide.text ? ` descr="${esc(slide.text.slice(0, 2000))}"` : '';
    overrides.push([`/ppt/slides/slide${n}.xml`, type('slide')]);
    files[`ppt/media/image${n}.jpeg`] = slide.jpeg;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = rels([
      { id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', type: 'image', target: `../media/image${n}.jpeg` },
    ]);
    files[`ppt/slides/slide${n}.xml`] = `${XML}<p:sld ${xmlns}><p:cSld><p:spTree>${EMPTY_TREE}<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${n}"${alt}/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${Math.round((slideW - w) / 2)}" y="${Math.round((slideH - h) / 2)}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  });

  Object.assign(files, {
    '[Content_Types].xml': contentTypes(overrides),
    '_rels/.rels': rootRels('ppt/presentation.xml'),
    'docProps/core.xml': coreProps(title),
    'ppt/_rels/presentation.xml.rels': rels([
      { id: 'rId1', type: 'slideMaster', target: 'slideMasters/slideMaster1.xml' },
      ...slides.map((_, i) => ({ id: `rId${i + 2}`, type: 'slide', target: `slides/slide${i + 1}.xml` })),
      { id: `rId${slides.length + 2}`, type: 'theme', target: 'theme/theme1.xml' },
    ]),
    'ppt/presentation.xml': `${XML}<p:presentation ${xmlns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
      .join('')}</p:sldIdLst><p:sldSz cx="${slideW}" cy="${slideH}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/theme/theme1.xml': THEME,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([
      { id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', type: 'theme', target: '../theme/theme1.xml' },
    ]),
    'ppt/slideMasters/slideMaster1.xml': `${XML}<p:sldMaster ${xmlns}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([{ id: 'rId1', type: 'slideMaster', target: '../slideMasters/slideMaster1.xml' }]),
    'ppt/slideLayouts/slideLayout1.xml': `${XML}<p:sldLayout ${xmlns} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  });
  return zip(files);
}

export interface SheetPage {
  name: string;
  rows: string[][];
}

/** Prefixes that make a number an amount of money. */
const MONEY = /^(\$|€|£|¥|₹|₨|Rs\.?|PKR|USD|EUR|GBP|AED|SAR|INR)\s?(?=[\d(-])/i;

/**
 * Reads a cell as a number, with the Excel format that shows it as printed. Null for
 * everything that only looks like one: phone numbers, codes with leading zeros, dates.
 */
export function readNumber(text: string): { value: number; format: string } | null {
  let s = text.trim();
  const money = MONEY.exec(s)?.[0] ?? '';
  s = s.slice(money.length);
  const percent = /\d\s?%$/.test(s);
  if (percent) s = s.replace(/\s?%$/, '');
  // "(1,250.00)" is a negative amount, but "(1)" is a list number.
  const brackets = /^\((.*[.,].*)\)$/.exec(s);
  if (brackets) s = brackets[1];
  const minus = /^[-\u2212]\s?/.exec(s)?.[0] ?? '';
  s = s.slice(minus.length);

  let grouped = false;
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
    // 1.234,56 as written in much of Europe
    grouped = true;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s)) {
    // 1,234,567.89 and 12,34,567.89
    grouped = true;
    s = s.replace(/,/g, '');
  }
  if (!/^(0|[1-9]\d*)(\.\d+)?$/.test(s)) return null;
  // Excel would show longer numbers as 1.2E+12, and drops digits after the fifteenth.
  if (s.split('.')[0].length > 11 || s.replace('.', '').length > 15) return null;

  const decimals = s.split('.')[1]?.length ?? 0;
  const value = (minus || brackets ? -1 : 1) * (percent ? Number((Number(s) / 100).toPrecision(15)) : Number(s));
  const digits = `${grouped ? '#,##0' : '0'}${decimals ? `.${'0'.repeat(decimals)}` : ''}`;
  const plain = !grouped && !decimals && !percent && !money;
  return { value, format: plain ? 'General' : `${money ? `"${money}"` : ''}${digits}${percent ? '%' : ''}` };
}

/** 0 is A, 26 is AA. */
const columnName = (n: number): string => (n >= 26 ? columnName(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));

/** An Excel file with one sheet per page. Numbers are real numbers, so they can be added up. */
export function buildXlsx(pages: SheetPage[], title: string): Uint8Array {
  if (!pages.length) throw new Error('There are no pages to export.');
  const formats: string[] = ['General'];
  const files: Record<string, string | Uint8Array> = {};
  const type = (name: string) => `application/vnd.openxmlformats-officedocument.spreadsheetml.${name}+xml`;

  pages.forEach((page, i) => {
    const widths: number[] = [];
    const hasTable = page.rows.some((row) => row.filter(Boolean).length > 1);
    const rows = page.rows.map((row, r) => {
      const cells = row.map((text, col) => {
        if (!text) return '';
        // Above a table, a line on its own may run over the empty cells next to it.
        if (!hasTable || row.filter(Boolean).length > 1) widths[col] = Math.max(widths[col] ?? 0, text.length);
        const ref = `${columnName(col)}${r + 1}`;
        const number = readNumber(text);
        if (!number) return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(text.slice(0, 32000))}</t></is></c>`;
        let style = formats.indexOf(number.format);
        if (style < 0) style = formats.push(number.format) - 1;
        return `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${number.value}</v></c>`;
      });
      return `<row r="${r + 1}">${cells.join('')}</row>`;
    });
    const cols = Array.from(widths, (w = 0, c) => `<col min="${c + 1}" max="${c + 1}" width="${Math.min(hasTable ? 60 : 100, Math.max(9, w + 2))}" customWidth="1"/>`).join('');
    files[`xl/worksheets/sheet${i + 1}.xml`] = `${XML}<worksheet xmlns="${NS_S}">${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rows.join('')}</sheetData></worksheet>`;
  });

  const custom = formats.slice(1);
  // Excel allows 31 characters and not these signs in a sheet name.
  const sheetName = (name: string, i: number) => esc(name.replace(/[\\/?*:[\]]/g, ' ').trim().slice(0, 31).trim() || `Page ${i + 1}`);
  Object.assign(files, {
    '[Content_Types].xml': contentTypes([
      ['/xl/workbook.xml', type('sheet.main')],
      ['/xl/styles.xml', type('styles')],
      ...pages.map((_, i): [string, string] => [`/xl/worksheets/sheet${i + 1}.xml`, type('worksheet')]),
      ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
    ]),
    '_rels/.rels': rootRels('xl/workbook.xml'),
    'docProps/core.xml': coreProps(title),
    'xl/_rels/workbook.xml.rels': rels([
      ...pages.map((_, i) => ({ id: `rId${i + 1}`, type: 'worksheet', target: `worksheets/sheet${i + 1}.xml` })),
      { id: `rId${pages.length + 1}`, type: 'styles', target: 'styles.xml' },
    ]),
    'xl/workbook.xml': `${XML}<workbook xmlns="${NS_S}" xmlns:r="${NS_REL}"><sheets>${pages
      .map((p, i) => `<sheet name="${sheetName(p.name, i)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('')}</sheets></workbook>`,
    'xl/styles.xml': `${XML}<styleSheet xmlns="${NS_S}">${
      custom.length ? `<numFmts count="${custom.length}">${custom.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : ''
    }<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${formats.length}">${formats
      .map((_, i) => `<xf numFmtId="${i ? 163 + i : 0}" fontId="0" fillId="0" borderId="0" xfId="0"${i ? ' applyNumberFormat="1"' : ''}/>`)
      .join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  });
  return zip(files);
}
