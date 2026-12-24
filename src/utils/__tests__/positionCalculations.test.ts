import { describe, expect, it } from 'vitest';
import {
  anyFlagged,
  calculatePenalty,
  calculateViolationFlag,
  calculateViolationQty,
  netIntradayQty,
  numberOrZero,
  resolveSnapshot,
  roundTo,
  subtractDecimal,
  sumDecimal,
  toFiniteNumber,
} from '../positionCalculations';

describe('toFiniteNumber / numberOrZero', () => {
  it('passes finite numbers through, including zero and negatives', () => {
    expect(toFiniteNumber(0)).toBe(0);
    expect(toFiniteNumber(-1250)).toBe(-1250);
    expect(toFiniteNumber(89.4225)).toBe(89.4225);
  });

  it('parses numeric strings', () => {
    expect(toFiniteNumber(' 1500 ')).toBe(1500);
    expect(toFiniteNumber('-0.45')).toBe(-0.45);
  });

  it('rejects null, undefined, blanks, NaN, Infinity and non-numeric values', () => {
    for (const value of [null, undefined, '', '   ', 'N/A', NaN, Infinity, -Infinity, {}, [], true]) {
      expect(toFiniteNumber(value)).toBeNull();
      expect(numberOrZero(value)).toBe(0);
    }
  });
});

describe('roundTo', () => {
  it('rounds half away from zero without float drift', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(-1.005, 2)).toBe(-1.01);
    expect(roundTo(2.5, 0)).toBe(3);
    expect(roundTo(-2.5, 0)).toBe(-3);
    expect(roundTo(1542.8 * 1.0012, 2)).toBe(1544.65);
  });

  it('returns 0 (never -0) for empty input and tiny negatives', () => {
    expect(Object.is(roundTo(null), 0)).toBe(true);
    expect(Object.is(roundTo(-0.0001, 2), 0)).toBe(true);
  });
});

describe('sumDecimal', () => {
  it('is exact where plain addition is not', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumDecimal([0.1, 0.2])).toBe(0.3);
    expect(sumDecimal([1021.37, 0.03, 2000.6])).toBe(3022);
    expect(sumDecimal(Array.from({ length: 10 }, () => 0.1))).toBe(1);
  });

  it('handles positive and negative quantities', () => {
    expect(sumDecimal([750, -1500, 2250])).toBe(1500);
    expect(sumDecimal([-75, 75])).toBe(0);
  });

  it('treats null, undefined and junk as zero', () => {
    expect(sumDecimal([100, null, undefined, 'x', NaN, 50])).toBe(150);
    expect(sumDecimal([])).toBe(0);
  });
});

describe('subtractDecimal / netIntradayQty', () => {
  it('subtracts exactly', () => {
    expect(0.3 - 0.1).not.toBe(0.2);
    expect(subtractDecimal(0.3, 0.1)).toBe(0.2);
  });

  it('net intraday = buy − sell, with missing sides as zero', () => {
    expect(netIntradayQty(1500, 500)).toBe(1000);
    expect(netIntradayQty(0, 750)).toBe(-750);
    expect(netIntradayQty(null, undefined)).toBe(0);
  });
});

describe('resolveSnapshot', () => {
  it('returns the value once when it repeats on every record', () => {
    expect(resolveSnapshot([1500, 1500, 1500])).toEqual({ value: 1500, consistent: true });
  });

  it('skips null / undefined and keeps a real zero', () => {
    expect(resolveSnapshot([null, undefined, 0, 0])).toEqual({ value: 0, consistent: true });
    expect(resolveSnapshot([null, undefined])).toEqual({ value: null, consistent: true });
  });

  it('flags disagreement and keeps the first value', () => {
    expect(resolveSnapshot([1500, 1575])).toEqual({ value: 1500, consistent: false });
  });
});

describe('anyFlagged', () => {
  it('is true only when some record is flagged', () => {
    expect(anyFlagged([false, true, false])).toBe(true);
    expect(anyFlagged([false, null, undefined])).toBe(false);
    expect(anyFlagged([])).toBe(false);
  });
});

describe('business-rule placeholders', () => {
  const base = { futEqBasePosition: 1500, futEqEODPosition: 6000 };

  it('pass the API values through unchanged', () => {
    const input = { ...base, apiViolationFlag: true, apiViolationQty: 2250, apiPenalty: 1735.65 };
    expect(calculateViolationFlag(input)).toBe(true);
    expect(calculateViolationQty(input)).toBe(2250);
    expect(calculatePenalty(input)).toBe(1735.65);
  });

  it('fall back to zero when the API sends nothing', () => {
    const input = { ...base, apiViolationFlag: false, apiViolationQty: null, apiPenalty: null };
    expect(calculateViolationFlag(input)).toBe(false);
    expect(calculateViolationQty(input)).toBe(0);
    expect(calculatePenalty(input)).toBe(0);
  });
});
