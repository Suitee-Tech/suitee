import { ReactNode } from "react";
import { clsx } from "clsx";
import { useIsAtLeastMd } from "../../hooks/useMediaQuery";

/**
 * Generic responsive table primitive.
 *
 * Behavior:
 *  - At `md` and above (≥768px), renders a traditional `<table>` using `columns`.
 *  - Below `md`, renders a vertical list of cards. If `mobileCard` is provided
 *    it controls the card content; otherwise it auto-stacks the columns as
 *    label/value pairs (the first column becomes the card header).
 *
 * Why this shape:
 *  - Tables are dense by nature and don't survive scaled-down viewports.
 *  - Forcing horizontal scroll loses scannability and hides primary signals.
 *  - Card-per-row is the platform-native pattern for compact data on mobile.
 *
 * The component is intentionally minimal — no sorting, no pagination. Wire
 * those at the call site and pass the prepared `data` down.
 */

export interface ResponsiveTableColumn<T> {
  /** Stable key — used as React key and as label fallback. */
  key: string;
  /** Header rendered in the desktop `<th>` and as the eyebrow in mobile cards. */
  header: ReactNode;
  /** Cell renderer for each row. */
  cell: (row: T) => ReactNode;
  /** Optional className applied to both `<th>` and `<td>`. */
  className?: string;
  /** When true, the column's content becomes the mobile card title (default: first column). */
  primary?: boolean;
  /** Hide this column on mobile auto-stack. Useful for actions/menus that have their own slot. */
  hideOnMobile?: boolean;
}

export interface ResponsiveTableProps<T> {
  data: T[];
  columns: ResponsiveTableColumn<T>[];
  getRowKey: (row: T) => string;
  /** Custom mobile card. When provided, replaces the auto-stack behavior. */
  mobileCard?: (row: T) => ReactNode;
  /** Slot rendered when `data.length === 0`. */
  empty?: ReactNode;
  /** Click handler for the whole row (desktop) or card (mobile). */
  onRowClick?: (row: T) => void;
  /** Wrapper className. */
  className?: string;
  /**
   * Force a layout regardless of viewport. Useful for storybook or when an
   * analytical table genuinely needs scroll on mobile.
   */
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
      <div className={clsx("rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground", className)}>
        {empty ?? "Nenhum registro."}
      </div>
    );
  }

  if (useTableLayout) {
    return (
      <div className={clsx("rounded-xl border border-border bg-card overflow-hidden", className)}>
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
                    onRowClick && "cursor-pointer hover:bg-muted/40 transition-colors",
                  )}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={clsx("px-3 py-2 align-middle text-foreground", c.className)}>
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

  // Mobile cards layout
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
        return <AutoMobileCard key={getRowKey(row)} row={row} columns={columns} onClick={onRowClick} />;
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
        onClick && "cursor-pointer hover:border-muted-foreground/30 transition-colors",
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
              <dt className="text-micro font-bold text-muted-foreground uppercase tracking-wide truncate">{c.header}</dt>
              <dd className="text-caption font-semibold text-foreground/90 truncate">{c.cell(row)}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}
