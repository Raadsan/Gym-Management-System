import bcrypt from "bcrypt";

import { syncCredentialAccount } from "../../lib/credentialAccount.js";
import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function defaultRole() {
  const receptionist = await prisma.role.findFirst({
    where: { status: "ACTIVE", name: "Receptionist" },
  });
  if (receptionist) return receptionist;

  const roles = await prisma.role.findMany({
    where: { status: "ACTIVE" },
    orderBy: { name: "asc" },
  });
  return roles.find((role) => !/admin/i.test(role.name)) ?? null;
}

export async function signup(req, res) {
  const body = req.validated.body;
  const role = await defaultRole();
  if (!role) {
    throw httpError(422, "No staff role is available for new accounts");
  }

  const password = await bcrypt.hash(body.password, 10);
  const username = body.username.trim().toLowerCase();
  let createdId = null;

  try {
    const data = await prisma.user.create({
      data: {
        fullName: body.fullName.trim(),
        email: body.email.trim().toLowerCase(),
        username,
        displayUsername: body.username.trim(),
        emailVerified: true,
        password,
        roleId: role.id,
        status: "ACTIVE",
      },
      select: {
        id: true,
        fullName: true,
        username: true,
        email: true,
        roleId: true,
        role: { select: { id: true, name: true } },
      },
    });
    createdId = data.id;
    await syncCredentialAccount(data.id, password);
    res.status(201).json({ ok: true, data: serialize(data) });
  } catch (error) {
    if (createdId) {
      await prisma.user.delete({ where: { id: createdId } }).catch(() => {});
    }
    if (error.code === "P2002") {
      const target = Array.isArray(error.meta?.target)
        ? error.meta.target.join(" ")
        : String(error.meta?.target ?? "");
      throw httpError(
        409,
        target.toLowerCase().includes("username")
          ? "Username is already taken"
          : "Email is already taken"
      ); 
    }
    throw error;
  }
}
  