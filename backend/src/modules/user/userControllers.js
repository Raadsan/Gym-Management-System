import bcrypt from "bcrypt";

import { syncCredentialAccount } from "../../lib/credentialAccount.js";
import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

const userSelect = {
  id: true,
  fullName: true,
  email: true,
  username: true,
  roleId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, name: true } },
  biometrics: {
    select: {
      id: true,
      deviceUserId: true,
      status: true,
      enrollmentStatus: true,
      authorizationStatus: true,
      deviceTemplateState: true,
      restoreRequiredUntilVerified: true,
    },
  },
};

function presentUser(row) {
  const { biometrics, ...rest } = row;
  const enrolled = (biometrics ?? []).find(
    (b) => b && (b.enrollmentStatus === "ENROLLED" || b.deviceUserId)
  );
  let biometricStatus = "NOT_ENROLLED";
  if (enrolled) {
    const enabled =
      rest.status === "ACTIVE" &&
      enrolled.status === "ACTIVE" &&
      (enrolled.authorizationStatus ?? "ENABLED") === "ENABLED" &&
      (enrolled.deviceTemplateState ?? "ON_DEVICE") === "ON_DEVICE" &&
      !enrolled.restoreRequiredUntilVerified;
    biometricStatus = enabled ? "ENROLLED" : "DISABLED";
  }
  return {
    ...rest,
    biometricStatus,
    canEnrollFingerprint: rest.status === "ACTIVE" && !enrolled,
  };
}

function conflict(message) {
  const err = new Error(message);
  err.statusCode = 409;
  return err;
}

function uniqueConflict(error) {
  const target = Array.isArray(error.meta?.target)
    ? error.meta.target.join(" ")
    : String(error.meta?.target ?? "");
  if (target.toLowerCase().includes("username")) return conflict("Username is already taken");
  if (target.toLowerCase().includes("email")) return conflict("Email is already taken");
  return conflict("That value is already taken");
}

export async function listUsers(req, res) {
  const { page = 1, pageSize = 10, search, roleId, status } = req.validated.query;
  const where = {};
  if (roleId) where.roleId = roleId;
  if (status) where.status = status;
  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { fullName: { contains: q } },
      { email: { contains: q } },
      { username: { contains: q } },
    ];
  }

  const take = pageSize;
  const skip = (page - 1) * pageSize;
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      select: userSelect,
    }),
  ]);

  res.json({
    ok: true,
    data: serialize(rows.map(presentUser)),
    meta: serialize({
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }),
  });
}

export async function getUser(req, res) {
  const { id } = req.validated.params;
  const data = await prisma.user.findUniqueOrThrow({
    where: { id },
    select: userSelect,
  });
  res.json({ ok: true, data: serialize(presentUser(data)) });
}

export async function createUser(req, res) {
  const body = req.validated.body;
  const role = await prisma.role.findUnique({ where: { id: body.roleId } });
  if (!role) {
    const err = new Error("Role not found");
    err.statusCode = 422;
    throw err;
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
        roleId: body.roleId,
        status: body.status ?? "ACTIVE",
      },
      select: userSelect,
    });
    createdId = data.id;
    await syncCredentialAccount(data.id, password);
    res.status(201).json({ ok: true, data: serialize(presentUser(data)) });
  } catch (error) {
    if (createdId) {
      await prisma.user.delete({ where: { id: createdId } }).catch(() => {});
    }
    if (error.code === "P2002") throw uniqueConflict(error);
    throw error;
  }
}

export async function updateUser(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;
  if (body.roleId) {
    const role = await prisma.role.findUnique({ where: { id: body.roleId } });
    if (!role) {
      const err = new Error("Role not found");
      err.statusCode = 422;
      throw err;
    }
  }

  const data = {
    ...(body.fullName != null ? { fullName: body.fullName.trim() } : {}),
    ...(body.email != null ? { email: body.email.trim().toLowerCase() } : {}),
    ...(body.username != null
      ? {
          username: body.username.trim().toLowerCase(),
          displayUsername: body.username.trim(),
        }
      : {}),
    ...(body.roleId != null ? { roleId: body.roleId } : {}),
    ...(body.status != null ? { status: body.status } : {}),
  };
  if (body.password) data.password = await bcrypt.hash(body.password, 10);

  try {
    const previous = await prisma.user.findUnique({
      where: { id },
      select: { status: true },
    });
    const updated = await prisma.user.update({
      where: { id },
      data,
      select: userSelect,
    });
    if (body.password) await syncCredentialAccount(id, data.password);
    if (body.status === "INACTIVE") {
      await prisma.session.deleteMany({ where: { userId: id } });
    }
    if (
      body.status != null &&
      previous?.status &&
      previous.status !== body.status
    ) {
      const { scheduleStaffBiometricStatusSideEffects } = await import(
        "../biometric/staff-authorization/staff-biometric.lifecycle.js"
      );
      scheduleStaffBiometricStatusSideEffects(id, body.status);
    }
    res.json({ ok: true, data: serialize(presentUser(updated)) });
  } catch (error) {
    if (error.code === "P2002") throw uniqueConflict(error);
    throw error;
  }
}

export async function deleteUser(req, res) {
  const { id } = req.validated.params;
  await prisma.user.delete({ where: { id } });
  res.json({ ok: true, message: "User deleted" });
}
