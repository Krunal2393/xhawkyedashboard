export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

interface GridPaginationProps {
  page: number;
  pageCount: number;
  pageSize: number;
  totalRows: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export function GridPagination({
  page,
  pageCount,
  pageSize,
  totalRows,
  onPageChange,
  onPageSizeChange,
}: GridPaginationProps) {
  const first = totalRows === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, totalRows);

  return (
    <nav className="pg-pagination" aria-label="Pagination">
      <label className="pg-pagination__size">
        Rows per page
        <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
          {PAGE_SIZE_OPTIONS.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>

      <span className="pg-pagination__range">
        {first}–{last} of {totalRows}
      </span>

      <div className="pg-pagination__buttons">
        <PageButton label="First page" disabled={page <= 1} onClick={() => onPageChange(1)} path="M9 2 4 6l5 4M3 2v8" />
        <PageButton label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)} path="M8 2 3.5 6 8 10" />
        <span className="pg-pagination__page">
          Page {page} of {pageCount}
        </span>
        <PageButton label="Next page" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)} path="M4 2 8.5 6 4 10" />
        <PageButton label="Last page" disabled={page >= pageCount} onClick={() => onPageChange(pageCount)} path="M3 2 8 6l-5 4M9 2v8" />
      </div>
    </nav>
  );
}

interface PageButtonProps {
  label: string;
  disabled: boolean;
  path: string;
  onClick: () => void;
}

function PageButton({ label, disabled, path, onClick }: PageButtonProps) {
  return (
    <button type="button" className="pg-icon-button" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
