import { prisma } from "../../lib/prisma.js";

const GYM_MENUS = [
  { title: "Dashboard", url: "/dashboard", icon: "LayoutDashboard", order: 1 },
  { title: "Branches", url: "/dashboard/branches", icon: "Building2", order: 2 },
  {
    title: "Members",
    icon: "Users",
    order: 3,
    children: [
      { title: "Membership", url: "/dashboard/membership", icon: "Users", order: 1 },
      { title: "Trainers", url: "/dashboard/trainers", icon: "GraduationCap", order: 2 },
      { title: "Employees", url: "/dashboard/employees", icon: "Briefcase", order: 3 },
    ],
  },
  {
    title: "Plans & Pricing",
    icon: "Tags",
    order: 4,
    children: [
      { title: "Membership Plans", url: "/dashboard/membership-plans", icon: "Tags", order: 1 },
      { title: "Plan Prices", url: "/dashboard/membership-plan-prices", icon: "BadgePercent", order: 2 },
      { title: "Price History", url: "/dashboard/membership-price-history", icon: "History", order: 3 },
    ],
  },
  {
    title: "Gym Setup",
    icon: "Settings2",
    order: 5,
    children: [
      { title: "Training Types", url: "/dashboard/training-types", icon: "Dumbbell", order: 1 },
      { title: "Shifts", url: "/dashboard/shifts", icon: "Clock", order: 2 },
      { title: "Shift Days", url: "/dashboard/shift-days", icon: "CalendarDays", order: 3 },
    ],
  },
  {
    title: "System Configuration",
    icon: "Settings",
    order: 6,
    children: [
      { title: "Roles", url: "/dashboard/roles", icon: "Shield", order: 1 },
      { title: "Users", url: "/dashboard/users", icon: "UserRound", order: 2 },
      { title: "Menus", url: "/dashboard/menus", icon: "Menu", order: 3 },
      { title: "Permissions", url: "/dashboard/permissions", icon: "KeyRound", order: 4 },
    ],
  },
];

async function createNode(node, parentId = null) {
  const created = await prisma.menu.create({
    data: {
      title: node.title,
      url: node.url ?? null,
      icon: node.icon ?? null,
      order: node.order ?? 0,
      parentId,
    },
  });
  for (const child of node.children ?? []) {
    await createNode(child, created.id);
  }
}

export async function seedGymMenus() {
  for (const node of GYM_MENUS) {
    await createNode(node);
  }
}
