import { describe, expect, it } from 'vitest';
import type { GridColumn } from '../../../types/grid.types';
import { buildExportTable, exportFileName, toClipboardText, toCsv } from '../exportGrid';
import { highlightOf, profitSummary, ruleColumns } from '../gridInsights';
import type { HighlightRule } from '../gridInsights';
import { columnWidth, defaultLayout, isDefaultLayout, resizeColumn, valueLabel } from '../gridSettings';

interface Row {
  client: string;
  mtm: number | null;
  flag: boolean;
  note: string;
}

const columns: GridColumn<Row>[] = [
  { id: 'client', header: 'Client', kind: 'text', width: 100, getValue: (row) => row.client },
  { id: 'mtm', header: 'MTM', kind: 'ratio', width: 120, tone: 'gain', total: true, getValue: (row) => row.mtm },
  { id: 'flag', header: 'Flag', kind: 'flag', width: 90, getValue: (row) => row.flag },
  { id: 'note', header: 'Note', kind: 'text', width: 90, getValue: (row) => row.note },
];

const rows: Row[] = [
  { client: 'A1', mtm: 1500.5, flag: false, note: 'plain' },
  { client: 'B2', mtm: -70000, flag: true, note: 'has, comma and "quote"' },
  { client: 'C3', mtm: -250.25, flag: false, note: '=SUM(A1:A9)' },
  { client: 'D4', mtm: null, flag: false, note: '' },
];

describe('highlight rules', () => {
  const rules: HighlightRule[] = [
    { columnId: 'mtm', operator: 'lt', value: -50000, color: 'red' },
    { columnId: 'mtm', operator: 'lt', value: 0, color: 'amber' },
    { columnId: 'mtm', operator: 'gte', value: 1000, color: 'green' },
  ];

  it('uses the first rule a row meets', () => {
    expect(rows.map((row) => highlightOf(row, rules, columns))).toEqual(['green', 'red', 'amber', null]);
  });

  it('skips rules on columns that no longer exist and rows without a number', () => {
    expect(highlightOf(rows[1], [{ columnId: 'gone', operator: 'lt', value: 0, color: 'red' }], columns)).toBeNull();
    expect(highlightOf(rows[3], rules, columns)).toBeNull();
  });

  it('offers numeric columns only', () => {
    expect(ruleColumns(columns).map((column) => column.id)).toEqual(['mtm']);
  });
});

describe('summary cards', () => {
  const cards = profitSummary(rows, { column: columns[1], noun: 'clients', labelOf: (row) => row.client });
  const byLabel = Object.fromEntries(cards.map((card) => [card.label, card]));

  it('counts, sums and finds the extremes from the rows', () => {
    expect(byLabel.Clients.value).toBe('4');
    expect(byLabel['Total MTM']).toMatchObject({ value: '-68,749.75', tone: 'negative' });
    expect(byLabel['In profit']).toMatchObject({ value: '1', hint: '2 in loss' });
    expect(byLabel['Biggest loss']).toMatchObject({ value: '-70,000.00', hint: 'B2' });
    expect(byLabel['Biggest gain']).toMatchObject({ value: '1,500.50', hint: 'A1' });
  });

  it('says so when nobody is in loss', () => {
    const onlyGain = profitSummary([rows[0]], { column: columns[1], noun: 'clients', labelOf: (row) => row.client });
    expect(onlyGain.find((card) => card.label === 'Biggest loss')).toMatchObject({ value: '—', hint: 'no clients in loss' });
  });
});

describe('export', () => {
  const table = buildExportTable(columns, rows, new Map([['mtm', -68749.75]]));

  it('keeps numbers as numbers and adds the totals row', () => {
    expect(table.headers).toEqual(['Client', 'MTM', 'Flag', 'Note']);
    expect(table.rows[0]).toEqual(['A1', 1500.5, 'Within limit', 'plain']);
    expect(table.rows[3]).toEqual(['D4', null, 'Within limit', null]);
    expect(table.totals).toEqual(['Total', -68749.75, null, null]);
  });

  it('writes CSV with quoting, and keeps formula-like text as text', () => {
    expect(toCsv(table).split('\r\n')).toEqual([
      'Client,MTM,Flag,Note',
      'A1,1500.5,Within limit,plain',
      'B2,-70000,Violation,"has, comma and ""quote"""',
      "C3,-250.25,Within limit,'=SUM(A1:A9)",
      'D4,,Within limit,',
      'Total,-68749.75,,',
    ]);
  });

  it('has no totals row when the grid has none', () => {
    expect(buildExportTable(columns, rows, new Map()).totals).toBeNull();
  });

  it('makes clipboard text with tabs', () => {
    expect(toClipboardText(['A1', 1500.5, null, 'two\tparts'])).toBe('A1\t1500.5\t\ttwo parts');
  });

  it('names the file after the grid and the time', () => {
    expect(exportFileName('main-report', 'csv', new Date(2026, 11, 25, 9, 5))).toBe('hawkeye-main-report-20261225-0905.csv');
  });
});

describe('column widths', () => {
  it('uses the default until the user resizes, and clamps the size', () => {
    const base = defaultLayout(2);
    expect(columnWidth(columns[1], base)).toBe(120);
    const wide = resizeColumn(base, 'mtm', 201.6);
    expect(columnWidth(columns[1], wide)).toBe(202);
    expect(columnWidth(columns[1], resizeColumn(base, 'mtm', 5))).toBe(56);
    expect(columnWidth(columns[1], resizeColumn(base, 'mtm', 5000))).toBe(640);
    expect(isDefaultLayout(wide, 2)).toBe(false);
    expect(isDefaultLayout(resizeColumn(wide, 'mtm', null), 2)).toBe(true);
  });
});

describe('flag columns', () => {
  it('are filtered and grouped by their label', () => {
    expect(rows.map((row) => valueLabel(columns[2], row))).toEqual(['Within limit', 'Violation', 'Within limit', 'Within limit']);
  });
});
