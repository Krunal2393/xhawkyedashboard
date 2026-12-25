import { useState } from 'react';
import type { GridColumn } from '../../types/grid.types';
import { formatQuantity } from '../../utils/gridFormat';
import { HIGHLIGHT_COLORS, OPERATOR_LABELS, ruleColumns } from './gridInsights';
import type { HighlightColor, HighlightOperator, HighlightRule } from './gridInsights';
import { ToolbarPopover } from './ToolbarPopover';

interface HighlightRulesProps<Row> {
  columns: readonly GridColumn<Row>[];
  rules: readonly HighlightRule[];
  onChange: (rules: HighlightRule[]) => void;
}

/** Rules that colour a whole row, e.g. "MTM is less than -100000 → red". The first rule a row meets wins. */
export function HighlightRules<Row>({ columns, rules, onChange }: HighlightRulesProps<Row>) {
  const numeric = ruleColumns(columns);
  const [columnId, setColumnId] = useState(numeric[0]?.id ?? '');
  const [operator, setOperator] = useState<HighlightOperator>('lt');
  const [value, setValue] = useState('');
  const [color, setColor] = useState<HighlightColor>('red');

  if (numeric.length === 0) return null;
  const limit = Number(value);
  const valid = value.trim() !== '' && Number.isFinite(limit);
  const headerOf = (id: string) => columns.find((column) => column.id === id)?.header ?? id;

  return (
    <ToolbarPopover label="Highlight" badge={rules.length > 0 ? String(rules.length) : undefined} active={rules.length > 0} width={320} title="Highlight rows">
      {() => (
        <>
          <div className="rg-value-list">
            {rules.map((rule, index) => (
              <div key={index} className="rg-column-item">
                <span className={`rg-swatch rg-swatch--${rule.color}`} aria-hidden="true" />
                <span className="rg-rule-text">
                  {headerOf(rule.columnId)} {OPERATOR_LABELS[rule.operator]} {formatQuantity(rule.value)}
                </span>
                <button
                  type="button"
                  className="pg-icon-button"
                  aria-label={`Delete rule ${index + 1}`}
                  title="Delete"
                  onClick={() => onChange(rules.filter((_, position) => position !== index))}
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <path d="m2 2 6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            ))}
            {rules.length === 0 && <span className="rg-value-empty">No rules yet. Example: MTM is less than -100000, red.</span>}
          </div>
          <form
            className="rg-rule-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!valid) return;
              onChange([...rules, { columnId, operator, value: limit, color }]);
              setValue('');
            }}
          >
            <select aria-label="Column" value={columnId} onChange={(event) => setColumnId(event.target.value)}>
              {numeric.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.header}
                </option>
              ))}
            </select>
            <select aria-label="Condition" value={operator} onChange={(event) => setOperator(event.target.value as HighlightOperator)}>
              {(Object.keys(OPERATOR_LABELS) as HighlightOperator[]).map((key) => (
                <option key={key} value={key}>
                  {OPERATOR_LABELS[key]}
                </option>
              ))}
            </select>
            <input
              className="rg-value-search"
              type="number"
              step="any"
              placeholder="Value"
              aria-label="Value"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <select aria-label="Colour" value={color} onChange={(event) => setColor(event.target.value as HighlightColor)}>
              {HIGHLIGHT_COLORS.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
            <button type="submit" className="pg-button pg-button--primary" disabled={!valid}>
              Add rule
            </button>
          </form>
        </>
      )}
    </ToolbarPopover>
  );
}
