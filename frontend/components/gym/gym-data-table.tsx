"use client";

import * as React from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  ToggleLeftIcon,
  DollarSignIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type GymDataTableColumn<T> = {
  id: string;
  header: string;
  headerClassName?: string;
  cellClassName?: string;
  accessor?: (row: T) => string;
  searchable?: boolean;
  /** Keep in search/filter but do not render as a table column. */
  hidden?: boolean;
  cell?: (row: T, meta: { index: number; globalIndex: number }) => React.ReactNode;
};

export type GymDataTableProps<T> = {
  title: string;
  description?: string;
  data: T[];
  columns: GymDataTableColumn<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  searchPlaceholder?: string;
  pageSizeOptions?: number[];
  defaultPageSize?: number;
  showRowNumber?: boolean;
  rowNumberLabel?: string;
  addLabel?: string;
  onAdd?: () => void;
  onView?: (row: T) => void;
  onEdit?: (row: T) => void;
  onDelete?: (row: T) => void;
  onChangeShift?: (row: T) => void;
  onSalary?: (row: T) => void;
  onToggleStatus?: (row: T) => void;
  canView?: boolean;
  canEdit?: boolean;
  editAriaLabel?: string;
  canDelete?: boolean;
  canChangeShift?: boolean;
  canSalary?: boolean;
  canToggleStatus?: boolean;
  serverPagination?: {
    total: number;
    pageIndex: number;
    pageSize: number;
    onPageIndexChange: (index: number) => void;
    onPageSizeChange: (size: number) => void;
  };
  onSearchQueryChange?: (query: string) => void;
  searchQuery?: string;
  emptyMessage?: string;
  headerAction?: React.ReactNode;
  toolbar?: React.ReactNode;
  extraActions?: (row: T) => React.ReactNode;
  footerStats?: React.ReactNode;
  className?: string;
  /** When set, the table scrolls horizontally instead of squeezing columns. */
  tableMinWidth?: string;
};

const DEFAULT_PAGE_SIZES = [10, 25, 50, 100];

const tableHeadClass =
  "h-9 bg-sidebar text-xs font-semibold uppercase tracking-wide text-sidebar-foreground";

function rowSearchText<T>(row: T, columns: GymDataTableColumn<T>[]) {
  return columns
    .filter((c) => c.searchable !== false && c.accessor)
    .map((c) => c.accessor!(row))
    .join(" ")
    .toLowerCase();
}

export function GymDataTable<T>({
  title,
  description,
  data,
  columns,
  getRowId,
  loading = false,
  searchPlaceholder = "Search…",
  pageSizeOptions = DEFAULT_PAGE_SIZES,
  defaultPageSize = 10,
  showRowNumber = true,
  rowNumberLabel = "NO",
  addLabel = "Add",
  onAdd,
  onView,
  onEdit,
  onDelete,
  onChangeShift,
  onSalary,
  onToggleStatus,
  canView = false,
  canEdit = false,
  editAriaLabel = "Edit",
  canDelete = false,
  canChangeShift = false,
  canSalary = false,
  canToggleStatus = false,
  serverPagination,
  onSearchQueryChange,
  searchQuery: controlledSearchQuery,
  emptyMessage = "No records found.",
  headerAction,
  toolbar,
  extraActions,
  footerStats,
  className,
  tableMinWidth,
}: GymDataTableProps<T>) {
  const [localQuery, setLocalQuery] = React.useState("");
  const query = controlledSearchQuery ?? localQuery;
  const setQuery = onSearchQueryChange ?? setLocalQuery;

  const [pageSize, setPageSize] = React.useState(
    serverPagination?.pageSize ?? defaultPageSize
  );
  const [pageIndex, setPageIndex] = React.useState(serverPagination?.pageIndex ?? 0);

  const visibleColumns = React.useMemo(
    () => columns.filter((col) => !col.hidden),
    [columns]
  );

  const filtered = React.useMemo(() => {
    if (serverPagination || onSearchQueryChange) return data;
    const q = query.trim().toLowerCase();
    if (!q) return data;
    return data.filter((row) => rowSearchText(row, columns).includes(q));
  }, [data, query, columns, serverPagination, onSearchQueryChange]);

  const totalItems = serverPagination?.total ?? filtered.length;
  const activePageSize = serverPagination?.pageSize ?? pageSize;
  const activePageIndex = serverPagination?.pageIndex ?? pageIndex;

  const pageCount = Math.max(1, Math.ceil(totalItems / activePageSize));

  React.useEffect(() => {
    if (serverPagination) return;
    setPageIndex(0);
  }, [query, pageSize, data.length, serverPagination]);

  React.useEffect(() => {
    if (serverPagination) return;
    if (pageIndex > pageCount - 1) setPageIndex(Math.max(0, pageCount - 1));
  }, [pageIndex, pageCount, serverPagination]);

  const pageStart = activePageIndex * activePageSize;
  const pageRows = serverPagination
    ? filtered
    : filtered.slice(pageStart, pageStart + activePageSize);
  const showActions =
    canView ||
    canEdit ||
    canDelete ||
    canChangeShift ||
    (canSalary && !!onSalary) ||
    canToggleStatus ||
    Boolean(extraActions);

  const rangeFrom = totalItems === 0 ? 0 : pageStart + 1;
  const rangeTo = serverPagination
    ? Math.min(pageStart + pageRows.length, totalItems)
    : Math.min(pageStart + activePageSize, filtered.length);

  const colSpan =
    visibleColumns.length + (showRowNumber ? 1 : 0) + (showActions ? 1 : 0);

  return (
    <div className={cn("flex min-w-0 w-full max-w-full flex-col gap-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerAction}
          {onAdd ? (
            <Button
              type="button"
              className="h-10 gap-2 px-4 shadow-sm"
              onClick={onAdd}
            >
              <PlusIcon className="size-4" />
              {addLabel}
            </Button>
          ) : null}
        </div>
      </div>

      {footerStats ? <div>{footerStats}</div> : null}

      <Card className="min-w-0 gap-0 overflow-hidden rounded-xl border py-0 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm text-foreground/80">
              <span className="whitespace-nowrap">Show</span>
            <Select
              value={String(activePageSize)}
              onValueChange={(v) => {
                const n = Number(v);
                if (serverPagination) {
                  serverPagination.onPageSizeChange(n);
                } else {
                  setPageSize(n);
                }
              }}
            >
              <SelectTrigger className="h-9 w-[72px] rounded-lg bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
              <span className="whitespace-nowrap">entries</span>
            </div>
            {toolbar ? (
              <div className="flex flex-wrap items-center gap-2 border-l border-border pl-3">
                {toolbar}
              </div>
            ) : null}
          </div>
          <div className="relative w-full lg:max-w-xs lg:shrink-0">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-10 rounded-full border-border bg-muted/50 pl-9"
            />
          </div>
        </div>

        <CardContent className="min-w-0 px-0">
          <div className={tableMinWidth ? "w-full min-w-0 max-w-full overflow-x-auto" : undefined}>
          <Table
            className={tableMinWidth ? "table-auto" : "table-fixed"}
            style={tableMinWidth ? { minWidth: tableMinWidth } : undefined}
          >
            <TableHeader>
              <TableRow className="border-0 hover:bg-transparent">
                {showRowNumber ? (
                  <TableHead className={cn(tableHeadClass, "w-[72px]")}>
                    {rowNumberLabel}
                  </TableHead>
                ) : null}
                {visibleColumns.map((col) => (
                  <TableHead
                    key={col.id}
                    className={cn(tableHeadClass, col.headerClassName)}
                  >
                    {col.header}
                  </TableHead>
                ))}
                {showActions ? (
                  <TableHead className={cn(tableHeadClass, "w-[140px] text-right uppercase")}>
                    Action
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell
                    colSpan={colSpan}
                    className="py-10 text-center text-muted-foreground"
                  >
                    Loading…
                  </TableCell>
                </TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={colSpan}
                    className="py-10 text-center text-muted-foreground"
                  >
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row, i) => {
                  const globalIndex = pageStart + i;
                  return (
                    <TableRow
                      key={getRowId(row)}
                      className="border-border hover:bg-muted/40"
                    >
                      {showRowNumber ? (
                        <TableCell className="px-3 py-2 font-medium text-primary">
                          #{String(globalIndex + 1).padStart(2, "0")}
                        </TableCell>
                      ) : null}
                      {visibleColumns.map((col) => (
                        <TableCell
                          key={col.id}
                          className={cn("px-3 py-2 text-foreground", col.cellClassName)}
                        >
                          {col.cell
                            ? col.cell(row, { index: i, globalIndex })
                            : (col.accessor?.(row) ?? "")}
                        </TableCell>
                      ))}
                      {showActions ? (
                        <TableCell className="px-3 py-2">
                          <div className="flex items-center justify-end gap-2">
                            {canView && onView ? (
                              <button
                                type="button"
                                onClick={() => onView(row)}
                                className="inline-flex size-8 items-center justify-center rounded-md border border-primary/30 bg-primary/5 text-primary transition-colors hover:bg-primary/10"
                                aria-label="View"
                              >
                                <EyeIcon className="size-4" />
                              </button>
                            ) : null}
                            {canEdit && onEdit ? (
                              <button
                                type="button"
                                onClick={() => onEdit(row)}
                                className="inline-flex size-8 items-center justify-center rounded-md border border-sky-200 bg-sky-50 text-sky-600 transition-colors hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-400"
                                aria-label={editAriaLabel}
                                title={editAriaLabel}
                              >
                                <PencilIcon className="size-4" />
                              </button>
                            ) : null}
                            {extraActions ? extraActions(row) : null}
                            {canChangeShift && onChangeShift ? (
                              <button
                                type="button"
                                onClick={() => onChangeShift(row)}
                                className="inline-flex size-8 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-700 transition-colors hover:bg-amber-100"
                                aria-label="Change shifts"
                                title="Change shifts"
                              >
                                <RefreshCwIcon className="size-4" />
                              </button>
                            ) : null}
                            {canSalary && onSalary ? (
                              <button
                                type="button"
                                onClick={() => onSalary(row)}
                                className="inline-flex size-8 items-center justify-center rounded-md border border-[#062175]/20 bg-[#062175]/10 text-[#062175] transition-colors hover:bg-[#062175]/15"
                                aria-label="Salary"
                                title="Salary & history"
                              >
                                <DollarSignIcon className="size-4" />
                              </button>
                            ) : null}
                            {canToggleStatus && onToggleStatus ? (
                              <button
                                type="button"
                                onClick={() => onToggleStatus(row)}
                                className="inline-flex size-8 items-center justify-center rounded-md border border-violet-200 bg-violet-50 text-violet-700 transition-colors hover:bg-violet-100"
                                aria-label="Toggle status"
                                title="Activate / deactivate"
                              >
                                <ToggleLeftIcon className="size-4" />
                              </button>
                            ) : null}
                            {canDelete && onDelete ? (
                              <button
                                type="button"
                                onClick={() => onDelete(row)}
                                className="inline-flex size-8 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition-colors hover:bg-red-100 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
                                aria-label="Delete"
                              >
                                <Trash2Icon className="size-4" />
                              </button>
                            ) : null}
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
          </div>
        </CardContent>

        <CardFooter className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            {totalItems === 0 ? "0 of 0" : `${rangeFrom}–${rangeTo} of ${totalItems}`}
          </p>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={activePageIndex <= 0}
              onClick={() => {
                if (serverPagination) {
                  serverPagination.onPageIndexChange(activePageIndex - 1);
                } else {
                  setPageIndex((p) => p - 1);
                }
              }}
              aria-label="Previous page"
            >
              <ChevronLeftIcon className="size-4" />
            </Button>
            <span className="inline-flex min-w-[72px] items-center justify-center rounded-lg border bg-background px-3 py-1.5 text-foreground">
              {pageCount === 0 ? 0 : activePageIndex + 1} of {pageCount}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={activePageIndex >= pageCount - 1}
              onClick={() => {
                if (serverPagination) {
                  serverPagination.onPageIndexChange(activePageIndex + 1);
                } else {
                  setPageIndex((p) => p + 1);
                }
              }}
              aria-label="Next page"
            >
              <ChevronRightIcon className="size-4" />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}