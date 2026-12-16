import { fromNodeHeaders } from "better-auth/node";

import { auth } from "../../../lib/auth.js";
import { prisma } from "../../../lib/prisma.js";

const MENU_URL = "/dashboard/biometric/devices";

const ACTION_FLAG = {
  view: "canView",
  create: "canCreate",
  update: "canEdit",
  delete: "canDelete",
};

/**
 * Load session user for device/menu guards.
 * @param {import("express").Request} req
 */
async function loadAccessUser(req) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  const userId = session?.user?.id;
  if (!userId) {
    const err = new Error("Sign in is required");
    err.statusCode = 401;
    throw err;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      status: true,
      roleId: true,
      role: { select: { name: true, status: true } },
      managedBranches: { select: { id: true } },
    },
  });

  if (!user || user.status !== "ACTIVE" || user.role.status !== "ACTIVE") {
    const err = new Error("This account cannot manage devices");
    err.statusCode = 403;
    throw err;
  }
  return user;
}

function attachDeviceAccess(req, user) {
  const isAdmin = /admin/i.test(user.role.name);
  const managedIds = user.managedBranches.map((branch) => branch.id);
  req.deviceAccess = {
    userId: user.id,
    isAdmin,
    branchIds: isAdmin || managedIds.length === 0 ? null : managedIds,
  };
}

/**
 * Session + menu permission guard.
 * Branch managers are limited to branches they manage.
 * Roles whose name includes "admin" can access every branch.
 * @param {string} menuUrl
 * @param {"view" | "create" | "update" | "delete"} action
 */
export function requireMenuAccess(menuUrl, action) {
  const flag = ACTION_FLAG[action];

  return async (req, _res, next) => {
    try {
      const user = await loadAccessUser(req);
      const isAdmin = /admin/i.test(user.role.name);

      const menu = await prisma.menu.findFirst({
        where: { url: menuUrl },
        select: { id: true },
      });
      const permission = menu
        ? await prisma.rolePermission.findUnique({
            where: { roleId_menuId: { roleId: user.roleId, menuId: menu.id } },
          })
        : null;

      const allowed = isAdmin || Boolean(permission?.[flag]);
      if (!allowed) {
        const err = new Error("You do not have permission for this device action");
        err.statusCode = 403;
        return next(err);
      }

      attachDeviceAccess(req, user);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Allow access when the role has the action on ANY of the given menus.
 * Used so Users-page staff enroll can use `/dashboard/users` while the
 * Staff Biometric page keeps `/dashboard/biometric/staff`.
 * @param {string[]} menuUrls
 * @param {"view" | "create" | "update" | "delete"} action
 */
export function requireAnyMenuAccess(menuUrls, action) {
  const flag = ACTION_FLAG[action];
  const urls = [...new Set((menuUrls || []).map((u) => String(u || "").trim()).filter(Boolean))];

  return async (req, _res, next) => {
    try {
      const user = await loadAccessUser(req);
      const isAdmin = /admin/i.test(user.role.name);

      if (!isAdmin) {
        const menus = await prisma.menu.findMany({
          where: { url: { in: urls } },
          select: { id: true },
        });
        let allowed = false;
        for (const menu of menus) {
          const permission = await prisma.rolePermission.findUnique({
            where: { roleId_menuId: { roleId: user.roleId, menuId: menu.id } },
          });
          if (permission?.[flag]) {
            allowed = true;
            break;
          }
        }
        if (!allowed) {
          const err = new Error("You do not have permission for this device action");
          err.statusCode = 403;
          return next(err);
        }
      }

      attachDeviceAccess(req, user);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** @param {"view" | "create" | "update" | "delete"} action */
export function requireDeviceAccess(action) {
  return requireMenuAccess(MENU_URL, action);
}
