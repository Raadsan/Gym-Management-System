"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangleIcon,
  BriefcaseIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react";
import { toast } from "sonner";

import { dashboardApi, type DashboardOverview } from "@/api";
import { DashboardPageHeader } from "@/components/dashboard/dashboard-page-header";
import { MembersByPlanChart } from "@/components/dashboard/members-by-plan-chart";
import { MembershipTrendChart } from "@/components/dashboard/membership-trend-chart";
import { RecentMemberships } from "@/components/dashboard/recent-memberships";
import { StatSummaryCard } from "@/components/dashboard/stat-summary-card";
import { UpcomingClasses } from "@/components/dashboard/upcoming-classes";
import { formatUsd } from "@/lib/format-currency";

function toDateInputValue(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function defaultRange() {
  const to = new Date();
  const from = new Date(to.getFullYear(), to.getMonth(), 1);
  return { from: toDateInputValue(from), to: toDateInputValue(to) };
}

export function DashboardHome() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);

  useEffect(() => {
    const range = defaultRange();
    setFrom(range.from);
    setTo(range.to);
  }, []);

  const load = useCallback(async () => {
    if (!from || !to) return;
    setLoading(true);
    try {
      const data = await dashboardApi.overview({ from, to });
      setOverview(data);
    } catch (error) {
      setOverview(null);
      toast.error(
        error instanceof Error ? error.message : "Failed to load dashboard"
      );
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const kpis = overview?.kpis;

  if (!from || !to) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center p-4 text-sm text-muted-foreground">
        Loading dashboard…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-4 pb-8 lg:p-6">
      <DashboardPageHeader
        from={from}
        to={to}
        onFromChange={setFrom}
        onToChange={setTo}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatSummaryCard
          title="Active Members"
          value={(kpis?.activeMembers.value ?? 0).toLocaleString()}
          growth={kpis?.activeMembers.growthPct ?? 0}
          growthLabel="vs previous month"
          tone="success"
          icon={UsersIcon}
          loading={loading}
        />
        <StatSummaryCard
          title="Total Revenue"
          value={formatUsd(kpis?.monthlyRevenue.value ?? 0)}
          growth={kpis?.monthlyRevenue.growthPct ?? 0}
          growthLabel="all payments collected"
          tone="info"
          icon={WalletIcon}
          loading={loading}
          hideGrowth
        />
        <StatSummaryCard
          title="Expired Members"
          value={String(kpis?.expiredMembers.value ?? 0)}
          growth={kpis?.expiredMembers.growthPct ?? 0}
          growthLabel="vs previous month"
          tone="danger"
          icon={AlertTriangleIcon}
          loading={loading}
        />
        <StatSummaryCard
          title="Total Employees"
          value={(kpis?.totalEmployees.value ?? 0).toLocaleString()}
          growth={kpis?.totalEmployees.growthPct ?? 0}
          growthLabel={`${kpis?.totalEmployees.active ?? 0} active`}
          tone="warning"
          icon={BriefcaseIcon}
          loading={loading}
          hideGrowth
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <MembershipTrendChart
            data={overview?.membershipTrend ?? []}
            loading={loading}
          />
        </div>
        <div className="lg:col-span-4">
          <MembersByPlanChart
            plans={overview?.membersByPlan ?? []}
            loading={loading}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <RecentMemberships
            rows={overview?.recentMemberships ?? []}
            loading={loading}
          />
        </div>
        <div className="lg:col-span-4">
          <UpcomingClasses
            shifts={overview?.todayShifts ?? []}
            loading={loading}
          />
        </div>
      </div>
    </div>
  );
}
