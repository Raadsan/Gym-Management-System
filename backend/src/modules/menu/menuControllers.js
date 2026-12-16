import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";
import { buildMenuTree, buildMenuTreeForRole } from "./buildMenuTree.js";
import { seedGymMenus } from "./seedGymMenus.js";

export async function listMenus(req, res) {
  const { tree, roleId } = req.validated.query;

  if (tree === "true" && roleId) {
    const data = await buildMenuTreeForRole(roleId);
    return res.json({ ok: true, data: serialize(data) });
  }

  const menus = await prisma.menu.findMany({
    orderBy: [{ order: "asc" }, { title: "asc" }],
    include: {
      parent: { select: { id: true, title: true } },
      _count: { select: { children: true } },
    },
  });

  if (tree === "true") {
    return res.json({ ok: true, data: serialize(await buildMenuTree(menus)) });
  }

  res.json({ ok: true, data: serialize(menus) });
}

export async function getMenu(req, res) {
  const { id } = req.validated.params;
  const data = await prisma.menu.findUniqueOrThrow({
    where: { id },
    include: {
      parent: { select: { id: true, title: true } },
      children: { orderBy: { order: "asc" } },
    },
  });
  res.json({ ok: true, data: serialize(data) });
}

async function assertParent(parentId, selfId) {
  if (!parentId) return;
  if (selfId && parentId === selfId) {
    const err = new Error("A menu cannot be its own parent");
    err.statusCode = 400;
    throw err;
  }
  const parent = await prisma.menu.findUnique({ where: { id: parentId } });
  if (!parent) {
    const err = new Error("Parent menu not found");
    err.statusCode = 404;
    throw err;
  }
}

export async function createMenu(req, res) {
  const body = req.validated.body;
  await assertParent(body.parentId);
  const data = await prisma.menu.create({
    data: {
      title: body.title.trim(),
      url: body.url?.trim() || null,
      icon: body.icon?.trim() || null,
      order: body.order ?? 0,
      parentId: body.parentId || null,
    },
    include: { parent: { select: { id: true, title: true } } },
  });
  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateMenu(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;
  if (body.parentId !== undefined) await assertParent(body.parentId, id);

  const data = await prisma.menu.update({
    where: { id },
    data: {
      ...(body.title != null ? { title: body.title.trim() } : {}),
      ...(body.url !== undefined ? { url: body.url?.trim() || null } : {}),
      ...(body.icon !== undefined ? { icon: body.icon?.trim() || null } : {}),
      ...(body.order != null ? { order: body.order } : {}),
      ...(body.parentId !== undefined ? { parentId: body.parentId || null } : {}),
    },
    include: { parent: { select: { id: true, title: true } } },
  });
  res.json({ ok: true, data: serialize(data) });
}

export async function deleteMenu(req, res) {
  const { id } = req.validated.params;
  await prisma.menu.delete({ where: { id } });
  res.json({ ok: true, message: "Menu and its submenus deleted" });
}

export async function seedDefaultMenus(_req, res) {
  const count = await prisma.menu.count();
  if (count > 0) {
    const err = new Error("Menus already exist. Delete them first to seed defaults.");
    err.statusCode = 400;
    throw err;
  }
  await seedGymMenus();
  res.json({ ok: true, data: { seeded: true }, message: "Default gym menus seeded" });
}
