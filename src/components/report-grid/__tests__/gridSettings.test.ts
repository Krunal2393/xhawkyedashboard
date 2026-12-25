import { describe, expect, it } from 'vitest';
import type { GridColumn } from '../../../types/grid.types';
import {
  BLANK_LABEL,
  defaultLayout,
  groupColumnsFor,
  groupRows,
  moveColumn,
  moveColumnTo,
  orderColumns,
  toggleColumn,
  upsertView,
  visibleColumns,
} from '../gridSettings';
import type { SavedView } from '../gridSettings';

interface Row {
  branch: string | null;
  client: string;
  mtm: number;
  qty: number;
}

const columns: GridColumn<Row>[] = [
  { id: 'client', header: 'Client', kind: 'text', width: 100, getValue: (row) => row.client },
  { id: 'branch', header: 'Branch', kind: 'text', width: 100, getValue: (row) => row.branch },
  { id: 'mtm', header: 'MTM', kind: 'ratio', width: 100, tone: 'gain', total: true, getValue: (row) => row.mtm },
  { id: 'qty', header: 'Qty', kind: 'quantity', width: 100, getValue: (row) => row.qty },
];

const rows: Row[] = [
  { branch: 'AHM', client: 'A1', mtm: 0.1, qty: 10 },
  { branch: 'AHM', client: 'A2', mtm: 0.2, qty: 20 },
  { branch: 'SRT', client: 'S1', mtm: -50.25, qty: 5 },
  { branch: null, client: 'X1', mtm: 7, qty: 1 },
];

const ids = (list: readonly GridColumn<Row>[]) => list.map((column) => column.id);

describe('column layout', () => {
  it('keeps the default order when nothing is saved', () => {
    expect(ids(visibleColumns(columns, defaultLayout(0)))).toEqual(['client', 'branch', 'mtm', 'qty']);
  });

  it('applies a saved order, ignores unknown ids and appends new columns', () => {
    const layout = { order: ['mtm', 'gone', 'client'], hidden: [], frozen: 0 };
    expect(ids(orderColumns(columns, layout))).toEqual(['mtm', 'client', 'branch', 'qty']);
  });

  it('hides and shows a column', () => {
    const hidden = toggleColumn(defaultLayout(0), 'branch');
    expect(ids(visibleColumns(columns, hidden))).toEqual(['client', 'mtm', 'qty']);
    expect(ids(visibleColumns(columns, toggleColumn(hidden, 'branch')))).toEqual(['client', 'branch', 'mtm', 'qty']);
  });

  it('never returns an empty table', () => {
    const layout = { order: [], hidden: ['client', 'branch', 'mtm', 'qty'], frozen: 0 };
    expect(ids(visibleColumns(columns, layout))).toEqual(['client']);
  });

  it('moves a column and stops at the edges', () => {
    const moved = moveColumn(columns, defaultLayout(2), 'mtm', -1);
    expect(moved.order).toEqual(['client', 'mtm', 'branch', 'qty']);
    expect(moved.frozen).toBe(2);
    const untouched = defaultLayout(0);
    expect(moveColumn(columns, untouched, 'client', -1)).toBe(untouched);
    expect(moveColumn(columns, untouched, 'qty', 1)).toBe(untouched);
  });
});

describe('drag and drop', () => {
  it('puts the dragged column at the place of the target, both directions', () => {
    expect(moveColumnTo(columns, defaultLayout(0), 'qty', 'client').order).toEqual(['qty', 'client', 'branch', 'mtm']);
    expect(moveColumnTo(columns, defaultLayout(0), 'client', 'mtm').order).toEqual(['branch', 'mtm', 'client', 'qty']);
  });

  it('ignores a drop on itself or on an unknown column', () => {
    const layout = defaultLayout(0);
    expect(moveColumnTo(columns, layout, 'mtm', 'mtm')).toBe(layout);
    expect(moveColumnTo(columns, layout, 'mtm', 'nope')).toBe(layout);
  });
});

describe('saved views', () => {
  const view = (name: string, search: string): SavedView => ({ name, search, valueFilters: {}, columnFilters: {}, sort: null, groupBy: '' });

  it('adds a view and replaces one with the same name', () => {
    const first = upsertView([], view('Big clients', 'a'));
    const second = upsertView(first, view('Other', 'b'));
    const replaced = upsertView(second, view(' big CLIENTS ', 'c'));
    expect(replaced.map((entry) => [entry.name, entry.search])).toEqual([
      ['Other', 'b'],
      ['big CLIENTS', 'c'],
    ]);
  });
});

describe('grouping', () => {
  const groups = groupRows(rows, columns[1], columns);

  it('makes one group per value, in first-seen order, with blanks together', () => {
    expect(groups.map((group) => [group.key, group.rows.length])).toEqual([
      ['AHM', 2],
      ['SRT', 1],
      [BLANK_LABEL, 1],
    ]);
  });

  it('sums only the total columns, without float drift', () => {
    expect(groups[0].totals).toEqual({ mtm: 0.3 });
    expect(groups[1].totals).toEqual({ mtm: -50.25 });
  });

  it('group totals add up to the grand total', () => {
    const grand = rows.reduce((sum, row) => sum + row.mtm * 100, 0) / 100;
    const fromGroups = groups.reduce((sum, group) => sum + group.totals.mtm * 100, 0) / 100;
    expect(fromGroups).toBeCloseTo(grand, 10);
  });

  it('builds the grouped table columns: group value, count, then summed columns', () => {
    const groupColumns = groupColumnsFor(columns[1], columns, 'clients');
    expect(groupColumns.map((column) => column.header)).toEqual(['Branch', 'Clients', 'MTM']);
    expect(groupColumns.map((column) => column.getValue(groups[0]))).toEqual(['AHM', 2, 0.3]);
    expect(groupColumns[2].tone).toBe('gain');
  });
});
