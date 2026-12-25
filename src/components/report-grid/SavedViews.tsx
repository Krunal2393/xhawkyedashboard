import { useState } from 'react';
import type { SavedView } from './gridSettings';
import { ToolbarPopover } from './ToolbarPopover';

interface SavedViewsProps {
  views: readonly SavedView[];
  /** True when there is something to save (a filter, sort or grouping is on). */
  canSave: boolean;
  onApply: (view: SavedView) => void;
  onSave: (name: string) => void;
  onDelete: (name: string) => void;
}

/** Named sets of filters, sort and grouping: save the current one, apply or delete a saved one. */
export function SavedViews({ views, canSave, onApply, onSave, onDelete }: SavedViewsProps) {
  const [name, setName] = useState('');
  const trimmed = name.trim();
  const replaces = views.some((view) => view.name.toLowerCase() === trimmed.toLowerCase());

  return (
    <ToolbarPopover label="Views" badge={views.length > 0 ? String(views.length) : undefined} width={280} title="Saved views">
      {(close) => (
        <>
          <div className="rg-value-list">
            {views.map((view) => (
              <div key={view.name} className="rg-column-item">
                <button
                  type="button"
                  className="rg-view-apply"
                  title={`Apply "${view.name}"`}
                  onClick={() => {
                    onApply(view);
                    close();
                  }}
                >
                  {view.name}
                </button>
                <button type="button" className="pg-icon-button" aria-label={`Delete view ${view.name}`} title="Delete" onClick={() => onDelete(view.name)}>
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <path d="m2 2 6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            ))}
            {views.length === 0 && <span className="rg-value-empty">No saved views yet. Set filters, sort or grouping, then save them here.</span>}
          </div>
          <form
            className="rg-view-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!trimmed || !canSave) return;
              onSave(trimmed);
              setName('');
            }}
          >
            <input
              className="rg-value-search"
              type="text"
              maxLength={40}
              placeholder="Name for the current view"
              aria-label="Name for the current view"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="pg-button pg-button--primary" disabled={!trimmed || !canSave}>
              {replaces ? 'Replace' : 'Save'}
            </button>
          </form>
          {!canSave && <span className="rg-value-empty">Nothing to save: no filter, sort or grouping is on.</span>}
        </>
      )}
    </ToolbarPopover>
  );
}
