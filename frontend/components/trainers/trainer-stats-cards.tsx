import type { TrainerStats } from "@/api/types";
import { cn } from "@/lib/utils";

const items: { key: keyof TrainerStats; label: string }[] = [
  { key: "total", label: "Total trainers" },
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "male", label: "Male" },
  { key: "female", label: "Female" },
];

export function TrainerStatsCards({
  stats,
  loading,
}: {
  stats: TrainerStats | null;
  loading?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {items.map((item) => (
        <div
          key={item.key}
          className={cn(
            "rounded-xl border border-border bg-card px-4 py-3 shadow-sm",
            loading && "animate-pulse"
          )}
        >
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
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