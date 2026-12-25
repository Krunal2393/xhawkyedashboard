/**
 * Export of what a grid shows: the rows that pass the filters, in the sort
 * order on screen, with the visible columns. Numbers are written as numbers
 * (not as formatted text) so Excel can add and sort them.
 */
import type { CellValue, ColumnKind, GridColumn } from '../../types/grid.types';
import { FLAG_LABELS } from './gridSettings';

export type ExportCell = string | number | null;

export interface ExportTable {
  headers: string[];
  kinds: ColumnKind[];
  rows: ExportCell[][];
  /** Totals row (label in the first cell), when the grid has one. */
  totals: ExportCell[] | null;
}

function exportValue(kind: ColumnKind, value: CellValue): ExportCell {
  if (kind === 'flag') return value === true ? FLAG_LABELS.on : FLAG_LABELS.off;
  if (value === null || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return value;
}

/** The value of one cell as it is exported or copied: the number itself, not its formatted text. */
export function exportCell<Row>(column: GridColumn<Row>, row: Row): ExportCell {
  return exportValue(column.kind, column.getValue(row));
}

/** Copies text; falls back to the old selection trick where the clipboard API is not allowed. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }
}

export function buildExportTable<Row>(
  columns: readonly GridColumn<Row>[],
  rows: readonly Row[],
  totals: ReadonlyMap<string, number>,
): ExportTable {
  const table: ExportTable = {
    headers: columns.map((column) => column.header),
    kinds: columns.map((column) => column.kind),
    rows: rows.map((row) => columns.map((column) => exportValue(column.kind, column.getValue(row)))),
    totals: null,
  };
  if (totals.size > 0 && rows.length > 0) {
    table.totals = columns.map((column, index) => totals.get(column.id) ?? (index === 0 ? 'Total' : null));
  }
  return table;
}

/** A text cell that starts like a formula would be run by Excel; a leading quote keeps it text. */
function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: ExportCell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const text = safeText(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(table: ExportTable): string {
  const lines = [table.headers, ...table.rows, ...(table.totals ? [table.totals] : [])];
  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n');
}

/** Tab-separated text for the clipboard (pastes into Excel as cells). */
export function toClipboardText(cells: readonly ExportCell[]): string {
  return cells.map((cell) => (cell === null ? '' : String(cell).replace(/[\t\r\n]+/g, ' '))).join('\t');
}

export function exportFileName(gridId: string, extension: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `hawkeye-${gridId}-${stamp}.${extension}`;
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(table: ExportTable, fileName: string) {
  // The BOM makes Excel read the file as UTF-8.
  download(new Blob(['\uFEFF', toCsv(table)], { type: 'text/csv;charset=utf-8' }), fileName);
}

const NUMBER_FORMATS: Partial<Record<ColumnKind, string>> = {
  quantity: '#,##0.##',
  price: '#,##0.00##',
  ratio: '#,##0.00',
  currency: '#,##0.00',
};

/** Writes a real .xlsx file. The Excel library is loaded only when this is first used. */
export async function downloadXlsx(table: ExportTable, fileName: string, sheetName: string) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });

  sheet.addRow(table.headers).font = { bold: true };
  for (const row of table.rows) sheet.addRow(row.map((cell) => (typeof cell === 'string' ? safeText(cell) : cell)));
  if (table.totals) sheet.addRow(table.totals).font = { bold: true };

  table.kinds.forEach((kind, index) => {
    const column = sheet.getColumn(index + 1);
    column.width = Math.min(40, Math.max(10, table.headers[index].length + 4));
    const format = NUMBER_FORMATS[kind];
    if (format) column.numFmt = format;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  download(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
}
