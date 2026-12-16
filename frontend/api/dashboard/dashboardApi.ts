import { get } from "../http";

export type DashboardKpi = {
  value: number;
  growthPct: number;
};

export type DashboardOverview = {
  range: { from: string; to: string };
  kpis: {
    activeMembers: DashboardKpi;
    monthlyRevenue: DashboardKpi;
    expiredMembers: DashboardKpi;
    totalEmployees: DashboardKpi & { active?: number };
  };
  membershipTrend: { month: string; members: number }[];
  membersByPlan: { planId: string; name: string; count: number }[];
  recentMemberships: {
    id: string;
    name: string;
    memberCode?: string | null;
    plan: string;
    startDate: string;
    expiryDate: string;
    status: string;
  }[];
  todayShifts: {
    id: string;
    name: string;
    gender: "MALE" | "FEMALE";
    startTime: string;
    endTime: string;
    trainers: string[];
    trainerLabel: string;
  }[];
};

export const dashboardApi = {
  overview: (params?: { from?: string; to?: string }) =>
    get<DashboardOverview>("/dashboard/overview", params),
};
