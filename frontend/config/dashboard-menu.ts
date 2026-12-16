import type { LucideIcon } from "lucide-react";
import {
  BadgePercentIcon,
  Building2Icon,
  CalendarDaysIcon,
  ClockIcon,
  DumbbellIcon,
  GraduationCapIcon,
  BriefcaseBusinessIcon,
  HistoryIcon,
  FingerprintIcon,
  ScanFaceIcon,
  BarChart3Icon,
  ClipboardListIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  MenuIcon,
  Settings2Icon,
  SettingsIcon,
  ShieldIcon,
  TagsIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react";

export type DashboardMenuItem = {
  title: string;
  url: string;
  icon: LucideIcon;
};

export type DashboardNavLink = {
  type: "link";
  title: string;
  url: string;
  icon: LucideIcon;
};

export type DashboardNavGroup = {
  type: "group";
  title: string;
  icon: LucideIcon;
  items: DashboardMenuItem[];
};

export type DashboardNavEntry = DashboardNavLink | DashboardNavGroup;

export const dashboardOverview: DashboardMenuItem = {
  title: "Dashboard",
  url: "/dashboard",
  icon: LayoutDashboardIcon,
};

export const dashboardNav: DashboardNavEntry[] = [
  { type: "link", ...dashboardOverview },
  {
    type: "link",
    title: "Branches",
    url: "/dashboard/branches",
    icon: Building2Icon,
  },
  {
    type: "group",
    title: "Members",
    icon: UsersIcon,
    items: [
      { title: "Membership", url: "/dashboard/membership", icon: UsersIcon },
      { title: "Trainers", url: "/dashboard/trainers", icon: GraduationCapIcon },
      { title: "Employees", url: "/dashboard/employees", icon: BriefcaseBusinessIcon },
    ],
  },
  {
    type: "group",
    title: "Plans & Pricing",
    icon: TagsIcon,
    items: [
      { title: "Membership Plans", url: "/dashboard/membership-plans", icon: TagsIcon },
      { title: "Plan Prices", url: "/dashboard/membership-plan-prices", icon: BadgePercentIcon },
      { title: "Price History", url: "/dashboard/membership-price-history", icon: HistoryIcon },
    ],
  },
  {
    type: "group",
    title: "Gym Setup",
    icon: Settings2Icon,
    items: [
      { title: "Training Types", url: "/dashboard/training-types", icon: DumbbellIcon },
      { title: "Shifts", url: "/dashboard/shifts", icon: ClockIcon },
      { title: "Shift Days", url: "/dashboard/shift-days", icon: CalendarDaysIcon },
      { title: "Devices", url: "/dashboard/biometric/devices", icon: FingerprintIcon },
      {
        title: "Member Biometrics",
        url: "/dashboard/biometric/member-biometric",
        icon: ScanFaceIcon,
      },
      {
        title: "Attendance",
        url: "/dashboard/biometric/attendance",
        icon: ClipboardListIcon,
      },
      {
        title: "Attendance Reports",
        url: "/dashboard/biometric/attendance/reports",
        icon: BarChart3Icon,
      },
    ],
  },
  {
    type: "group",
    title: "System Configuration",
    icon: SettingsIcon,
    items: [
      { title: "Roles", url: "/dashboard/roles", icon: ShieldIcon },
      { title: "Users", url: "/dashboard/users", icon: UserRoundIcon },
      { title: "Menus", url: "/dashboard/menus", icon: MenuIcon },
      { title: "Permissions", url: "/dashboard/permissions", icon: KeyRoundIcon },
    ],
  },
];

export const dashboardMenu: DashboardMenuItem[] = dashboardNav.flatMap((entry) =>
  entry.type === "link" ? [entry] : entry.items
);

function pathMatchesItem(pathname: string, url: string) {
  if (url === "/dashboard") return pathname === "/dashboard";
  return pathname === url || pathname.startsWith(`${url}/`);
}

export function getDashboardTitle(pathname: string) {
  const matches = dashboardMenu.filter((item) =>
    pathMatchesItem(pathname, item.url)
  );
  const best = [...matches].sort((a, b) => b.url.length - a.url.length)[0];
  return best?.title ?? "Dashboard";
}