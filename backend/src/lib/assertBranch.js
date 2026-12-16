import { prisma } from "./prisma.js";

/**
 * @param {string} id
 * @param {{ requireActive?: boolean }} [options]
 */
export async function assertBranch(id, options = {}) {
  const { requireActive = true } = options;
  if (!id) {
    const err = new Error("Branch is required");
    err.statusCode = 400;
    throw err;
  }

  const branch = await prisma.branch.findUnique({ where: { id } });
  if (!branch) {
    const err = new Error("Branch not found");
    err.statusCode = 404;
    throw err;
  }
  if (requireActive && branch.status !== "ACTIVE") {
    const err = new Error(`Branch "${branch.branchName}" is not active`);
    err.statusCode = 400;
    throw err;
  }
  return branch;
}
