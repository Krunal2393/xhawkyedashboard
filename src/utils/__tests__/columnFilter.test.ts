import { describe, expect, it } from 'vitest';
import type { GridColumn } from '../../types/grid.types';
import {
  applyColumnFilters,
  countActiveFilters,
  describeFilter,
  isConditionComplete,
  isFilterActive,
  matchesColumnFilter,
  matchesCondition,
  parseFilterNumber,
} from '../columnFilter';
import type { ColumnFilterModel, FilterCondition } from '../columnFilter';

const text = (operator: FilterCondition['operator'], value = ''): FilterCondition => ({ operator, value });
const one = (condition: FilterCondition): ColumnFilterModel => ({ join: 'AND', conditions: [condition] });

describe('parseFilterNumber', () => {
  it('accepts plain, grouped and currency input', () => {
    expect(parseFilterNumber('1500')).toBe(1500);
    expect(parseFilterNumber(' -75 ')).toBe(-75);
    expect(parseFilterNumber('1,00,976')).toBe(100976);
    expect(parseFilterNumber('₹ 2,500.50')).toBe(2500.5);
  });

  it('rejects empty and partial input', () => {
    for (const input of ['', ' ', '-', '.', 'abc', undefined]) expect(parseFilterNumber(input)).toBeNull();
  });
});

describe('text operators', () => {
  it('match case-insensitively', () => {
    expect(matchesCondition('BANKNIFTY', 'text', text('contains', 'nifty'))).toBe(true);
    expect(matchesCondition('BANKNIFTY', 'text', text('notContains', 'nifty'))).toBe(false);
    expect(matchesCondition('NIFTY', 'text', text('equals', 'nifty'))).toBe(true);
    expect(matchesCondition('BANKNIFTY', 'text', text('equals', 'nifty'))).toBe(false);
    expect(matchesCondition('BANKNIFTY', 'text', text('notEqual', 'nifty'))).toBe(true);
    expect(matchesCondition('MUM001', 'text', text('startsWith', 'mum'))).toBe(true);
    expect(matchesCondition('MUM001', 'text', text('endsWith', '001'))).toBe(true);
    expect(matchesCondition('MUM001', 'text', text('endsWith', '002'))).toBe(false);
  });

  it('handle blank cells', () => {
    for (const empty of [null, '']) {
      expect(matchesCondition(empty, 'text', text('blank'))).toBe(true);
      expect(matchesCondition(empty, 'text', text('notBlank'))).toBe(false);
      expect(matchesCondition(empty, 'text', text('contains', 'a'))).toBe(false);
      expect(matchesCondition(empty, 'text', text('notContains', 'a'))).toBe(true);
    }
    expect(matchesCondition('West', 'text', text('notBlank'))).toBe(true);
  });
});

describe('number operators', () => {
  it('compare against the raw value, not the formatted text', () => {
    expect(matchesCondition(100976, 'number', text('equals', '1,00,976'))).toBe(true);
    expect(matchesCondition(-450, 'number', text('lessThan', '0'))).toBe(true);
    expect(matchesCondition(0, 'number', text('lessThan', '0'))).toBe(false);
    expect(matchesCondition(0, 'number', text('lessThanOrEqual', '0'))).toBe(true);
    expect(matchesCondition(1057, 'number', text('greaterThan', '1000'))).toBe(true);
    expect(matchesCondition(1000, 'number', text('greaterThan', '1000'))).toBe(false);
    expect(matchesCondition(1000, 'number', text('greaterThanOrEqual', '1000'))).toBe(true);
    expect(matchesCondition(147, 'number', text('notEqual', '147'))).toBe(false);
  });

  it('treats Between as inclusive, in either order', () => {
    const range = (value: string, valueTo: string): FilterCondition => ({ operator: 'inRange', value, valueTo });
    expect(matchesCondition(500, 'number', range('500', '1000'))).toBe(true);
    expect(matchesCondition(1000, 'number', range('500', '1000'))).toBe(true);
    expect(matchesCondition(1001, 'number', range('500', '1000'))).toBe(false);
    expect(matchesCondition(-200, 'number', range('0', '-500'))).toBe(true);
  });

  it('keeps zero distinct from blank', () => {
    expect(matchesCondition(0, 'number', text('blank'))).toBe(false);
    expect(matchesCondition(0, 'number', text('equals', '0'))).toBe(true);
    expect(matchesCondition(null, 'number', text('equals', '0'))).toBe(false);
    expect(matchesCondition(null, 'number', text('blank'))).toBe(true);
  });
});

describe('boolean filter', () => {
  it('matches the flag exactly', () => {
    expect(matchesCondition(true, 'boolean', text('equals', 'true'))).toBe(true);
    expect(matchesCondition(false, 'boolean', text('equals', 'true'))).toBe(false);
    expect(matchesCondition(false, 'boolean', text('equals', 'false'))).toBe(true);
  });
});

describe('completeness and two conditions', () => {
  it('ignores a condition that is not filled in yet', () => {
    expect(isConditionComplete('text', text('contains', '  '))).toBe(false);
    expect(isConditionComplete('number', text('greaterThan', '-'))).toBe(false);
    expect(isConditionComplete('number', { operator: 'inRange', value: '5' })).toBe(false);
    expect(isConditionComplete('text', text('blank'))).toBe(true);
    expect(isFilterActive('text', one(text('contains', '')))).toBe(false);
    expect(isFilterActive('text', undefined)).toBe(false);
    expect(matchesColumnFilter('anything', 'text', one(text('startsWith', '')))).toBe(true);
  });

  it('joins with AND', () => {
    const model: ColumnFilterModel = { join: 'AND', conditions: [text('greaterThan', '100'), text('lessThan', '500')] };
    expect(matchesColumnFilter(250, 'number', model)).toBe(true);
    expect(matchesColumnFilter(750, 'number', model)).toBe(false);
  });

  it('joins with OR', () => {
    const model: ColumnFilterModel = { join: 'OR', conditions: [text('equals', 'NIFTY'), text('startsWith', 'bank')] };
    expect(matchesColumnFilter('NIFTY', 'text', model)).toBe(true);
    expect(matchesColumnFilter('BANKNIFTY', 'text', model)).toBe(true);
    expect(matchesColumnFilter('RELIANCE', 'text', model)).toBe(false);
  });

  it('uses the first condition alone while the second is still empty', () => {
    const model: ColumnFilterModel = { join: 'AND', conditions: [text('contains', 'nifty'), text('contains', '')] };
    expect(matchesColumnFilter('BANKNIFTY', 'text', model)).toBe(true);
  });
});

describe('applyColumnFilters', () => {
  interface Row {
    symbol: string;
    zone: string;
    qty: number;
    flagged: boolean;
  }
  const columns: GridColumn<Row>[] = [
    { id: 'symbol', header: 'Symbol', kind: 'text', width: 100, getValue: (r) => r.symbol },
    { id: 'zone', header: 'Zone', kind: 'text', width: 100, getValue: (r) => r.zone },
    { id: 'qty', header: 'Qty', kind: 'quantity', width: 100, getValue: (r) => r.qty },
    { id: 'flagged', header: 'Flag', kind: 'flag', width: 100, getValue: (r) => r.flagged },
  ];
  const rows: Row[] = [
    { symbol: 'NIFTY', zone: 'West', qty: 1057, flagged: true },
    { symbol: 'BANKNIFTY', zone: 'North', qty: -162, flagged: false },
    { symbol: 'RELIANCE', zone: 'West', qty: 705, flagged: false },
    { symbol: 'NIFTY', zone: 'South', qty: 643, flagged: true },
  ];

  it('returns the same array when no filter is active', () => {
    expect(applyColumnFilters(rows, columns, {})).toBe(rows);
    expect(applyColumnFilters(rows, columns, { symbol: one(text('contains', '')) })).toBe(rows);
  });

  it('requires every filtered column to match', () => {
    const result = applyColumnFilters(rows, columns, {
      symbol: one(text('contains', 'nifty')),
      qty: one(text('greaterThan', '0')),
    });
    expect(result.map((r) => r.qty)).toEqual([1057, 643]);
  });

  it('filters the flag column', () => {
    const result = applyColumnFilters(rows, columns, { flagged: one(text('equals', 'false')) });
    expect(result.map((r) => r.symbol)).toEqual(['BANKNIFTY', 'RELIANCE']);
  });

  it('counts only columns with a usable filter', () => {
    expect(countActiveFilters(columns, { symbol: one(text('contains', 'n')), zone: one(text('contains', '')) })).toBe(1);
  });
});

describe('describeFilter', () => {
  it('summarises advanced filters for the read-only box', () => {
    expect(describeFilter('number', { join: 'AND', conditions: [text('greaterThan', '100'), text('lessThan', '500')] })).toBe('> 100 AND < 500');
    expect(describeFilter('number', one({ operator: 'inRange', value: '0', valueTo: '50' }))).toBe('0 – 50');
    expect(describeFilter('text', { join: 'OR', conditions: [text('contains', 'nifty'), text('blank')] })).toBe('nifty OR (blank)');
  });
});
