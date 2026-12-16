import { assertBranch } from "../../lib/assertBranch.js";
import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";
import { generateEmployeeCode } from "../../utils/generateCodes.js";

const employeeInclude = {
  branch: true,
  employeeShifts: {
    include: { shift: { include: { workingDays: true } } },
  },
  salaryHistory: { orderBy: { effectiveDate: "desc" } },
};

function presentEmployee(row) {
  const shifts = (row.employeeShifts ?? [])
    .map((link) => link.shift)
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name)
    );
  const { employeeShifts, ...rest } = row;
  return { ...rest, shifts, shiftIds: shifts.map((shift) => shift.id) };
}

async function assertShifts(ids, gender) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    const err = new Error("Select at least one shift");
    err.statusCode = 400;
    throw err;
  }
  const shifts = await prisma.shift.findMany({
    where: { id: { in: unique } },
  });
  if (shifts.length !== unique.length) {
    const err = new Error("One or more shifts were not found");
    err.statusCode = 404;
    throw err;
  }
  for (const shift of shifts) {
    if (shift.status !== "ACTIVE") {
      const err = new Error(`Shift "${shift.name}" is not active`);
      err.statusCode = 400;
      throw err;
    }
    if (shift.gender !== gender) {
      const err = new Error(
        `Shift "${shift.name}" is for ${shift.gender === "MALE" ? "male" : "female"} staff only; employee gender does not match`
      );
      err.statusCode = 400;
      throw err;
    }
  }
  return unique;
}

async function replaceEmployeeShifts(tx, employeeId, shiftIds) {
  await tx.employeeShift.deleteMany({ where: { employeeId } });
  await tx.employeeShift.createMany({
    data: shiftIds.map((shiftId) => ({ employeeId, shiftId })),
  });
}

export async function employeeStats(_req, res) {
  const [total, active, inactive, male, female] = await Promise.all([
    prisma.employee.count(),
    prisma.employee.count({ where: { status: "ACTIVE" } }),
    prisma.employee.count({ where: { status: "INACTIVE" } }),
    prisma.employee.count({ where: { gender: "MALE" } }),
    prisma.employee.count({ where: { gender: "FEMALE" } }),
  ]);

  res.json({
    ok: true,
    data: serialize({ total, active, inactive, male, female }),
  });
}

export async function listEmployees(req, res) {
  const {
    page = 1,
    pageSize = 10,
    search,
    gender,
    position,
    shiftId,
    branchId,
    status,
  } = req.validated.query;

  const where = {};
  if (gender) where.gender = gender;
  if (position) where.position = position;
  if (shiftId) where.employeeShifts = { some: { shiftId } };
  if (branchId) where.branchId = branchId;
  if (status) where.status = status;
  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { phone: { contains: q } },
    ];
  }

  const take = pageSize;
  const skip = (page - 1) * pageSize;

  const [total, rows] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employee.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: {
        branch: true,
        employeeShifts: {
          include: { shift: { include: { workingDays: true } } },
        },
      },
    }),
  ]);

  res.json({
    ok: true,
    data: serialize(rows.map(presentEmployee)),
    meta: serialize({
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }),
  });
}

export async function getEmployee(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.employee.findUniqueOrThrow({
    where: { id },
    include: employeeInclude,
  });

  res.json({ ok: true, data: serialize(presentEmployee(data)) });
}

export async function createEmployee(req, res) {
  const body = req.validated.body;

  const shiftIds = await assertShifts(body.shiftIds, body.gender);
  await assertBranch(body.branchId, { requireActive: true });

  const data = await prisma.$transaction(async (tx) => {
    const employeeCode = await generateEmployeeCode(tx);
    const employee = await tx.employee.create({
      data: {
        employeeCode,
        fullName: body.fullName.trim(),
        phone: body.phone.trim(),
        gender: body.gender,
        address: body.address?.trim() || null,
        position: body.position,
        hireDate: body.hireDate,
        branchId: body.branchId,
        salary: body.salary,
        salaryEffectiveDate: body.salaryEffectiveDate,
        status: body.status ?? "ACTIVE",
      },
    });
    await replaceEmployeeShifts(tx, employee.id, shiftIds);
    return tx.employee.findUniqueOrThrow({
      where: { id: employee.id },
      include: employeeInclude,
    });
  });

  res.status(201).json({ ok: true, data: serialize(presentEmployee(data)) });
}

export async function updateEmployee(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;

  const existing = await prisma.employee.findUnique({
    where: { id },
    include: { employeeShifts: true },
  });
  if (!existing) {
    const err = new Error("Employee not found");
    err.statusCode = 404;
    throw err;
  }

  const nextGender = body.gender ?? existing.gender;
  let shiftIds = null;
  if (body.shiftIds || body.gender) {
    const requested =
      body.shiftIds ?? existing.employeeShifts.map((link) => link.shiftId);
    shiftIds = await assertShifts(requested, nextGender);
  }
  if (body.branchId) {
    await assertBranch(body.branchId, { requireActive: true });
  }

  const data = await prisma.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id },
      data: {
        ...(body.fullName != null ? { fullName: body.fullName.trim() } : {}),
        ...(body.phone != null ? { phone: body.phone.trim() } : {}),
        ...(body.gender != null ? { gender: body.gender } : {}),
        ...(body.address !== undefined
          ? { address: body.address?.trim() || null }
          : {}),
        ...(body.position != null ? { position: body.position } : {}),
        ...(body.hireDate != null ? { hireDate: body.hireDate } : {}),
        ...(body.branchId != null ? { branchId: body.branchId } : {}),
        ...(body.status != null ? { status: body.status } : {}),
      },
    });
    if (shiftIds) await replaceEmployeeShifts(tx, id, shiftIds);
    return tx.employee.findUniqueOrThrow({
      where: { id },
      include: employeeInclude,
    });
  });

  res.json({ ok: true, data: serialize(presentEmployee(data)) });
}

export async function updateEmployeeSalary(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;

  const existing = await prisma.employee.findUnique({ where: { id } });
  if (!existing) {
    const err = new Error("Employee not found");
    err.statusCode = 404;
    throw err;
  }

  const prev = String(existing.salary);
  if (prev === body.salary) {
    const err = new Error("New salary must differ from the current salary");
    err.statusCode = 400;
    throw err;
  }

  const data = await prisma.$transaction(async (tx) => {
    await tx.employeeSalaryHistory.create({
      data: {
        employeeId: id,
        previousSalary: prev,
        newSalary: body.salary,
        effectiveDate: body.salaryEffectiveDate,
      },
    });

    return tx.employee.update({
      where: { id },
      data: {
        salary: body.salary,
        salaryEffectiveDate: body.salaryEffectiveDate,
      },
      include: employeeInclude,
    });
  });

  res.json({ ok: true, data: serialize(presentEmployee(data)) });
}

export async function changeEmployeeStatus(req, res) {
  const { id } = req.validated.params;
  const { status } = req.validated.body;

  const data = await prisma.employee.update({
    where: { id },
    data: { status },
    include: employeeInclude,
  });

  res.json({ ok: true, data: serialize(presentEmployee(data)) });
}

export async function deleteEmployee(req, res) {
  const { id } = req.validated.params;

  await prisma.employee.delete({ where: { id } });

  res.json({ ok: true, message: "Employee deleted" });
}
