import type { LucideIcon } from "lucide-react";
import { TrendingDownIcon, TrendingUpIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "cn";

type Tone = "success" | "info" | "danger" | "warning";

const toneStyles: Record<
  Tone,
  { icon: string; trendUp: string; trendDown: string }
> = {
  success: {
    icon: "bg-[#062175]/10 text-[#062175]",
    trendUp: "text-[#062175]",
    trendDown: "text-[#f93245]",
  },
  info: {
    icon: "bg-[#062175]/10 text-[#062175]",
    trendUp: "text-[#062175]",
    trendDown: "text-[#f93245]",
  },
  danger: {
    icon: "bg-[#f93245]/10 text-[#f93245]",
    trendUp: "text-[#f93245]",
    trendDown: "text-[#062175]",
  },
  warning: {
    icon: "bg-[#F59E0B]/10 text-[#F59E0B]",
    trendUp: "text-[#062175]",
    trendDown: "text-[#f93245]",
  },
};

export function StatSummaryCard({
  title,
  value,
  growth,
  growthLabel,
  tone,
  icon: Icon,
  loading,
  hideGrowth,
}: {
  title: string;
  value: string;
  growth: number;
  growthLabel: string;
  tone: Tone;
  icon: LucideIcon;
  loading?: boolean;
  hideGrowth?: boolean;
}) {
  const styles = toneStyles[tone];
  const up = growth >= 0;
  const TrendIcon = up ? TrendingUpIcon : TrendingDownIcon;

  return (
    <Card className="rounded-xl border-[#E5E7EB] bg-white py-4 shadow-sm">
      <CardContent className="flex items-start gap-3 px-4">
        <div
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg",
            styles.icon
          )}
        >
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-[#6B7280]">{title}</p>
          <p className="mt-0.5 text-2xl font-semibold tracking-tight text-[#111827]">
            {loading ? "—" : value}
          </p>
          {hideGrowth ? (
            <p className="mt-1 text-xs text-[#9CA3AF]">{growthLabel}</p>
          ) : (
          <div className="mt-1 flex items-center gap-1 text-xs">
            <TrendIcon
              className={cn("size-3.5", up ? styles.trendUp : styles.trendDown)}
            />
            <span className={cn(up ? styles.trendUp : styles.trendDown)}>
              {up ? "+" : ""}
              {growth}%
            </span>
            <span className="text-[#9CA3AF]">{growthLabel}</span>
          </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}