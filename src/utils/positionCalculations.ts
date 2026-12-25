/**
 * Pure, UI-independent calculations for the position grid.
 *
 * Everything here is deterministic and side-effect free so it can be unit
 * tested on its own (see __tests__/positionCalculations.test.ts).
 *
 * Decimal safety: JavaScript numbers are binary floats (0.1 + 0.2 !== 0.3).
 * Sums and differences are therefore done on scaled integers and shifted back,
 * using exponent notation for the shift so the scaling step itself cannot
 * introduce a float error (1.005 * 100 === 100.49999999999999).
 */

/** Decimal places preserved by sumDecimal / subtractDecimal. */
export const DEFAULT_DECIMAL_SCALE = 4;

/** Parses API values defensively. null, undefined, '', NaN, ±Infinity and non-numeric text become null. */
export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Same as toFiniteNumber but treats anything unusable as 0. */
export function numberOrZero(value: unknown): number {
  return toFiniteNumber(value) ?? 0;
}

function shiftDecimal(value: number, places: number): number {
  const [mantissa, exponent = '0'] = String(value).split('e');
  return Number(`${mantissa}e${Number(exponent) + places}`);
}

function toScaledInteger(value: unknown, scale: number): number {
  const parsed = toFiniteNumber(value);
  if (parsed === null || parsed === 0) return 0;
  const magnitude = Math.round(shiftDecimal(Math.abs(parsed), scale));
  return parsed < 0 ? -magnitude : magnitude;
}

function fromScaledInteger(scaled: number, scale: number): number {
  return scaled === 0 ? 0 : shiftDecimal(scaled, -scale);
}

/** Rounds half away from zero: roundTo(1.005, 2) === 1.01, roundTo(-2.5, 0) === -3. */
export function roundTo(value: unknown, decimals = 2): number {
  return fromScaledInteger(toScaledInteger(value, decimals), decimals);
}

/**
 * Formula: Σ values, exact to `scale` decimal places.
 * Missing / null / non-numeric entries contribute 0.
 */
export function sumDecimal(values: Iterable<unknown>, scale = DEFAULT_DECIMAL_SCALE): number {
  let total = 0;
  for (const value of values) total += toScaledInteger(value, scale);
  return fromScaledInteger(total, scale);
}

/** Formula: a − b, exact to `scale` decimal places. */
export function subtractDecimal(a: unknown, b: unknown, scale = DEFAULT_DECIMAL_SCALE): number {
  return fromScaledInteger(toScaledInteger(a, scale) - toScaledInteger(b, scale), scale);
}

/** Formula: Intraday Buy Qty − Intraday Sell Qty. */
export function netIntradayQty(intradayBuyQty: unknown, intradaySellQty: unknown): number {
  return subtractDecimal(intradayBuyQty, intradaySellQty);
}

export interface SnapshotResult {
  /** First value that is neither null nor undefined, or null if there is none. */
  value: unknown;
  /** False when the group carries more than one distinct non-null value. */
  consistent: boolean;
}

/**
 * Resolves a "snapshot" field — a value the API repeats on every record of a
 * group (e.g. BASE_POS on each trade of the same dealer + script). It is read
 * once, never summed, which is what prevents double counting.
 */
export function resolveSnapshot(values: Iterable<unknown>): SnapshotResult {
  let found = false;
  let first: unknown = null;
  let consistent = true;
  for (const value of values) {
    if (value === null || value === undefined) continue;
    if (!found) {
      found = true;
      first = value;
    } else if (!Object.is(first, value)) {
      consistent = false;
    }
  }
  return { value: first, consistent };
}

/**
 * Formula: a × b, exact to `scale` decimal places (rounded half away from zero).
 * Uses BigInt for the intermediate product so large quantities cannot overflow.
 */
export function multiplyDecimal(a: unknown, b: unknown, scale = DEFAULT_DECIMAL_SCALE): number {
  const product = BigInt(toScaledInteger(a, scale)) * BigInt(toScaledInteger(b, scale));
  const divisor = 10n ** BigInt(scale);
  const negative = product < 0n;
  const magnitude = negative ? -product : product;
  const rounded = (magnitude + divisor / 2n) / divisor;
  return fromScaledInteger(Number(negative ? -rounded : rounded), scale);
}

/** Formula: futures-equivalent position = quantity × SPAN delta. (Proc_mwplban_rpt: SUM(qty * Delta)) */
export function futuresEquivalent(quantity: unknown, spanDelta: unknown): number {
  return multiplyDecimal(quantity, spanDelta);
}

/* -------------------------------------------------------------------------- */
/*  MWPL BAN RULES                                                            */
/*                                                                            */
/*  Taken from the stored procedure Proc_mwplban_rpt (VoilationFlag,          */
/*  VoilationQty and PENALTY expressions). They are applied per client +      */
/*  scrip on the futures-equivalent base and current positions.               */
/* -------------------------------------------------------------------------- */

/** Penalty = 1% of the violation value, never below the floor or above the cap. */
export const PENALTY_RATE = 0.01;
export const PENALTY_MIN = 5000;
export const PENALTY_MAX = 100000;

/**
 * A position in a banned scrip may only be reduced.
 *
 *   same direction as base, or flat  → violation only if it is now larger than base
 *   direction flipped                → always a violation
 *
 * SQL: CASE WHEN SIGN(base) = SIGN(eod) OR eod = 0
 *           THEN CASE WHEN ABS(eod) > ABS(base) THEN 'Y' ELSE 'N' END
 *           ELSE 'Y' END
 */
export function calculateViolationFlag(futEqBasePosition: unknown, futEqEODPosition: unknown): boolean {
  const base = numberOrZero(futEqBasePosition);
  const eod = numberOrZero(futEqEODPosition);
  if (Math.sign(base) === Math.sign(eod) || eod === 0) return Math.abs(eod) > Math.abs(base);
  return true;
}

/**
 *   same direction → the increase over base (0 if it did not increase)
 *   otherwise      → the whole current position
 *
 * SQL: CASE WHEN SIGN(base) = SIGN(eod)
 *           THEN CASE WHEN ABS(eod) > ABS(base) THEN ABS(eod) - ABS(base) ELSE 0 END
 *           ELSE ABS(eod) END
 */
export function calculateViolationQty(futEqBasePosition: unknown, futEqEODPosition: unknown): number {
  const base = numberOrZero(futEqBasePosition);
  const eod = numberOrZero(futEqEODPosition);
  if (Math.sign(base) === Math.sign(eod)) {
    return Math.abs(eod) > Math.abs(base) ? subtractDecimal(Math.abs(eod), Math.abs(base)) : 0;
  }
  return Math.abs(eod);
}

/**
 * SQL: CASE WHEN flag = 'Y' THEN NMAX(NMIN(qty * spot * 0.01, 100000), 5000) ELSE 0 END
 *
 * A missing spot counts as 0 (the procedure uses ISNULL(LASTRATE, 0)), which
 * yields the minimum penalty for a flagged position. Result is in rupees, 2 dp.
 */
export function calculatePenalty(violationFlag: boolean, violationQty: unknown, spot: unknown): number {
  if (!violationFlag) return 0;
  const value = multiplyDecimal(multiplyDecimal(violationQty, numberOrZero(spot)), PENALTY_RATE);
  return roundTo(Math.max(Math.min(value, PENALTY_MAX), PENALTY_MIN), 2);
}
