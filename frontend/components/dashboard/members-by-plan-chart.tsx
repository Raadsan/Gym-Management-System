"use client";

import { useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type PlanSlice = {
  name: string;
  value: number;
  fill: string;
};

const CHART_FILLS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
];

export function MembersByPlanChart({
  plans,
  loading,
}: {
  plans: { name: string; count: number }[];
  loading?: boolean;
}) {
  const data = useMemo<PlanSlice[]>(
    () =>
      plans.map((p, index) => ({
        name: p.name,
        value: p.count,
        fill: CHART_FILLS[index % CHART_FILLS.length],
      })),
    [plans]
  );

  const total = useMemo(
    () => data.reduce((sum, item) => sum + item.value, 0),
    [data]
  );

  return (
    <Card className="h-full shadow-sm">
      <CardHeader className="pb-0">
        <CardTitle className="text-base font-semibold">Members by Plan</CardTitle>
      </CardHeader>
      <CardContent className="pt-4">
        {loading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : data.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No active memberships by plan
          </p>
        ) : (
          <div className="flex items-center gap-6">
            <div className="relative size-[196px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={62}
                    outerRadius={88}
                    paddingAngle={2}
                    stroke="var(--background)"
                    strokeWidth={2}
                  >
                    {data.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-semibold tracking-tight text-foreground">
                  {total.toLocaleString()}
                </span>
                <span className="text-xs text-muted-foreground">Active members</span>
              </div>
            </div>

            <ul className="min-w-0 flex-1 space-y-3">
              {data.map((item) => {
                const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
                return (
                  <li
                    key={item.name}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-6 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.fill }}
                        aria-hidden
                      />
                      <span className="truncate text-foreground">{item.name}</span>
                    </div>
                    <div className="flex items-baseline justify-end gap-1.5 whitespace-nowrap tabular-nums">
                      <span className="min-w-[2.25rem] text-right font-semibold text-foreground">
                        {pct}%
                      </span>
                      <span className="min-w-[2.75rem] text-right text-muted-foreground">
                        ({item.value})
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
