/**
 * Per-column filter engine (AG Grid-style filter model), independent of the UI.
 *
 * A column holds up to two conditions joined by AND / OR. A condition that is
 * not filled in yet is ignored rather than hiding every row.
 */
import type { CellValue, ColumnKind, GridColumn } from '../types/grid.types';

export type FilterType = 'text' | 'number' | 'boolean';

export type TextOperator =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEqual'
  | 'startsWith'
  | 'endsWith'
  | 'blank'
  | 'notBlank';

export type NumberOperator =
  | 'equals'
  | 'notEqual'
  | 'greaterThan'
  | 'greaterThanOrEqual'
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'inRange'
  | 'blank'
  | 'notBlank';

export type FilterOperator = TextOperator | NumberOperator;

export interface FilterCondition {
  operator: FilterOperator;
  value: string;
  /** Upper bound, used by 'inRange' only. */
  valueTo?: string;
}

export interface ColumnFilterModel {
  join: 'AND' | 'OR';
  /** One or two conditions. */
  conditions: FilterCondition[];
}

export type ColumnFilters = Record<string, ColumnFilterModel>;

export const TEXT_OPERATORS: { value: TextOperator; label: string }[] = [
  { value: 'contains', label: 'Contains' },
  { value: 'notContains', label: 'Does not contain' },
  { value: 'equals', label: 'Equals' },
  { value: 'notEqual', label: 'Does not equal' },
  { value: 'startsWith', label: 'Begins with' },
  { value: 'endsWith', label: 'Ends with' },
  { value: 'blank', label: 'Blank' },
  { value: 'notBlank', label: 'Not blank' },
];

export const NUMBER_OPERATORS: { value: NumberOperator; label: string }[] = [
  { value: 'equals', label: 'Equals' },
  { value: 'notEqual', label: 'Does not equal' },
  { value: 'greaterThan', label: 'Greater than' },
  { value: 'greaterThanOrEqual', label: 'Greater than or equal to' },
  { value: 'lessThan', label: 'Less than' },
  { value: 'lessThanOrEqual', label: 'Less than or equal to' },
  { value: 'inRange', label: 'Between' },
  { value: 'blank', label: 'Blank' },
  { value: 'notBlank', label: 'Not blank' },
];

const OPERATOR_SYMBOL: Partial<Record<FilterOperator, string>> = {
  notEqual: '≠',
  greaterThan: '>',
  greaterThanOrEqual: '≥',
  lessThan: '<',
  lessThanOrEqual: '≤',
};

export function getFilterType(kind: ColumnKind): FilterType {
  if (kind === 'flag') return 'boolean';
  return kind === 'text' ? 'text' : 'number';
}

export function defaultOperator(type: FilterType): FilterOperator {
  return type === 'text' ? 'contains' : 'equals';
}

export function operatorNeedsValue(operator: FilterOperator): boolean {
  return operator !== 'blank' && operator !== 'notBlank';
}

/** Accepts what users type or paste: "1,00,976", "₹ 2,500.50", " -75 ". */
export function parseFilterNumber(input: string | undefined): number | null {
  if (input === undefined) return null;
  const cleaned = input.replace(/[,\s₹]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isConditionComplete(type: FilterType, condition: FilterCondition): boolean {
  if (!operatorNeedsValue(condition.operator)) return true;
  if (type === 'number') {
    if (parseFilterNumber(condition.value) === null) return false;
    return condition.operator !== 'inRange' || parseFilterNumber(condition.valueTo) !== null;
  }
  return condition.value.trim() !== '';
}

export function isFilterActive(type: FilterType, model: ColumnFilterModel | undefined): boolean {
  return !!model && model.conditions.some((condition) => isConditionComplete(type, condition));
}

function isBlank(value: CellValue): boolean {
  return value === null || value === '';
}

function matchesText(value: CellValue, condition: FilterCondition): boolean {
  const text = isBlank(value) ? '' : String(value).toLowerCase();
  const query = condition.value.trim().toLowerCase();
  switch (condition.operator) {
    case 'contains':
      return text.includes(query);
    case 'notContains':
      return !text.includes(query);
    case 'equals':
      return text === query;
    case 'notEqual':
      return text !== query;
    case 'startsWith':
      return text.startsWith(query);
    case 'endsWith':
      return text.endsWith(query);
    default:
      return true;
  }
}

function matchesNumber(value: CellValue, condition: FilterCondition): boolean {
  const cell = typeof value === 'number' ? value : parseFilterNumber(String(value));
  const operand = parseFilterNumber(condition.value);
  if (cell === null || !Number.isFinite(cell) || operand === null) return false;
  switch (condition.operator) {
    case 'equals':
      return cell === operand;
    case 'notEqual':
      return cell !== operand;
    case 'greaterThan':
      return cell > operand;
    case 'greaterThanOrEqual':
      return cell >= operand;
    case 'lessThan':
      return cell < operand;
    case 'lessThanOrEqual':
      return cell <= operand;
    case 'inRange': {
      const to = parseFilterNumber(condition.valueTo);
      if (to === null) return false;
      // Bounds are inclusive and may be typed in either order.
      return cell >= Math.min(operand, to) && cell <= Math.max(operand, to);
    }
    default:
      return true;
  }
}

export function matchesCondition(value: CellValue, type: FilterType, condition: FilterCondition): boolean {
  if (condition.operator === 'blank') return isBlank(value);
  if (condition.operator === 'notBlank') return !isBlank(value);
  if (type === 'boolean') return value === (condition.value === 'true');
  if (isBlank(value)) {
    // An empty cell only satisfies the negative operators.
    return condition.operator === 'notContains' || condition.operator === 'notEqual';
  }
  return type === 'number' ? matchesNumber(value, condition) : matchesText(value, condition);
}

export function matchesColumnFilter(value: CellValue, type: FilterType, model: ColumnFilterModel): boolean {
  const complete = model.conditions.filter((condition) => isConditionComplete(type, condition));
  if (complete.length === 0) return true;
  return model.join === 'OR'
    ? complete.some((condition) => matchesCondition(value, type, condition))
    : complete.every((condition) => matchesCondition(value, type, condition));
}

/** Rows must satisfy every filtered column. Returns the same array when nothing is active. */
export function applyColumnFilters<Row>(
  rows: readonly Row[],
  columns: readonly GridColumn<Row>[],
  filters: ColumnFilters,
): readonly Row[] {
  const active = columns.flatMap((column) => {
    const model = filters[column.id];
    const type = getFilterType(column.kind);
    return model && isFilterActive(type, model) ? [{ column, type, model }] : [];
  });
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every(({ column, type, model }) => matchesColumnFilter(column.getValue(row), type, model)),
  );
}

export function countActiveFilters<Row>(columns: readonly GridColumn<Row>[], filters: ColumnFilters): number {
  return columns.reduce(
    (count, column) => count + (isFilterActive(getFilterType(column.kind), filters[column.id]) ? 1 : 0),
    0,
  );
}

function describeCondition(type: FilterType, condition: FilterCondition): string {
  const { operator, value, valueTo } = condition;
  if (operator === 'blank') return '(blank)';
  if (operator === 'notBlank') return '(not blank)';
  if (operator === 'inRange') return `${value} – ${valueTo ?? ''}`;
  const symbol = OPERATOR_SYMBOL[operator];
  if (symbol) return `${symbol} ${value}`;
  if (type === 'number') return `= ${value}`;
  const label = TEXT_OPERATORS.find((item) => item.value === operator)?.label ?? '';
  return operator === 'contains' ? value : `${label}: ${value}`;
}

/** Short read-only summary shown in the filter box when the filter is not a single plain value. */
export function describeFilter(type: FilterType, model: ColumnFilterModel): string {
  return model.conditions
    .filter((condition) => isConditionComplete(type, condition))
    .map((condition) => describeCondition(type, condition))
    .join(model.join === 'OR' ? ' OR ' : ' AND ');
}
