import * as XLSX from 'xlsx';

const ROWS_PER_STEP = 300;
const MAX_COLS = 200;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The library reads the colour of a cell but not of its text, so choose one that can be read. */
function isDark(argb: string): boolean {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(argb.slice(-6).slice(i, i + 2), 16));
  return r * 0.3 + g * 0.59 + b * 0.11 < 128;
}

function buildTable(sheet: XLSX.WorkSheet, allRows: boolean): HTMLElement {
  const holder = el('div', 'sheet');
  const ref = sheet['!ref'];
  if (!ref) {
    holder.append(el('p', 'sheet-empty', 'This sheet is empty.'));
    return holder;
  }
  const range = XLSX.utils.decode_range(ref);
  const lastCol = Math.min(range.e.c, range.s.c + MAX_COLS - 1);

  const spans = new Map<string, { rows: number; cols: number }>();
  const covered = new Set<string>();
  for (const m of sheet['!merges'] ?? []) {
    spans.set(`${m.s.r}:${m.s.c}`, { rows: m.e.r - m.s.r + 1, cols: Math.min(m.e.c, lastCol) - m.s.c + 1 });
    if ((m.e.r - m.s.r + 1) * (m.e.c - m.s.c + 1) > 20000) continue;
    for (let r = m.s.r; r <= m.e.r; r++)
      for (let c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) covered.add(`${r}:${c}`);
  }

  const table = el('table');
  const cols = el('colgroup');
  cols.append(el('col', 'corner'));
  const head = el('tr');
  head.append(el('th', 'corner'));
  for (let c = range.s.c; c <= lastCol; c++) {
    const col = el('col');
    const width = sheet['!cols']?.[c]?.wpx;
    // Excel's width is for the text alone; our cells have padding.
    col.style.width = `${Math.min(420, Math.max(44, (width ?? 74) + 16))}px`;
    cols.append(col);
    head.append(el('th', undefined, XLSX.utils.encode_col(c)));
  }
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  table.append(cols, thead, body);
  holder.append(table);

  let next = range.s.r;
  const addRows = (limit: number) => {
    const stop = Math.min(range.e.r, next + limit - 1);
    for (let r = next; r <= stop; r++) {
      if (sheet['!rows']?.[r]?.hidden) continue;
      const tr = el('tr');
      tr.append(el('th', undefined, String(r + 1)));
      for (let c = range.s.c; c <= lastCol; c++) {
        const key = `${r}:${c}`;
        if (covered.has(key)) continue;
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
        const td = el('td', cell?.t === 'n' || cell?.t === 'd' ? 'num' : undefined);
        td.textContent = cell ? (cell.w ?? (cell.v === undefined ? '' : String(cell.v))) : '';
        const fill = (cell as any)?.s?.fgColor?.rgb as string | undefined;
        if (fill) {
          td.style.background = `#${fill.slice(-6)}`;
          td.classList.add(isDark(fill) ? 'filled-dark' : 'filled');
        }
        const span = spans.get(key);
        if (span) {
          td.rowSpan = span.rows;
          td.colSpan = span.cols;
        }
        tr.append(td);
      }
      body.append(tr);
    }
    next = stop + 1;
  };

  if (allRows) {
    addRows(5000);
  } else {
    addRows(ROWS_PER_STEP);
    if (next <= range.e.r) {
      const more = el('div', 'sheet-more', 'Loading more rows…');
      holder.append(more);
      new IntersectionObserver((entries, observer) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        addRows(ROWS_PER_STEP);
        if (next > range.e.r) {
          observer.disconnect();
          more.remove();
        }
      }, { rootMargin: '800px' }).observe(more);
    }
  }
  return holder;
}

export function openCsv(text: string): XLSX.WorkBook {
  // Raw: "007" and "1/2" are text here, not a number and a date.
  return XLSX.read(text, { type: 'string', raw: true });
}

export function openWorkbook(bytes: Uint8Array): XLSX.WorkBook {
  return XLSX.read(bytes, { type: 'array', cellStyles: true, cellDates: false });
}

export function visibleSheets(book: XLSX.WorkBook): string[] {
  const names = book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden);
  return names.length ? names : book.SheetNames;
}

export function renderWorkbook(book: XLSX.WorkBook, root: HTMLElement): void {
  const names = visibleSheets(book);
  const stage = el('div', 'sheet-stage');
  const tabs = el('div', 'sheet-tabs');
  const show = (name: string) => {
    stage.replaceChildren(buildTable(book.Sheets[name], false));
    stage.scrollTo(0, 0);
    for (const tab of tabs.children) tab.classList.toggle('on', (tab as HTMLElement).dataset.name === name);
  };
  for (const name of names) {
    const tab = el('button', undefined, name);
    tab.dataset.name = name;
    tab.addEventListener('click', () => show(name));
    tabs.append(tab);
  }
  root.append(stage);
  if (names.length > 1) root.append(tabs);
  root.classList.toggle('has-tabs', names.length > 1);
  show(names[0]);
}

export function workbookForPrint(book: XLSX.WorkBook): string {
  return visibleSheets(book)
    .map((name) => {
      const part = el('section', 'print-sheet');
      part.append(el('h2', undefined, name), buildTable(book.Sheets[name], true));
      return part.outerHTML;
    })
    .join('');
}

export function workbookText(book: XLSX.WorkBook): string {
  return visibleSheets(book)
    .map((name) => `${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name], { FS: '\t' })}`)
    .join('\n\n');
}
