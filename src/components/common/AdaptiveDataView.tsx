import React from 'react';

export interface AdaptiveColumn<T> {
  key: string;
  header: React.ReactNode;
  align?: 'start' | 'end';
  headerClassName?: string;
  cellClassName?: string;
  render: (item: T) => React.ReactNode;
}

interface AdaptiveDataViewProps<T> {
  items: T[];
  getRowKey: (item: T) => string;
  columns: AdaptiveColumn<T>[];
  renderMobileCard: (item: T) => React.ReactNode;
  onRowClick?: (item: T) => void;
  emptyState?: React.ReactNode;
  compactTableHeader?: boolean;
  tableScrollClassName?: string;
  mobileListClassName?: string;
  ariaLabel?: string;
}

export function AdaptiveDataView<T>({
  items,
  getRowKey,
  columns,
  renderMobileCard,
  onRowClick,
  emptyState,
  compactTableHeader = false,
  tableScrollClassName = '',
  mobileListClassName = 'divide-y divide-outline',
  ariaLabel,
}: AdaptiveDataViewProps<T>) {
  if (items.length === 0 && emptyState) {
    return <div className="min-w-0">{emptyState}</div>;
  }

  return (
    <div className="min-w-0 abr1-cq">
      {/* Mobile & Foldable Card Stack (< md / 768px) */}
      <div className={`md:hidden min-w-0 ${mobileListClassName}`} data-adaptive-view="cards">
        {items.map((item) => {
          const key = getRowKey(item);
          if (onRowClick) {
            return (
              <button
                key={key}
                type="button"
                onClick={() => onRowClick(item)}
                className="w-full p-3.5 sm:p-4 text-start hover:bg-surface/70 active:bg-surface transition-colors cursor-pointer min-w-0 min-h-[44px] block"
              >
                {renderMobileCard(item)}
              </button>
            );
          }
          return (
            <div key={key} className="p-3.5 sm:p-4 min-w-0">
              {renderMobileCard(item)}
            </div>
          );
        })}
      </div>

      {/* Tablet & Desktop Table View (>= md / 768px) */}
      <div
        className={`hidden md:block overflow-x-auto max-w-full ${tableScrollClassName}`}
        data-adaptive-view="table"
      >
        <table className="w-full text-xs" aria-label={ariaLabel}>
          <thead>
            <tr
              className={`${
                compactTableHeader ? '' : 'bg-surface '
              }text-on-surface-muted border-b border-outline`}
            >
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`${
                    compactTableHeader ? 'py-2.5 px-3 first:ps-0 last:pe-0' : 'py-3 px-4'
                  } font-semibold ${col.align === 'end' ? 'text-end' : 'text-start'} ${
                    col.headerClassName ?? ''
                  }`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-outline">
            {items.map((item) => {
              const key = getRowKey(item);
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(item) : undefined}
                  className={
                    onRowClick ? 'hover:bg-surface/60 transition-colors cursor-pointer' : 'hover:bg-surface/40'
                  }
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`${
                        compactTableHeader ? 'py-2.5 px-3 first:ps-0 last:pe-0' : 'py-3 px-4'
                      } ${col.align === 'end' ? 'text-end' : 'text-start'} ${
                        col.cellClassName ?? ''
                      }`}
                    >
                      {col.render(item)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
