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

/** True when at least one record of the group is flagged by the API. */
export function anyFlagged(values: Iterable<unknown>): boolean {
  for (const value of values) if (value === true) return true;
  return false;
}

/* -------------------------------------------------------------------------- */
/*  BUSINESS-RULE PLACEHOLDERS                                                */
/*                                                                            */
/*  The formulas for violation status, violation quantity and penalty have    */
/*  NOT been provided. Until they are, these functions pass through whatever  */
/*  the API supplied — they do not compute anything.                          */
/*                                                                            */
/*  To plug in the real rules: replace the body of each function below. The   */
/*  input already carries the aggregated Level 1 positions, so no other file  */
/*  needs to change.                                                          */
/* -------------------------------------------------------------------------- */

export interface ViolationRuleInput {
  /** Level 1 aggregated futures-equivalent base position. */
  futEqBasePosition: number;
  /** Level 1 aggregated futures-equivalent end-of-day position. */
  futEqEODPosition: number;
  /** Values as supplied by the API for this client + symbol. */
  apiViolationFlag: boolean;
  apiViolationQty: number | null;
  apiPenalty: number | null;
}

/** PLACEHOLDER — insert the violation-status rule here. Currently: API value. */
export function calculateViolationFlag(input: ViolationRuleInput): boolean {
  return input.apiViolationFlag;
}

/** PLACEHOLDER — insert the violation-quantity formula here. Currently: API value. */
export function calculateViolationQty(input: ViolationRuleInput): number {
  return input.apiViolationQty ?? 0;
}

/** PLACEHOLDER — insert the penalty formula here. Currently: API value. */
export function calculatePenalty(input: ViolationRuleInput): number {
  return input.apiPenalty ?? 0;
}
