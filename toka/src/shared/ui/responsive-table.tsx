"use client";

import { type ReactNode } from "react";
import { clsx } from "clsx";

import { useIsAtLeastMd } from "../hooks/useMediaQuery";

export interface ResponsiveTableColumn<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  primary?: boolean;
  hideOnMobile?: boolean;
}

export interface ResponsiveTableProps<T> {
  data: T[];
  columns: ResponsiveTableColumn<T>[];
  getRowKey: (row: T) => string;
  mobileCard?: (row: T) => ReactNode;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  className?: string;
  forceLayout?: "table" | "cards";
}

export function ResponsiveTable<T>({
  data,
  columns,
  getRowKey,
  mobileCard,
  empty,
  onRowClick,
  className,
  forceLayout,
}: ResponsiveTableProps<T>) {
  const isAtLeastMd = useIsAtLeastMd();
  const useTableLayout = forceLayout ? forceLayout === "table" : isAtLeastMd;

  if (data.length === 0) {
    return (
      <div
        className={clsx(
          "rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground",
          className,
        )}
      >
        {empty ?? "Nenhum registro."}
      </div>
    );
  }

  if (useTableLayout) {
    return (
      <div
        className={clsx(
          "rounded-xl border border-border bg-card overflow-hidden",
          className,
        )}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={clsx(
                      "text-left px-3 py-2 text-micro font-bold text-muted-foreground uppercase tracking-wide",
                      c.className,
                    )}
                  >
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={clsx(
                    "border-b border-border last:border-0",
                    onRowClick &&
                      "cursor-pointer hover:bg-muted/40 transition-colors",
                  )}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={clsx(
                        "px-3 py-2 align-middle text-foreground",
                        c.className,
                      )}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className={clsx("space-y-2", className)}>
      {data.map((row) => {
        if (mobileCard) {
          const card = mobileCard(row);
          return (
            <div
              key={getRowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={onRowClick ? "cursor-pointer" : undefined}
            >
              {card}
            </div>
          );
        }
        return (
          <AutoMobileCard
            key={getRowKey(row)}
            row={row}
            columns={columns}
            onClick={onRowClick}
          />
        );
      })}
    </div>
  );
}

function AutoMobileCard<T>({
  row,
  columns,
  onClick,
}: {
  row: T;
  columns: ResponsiveTableColumn<T>[];
  onClick?: (row: T) => void;
}) {
  const visibleColumns = columns.filter((c) => !c.hideOnMobile);
  const primary = visibleColumns.find((c) => c.primary) ?? visibleColumns[0];
  const rest = visibleColumns.filter((c) => c.key !== primary?.key);

  return (
    <article
      onClick={onClick ? () => onClick(row) : undefined}
      className={clsx(
        "rounded-xl border border-border bg-card p-3 flex flex-col gap-2",
        onClick &&
          "cursor-pointer hover:border-muted-foreground/30 transition-colors",
      )}
    >
      {primary && (
        <header className="text-title font-bold text-foreground truncate">
          {primary.cell(row)}
        </header>
      )}
      {rest.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          {rest.map((c) => (
            <div key={c.key} className="min-w-0">
              <dt className="text-micro font-bold text-muted-foreground uppercase tracking-wide truncate">
                {c.header}
              </dt>
              <dd className="text-caption font-semibold text-foreground/90 truncate">
                {c.cell(row)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}
