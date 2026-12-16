import type { BranchStats } from "@/api/types";
import { cn } from "@/lib/utils";

const items: { key: keyof BranchStats; label: string }[] = [
  { key: "total", label: "Total branches" },
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
];

export function BranchStatsCards({
  stats,
  loading,
}: {
  stats: BranchStats | null;
  loading?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <div
          key={item.key}
          className={cn(
            "rounded-xl border border-border bg-card px-4 py-3 shadow-sm",
            loading && "animate-pulse"
          )}
        >
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {item.label}
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
            {loading ? "—" : (stats?.[item.key] ?? 0)}
          </p>
        </div>
      ))}
    </div>
  );
}
