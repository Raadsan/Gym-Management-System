"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function MembershipTrendChart({
  data,
  loading,
}: {
  data: { month: string; members: number }[];
  loading?: boolean;
}) {
  const values = data.map((d) => d.members);
  const max = values.length ? Math.max(...values, 1) : 1;
  const min = values.length ? Math.min(...values, 0) : 0;
  const pad = Math.max(1, Math.ceil((max - min) * 0.15));
  const domainMin = Math.max(0, min - pad);
  const domainMax = max + pad;

  return (
    <Card className="rounded-xl border-[#E5E7EB] bg-white shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold text-[#111827]">
          Membership Trend
        </CardTitle>
      </CardHeader>
      <CardContent className="h-64 pt-0">
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Loading…
          </div>
        ) : data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            No membership data yet
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data}>
              <defs>
                <linearGradient id="memberFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#062175" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#062175" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#F3F4F6" vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fill: "#6B7280", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[domainMin, domainMax]}
                allowDecimals={false}
                tick={{ fill: "#6B7280", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={40}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: 8,
                  borderColor: "#E5E7EB",
                  fontSize: 12,
                }}
              />
              <Area
                type="monotone"
                dataKey="members"
                stroke="#062175"
                strokeWidth={2}
                fill="url(#memberFill)"
                dot={{ r: 3, fill: "#062175", strokeWidth: 0 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
