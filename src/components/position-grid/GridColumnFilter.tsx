import { NUMBER_OPERATORS, TEXT_OPERATORS, defaultOperator, isConditionComplete, operatorNeedsValue } from '../../utils/columnFilter';
import type { ColumnFilterModel, FilterCondition, FilterOperator, FilterType } from '../../utils/columnFilter';

export type ColumnFilterChange = (columnId: string, model: ColumnFilterModel | null) => void;

interface FilterConditionsProps {
  columnId: string;
  type: FilterType;
  model: ColumnFilterModel | undefined;
  onChange: ColumnFilterChange;
}

/**
 * The condition part of a column filter: an operator and a value, and once the
 * first is filled in, a second one joined with AND / OR.
 */
export function FilterConditions({ columnId, type, model, onChange }: FilterConditionsProps) {
  const blank: FilterCondition = { operator: defaultOperator(type), value: '' };
  const conditions = model?.conditions ?? [blank];
  const join = model?.join ?? 'AND';
  const showSecond = isConditionComplete(type, conditions[0]);

  const updateCondition = (index: number, patch: Partial<FilterCondition>) => {
    const next = [conditions[0], ...(index === 1 || conditions[1] ? [conditions[1] ?? blank] : [])];
    next[index] = { ...next[index], ...patch };
    onChange(columnId, { join, conditions: next });
  };

  return (
    <>
      <ConditionEditor type={type} condition={conditions[0]} autoFocus onChange={(patch) => updateCondition(0, patch)} />
      {showSecond && (
        <>
          <div className="pg-filter-join" role="radiogroup" aria-label="Combine conditions">
            {(['AND', 'OR'] as const).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name={`join-${columnId}`}
                  checked={join === option}
                  onChange={() => onChange(columnId, { join: option, conditions })}
                />
                {option}
              </label>
            ))}
          </div>
          <ConditionEditor type={type} condition={conditions[1] ?? blank} onChange={(patch) => updateCondition(1, patch)} />
        </>
      )}
    </>
  );
}

interface ConditionEditorProps {
  type: FilterType;
  condition: FilterCondition;
  autoFocus?: boolean;
  onChange: (patch: Partial<FilterCondition>) => void;
}

function ConditionEditor({ type, condition, autoFocus, onChange }: ConditionEditorProps) {
  const operators = type === 'number' ? NUMBER_OPERATORS : TEXT_OPERATORS;
  const numeric = type === 'number';
  return (
    <div className="pg-filter-condition">
      <select
        aria-label="Condition"
        value={condition.operator}
        onChange={(event) => onChange({ operator: event.target.value as FilterOperator })}
      >
        {operators.map((operator) => (
          <option key={operator.value} value={operator.value}>
            {operator.label}
          </option>
        ))}
      </select>
      {operatorNeedsValue(condition.operator) && (
        <input
          type="text"
          inputMode={numeric ? 'decimal' : undefined}
          aria-label={condition.operator === 'inRange' ? 'From' : 'Value'}
          placeholder={condition.operator === 'inRange' ? 'From' : numeric ? 'Number…' : 'Text…'}
          value={condition.value}
          autoFocus={autoFocus}
          onChange={(event) => onChange({ value: event.target.value })}
        />
      )}
      {condition.operator === 'inRange' && (
        <input
          type="text"
          inputMode="decimal"
          aria-label="To"
          placeholder="To"
          value={condition.valueTo ?? ''}
          onChange={(event) => onChange({ valueTo: event.target.value })}
        />
      )}
    </div>
  );
}
