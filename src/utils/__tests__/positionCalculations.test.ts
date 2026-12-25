import { describe, expect, it } from 'vitest';
import {
  calculatePenalty,
  calculateViolationFlag,
  calculateViolationQty,
  futuresEquivalent,
  multiplyDecimal,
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

describe('multiplyDecimal / futuresEquivalent', () => {
  it('multiplies exactly where plain multiplication is not', () => {
    expect(1.1 * 1.1).not.toBe(1.21);
    expect(multiplyDecimal(1.1, 1.1)).toBe(1.21);
    expect(multiplyDecimal(4700, 0.49)).toBe(2303);
    expect(multiplyDecimal(-4700, 0.49)).toBe(-2303);
    expect(multiplyDecimal(4700, -0.6)).toBe(-2820);
  });

  it('handles very large quantities without overflow', () => {
    expect(multiplyDecimal(5367400, 1)).toBe(5367400);
    expect(multiplyDecimal(987654321, 0.57)).toBe(562962962.97);
  });

  it('treats missing operands as zero', () => {
    expect(multiplyDecimal(null, 5)).toBe(0);
    expect(multiplyDecimal(5, undefined)).toBe(0);
    expect(Object.is(multiplyDecimal(-5, 0), 0)).toBe(true);
  });

  it('futures-equivalent = quantity × SPAN delta', () => {
    expect(futuresEquivalent(6000, 1)).toBe(6000);
    expect(futuresEquivalent(9400, 0.35)).toBe(3290);
    expect(futuresEquivalent(9400, -0.35)).toBe(-3290);
  });
});

describe('MWPL ban rules (from Proc_mwplban_rpt)', () => {
  // [base, eod, flag, qty, case]
  const cases: [number, number, boolean, number, string][] = [
    [6000, 0, false, 0, 'long squared off completely'],
    [6000, 4000, false, 0, 'long reduced'],
    [6000, 6000, false, 0, 'long unchanged'],
    [6000, 9000, true, 3000, 'long increased'],
    [-6000, -4000, false, 0, 'short reduced'],
    [-6000, -9000, true, 3000, 'short increased'],
    [6000, -2000, true, 2000, 'long flipped to short'],
    [-6000, 2000, true, 2000, 'short flipped to long'],
    [0, 3000, true, 3000, 'new long with no base position'],
    [0, -3000, true, 3000, 'new short with no base position'],
    [0, 0, false, 0, 'nothing at all'],
  ];

  it.each(cases)('base %d, current %d → flag %s, qty %d (%s)', (base, eod, flag, qty) => {
    expect(calculateViolationFlag(base, eod)).toBe(flag);
    expect(calculateViolationQty(base, eod)).toBe(qty);
  });

  it('works on fractional futures-equivalent quantities', () => {
    expect(calculateViolationFlag(1000.5, 1000.75)).toBe(true);
    expect(calculateViolationQty(1000.5, 1000.75)).toBe(0.25);
  });

  it('penalty is 1% of violation value, floored at 5,000 and capped at 1,00,000', () => {
    expect(calculatePenalty(true, 4700, 154.46)).toBe(7259.62); // 4700 × 154.46 × 1%
    expect(calculatePenalty(true, 100, 154.46)).toBe(5000); // 154.46 → floor
    expect(calculatePenalty(true, 500000, 154.46)).toBe(100000); // 7,72,300 → cap
  });

  it('no violation, no penalty', () => {
    expect(calculatePenalty(false, 4700, 154.46)).toBe(0);
  });

  it('a missing spot gives the minimum penalty, as ISNULL(LASTRATE, 0) does in the procedure', () => {
    expect(calculatePenalty(true, 4700, null)).toBe(5000);
    expect(calculatePenalty(true, 4700, 0)).toBe(5000);
  });
});
