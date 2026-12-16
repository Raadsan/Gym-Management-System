import { prisma } from "../../lib/prisma.js";

export async function buildMenuTree(menus) {
  const map = new Map();
  menus.forEach((item) => {
    map.set(item.id, { ...item, children: [] });
  });
  const tree = [];
  menus.forEach((item) => {
    const node = map.get(item.id);
    if (item.parentId && map.has(item.parentId)) {
      map.get(item.parentId).children.push(node);
    } else {
      tree.push(node);
    }
  });
  return tree;
}

export async function buildMenuTreeForRole(roleId) {
  const perms = await prisma.rolePermission.findMany({
    where: { roleId, canView: true },
    select: { menuId: true },
  });
  const allowed = new Set(perms.map((p) => p.menuId));
  const allMenus = await prisma.menu.findMany({
    orderBy: [{ order: "asc" }, { title: "asc" }],
  });

  const navigableIds = new Set(allMenus.map((menu) => menu.id));
  const navigableAllowed = [...allowed].filter((id) => navigableIds.has(id));
  if (navigableAllowed.length === 0) return [];

  const parentOf = new Map(allMenus.map((item) => [item.id, item.parentId]));
  const expanded = new Set(navigableAllowed);
  for (const id of navigableAllowed) {
    let parentId = parentOf.get(id);
    while (parentId) {
      expanded.add(parentId);
      parentId = parentOf.get(parentId);
    }
  }
  const menus = allMenus.filter((item) => expanded.has(item.id));
  return buildMenuTree(menus);
}
