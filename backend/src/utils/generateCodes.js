export async function generateMemberCode(tx) {
  const count = await tx.member.count();
  return `MEM-${String(count + 1).padStart(5, "0")}`;
}

export async function generateMembershipNumber(tx) {
  const count = await tx.membership.count();
  return `MS-${String(count + 1).padStart(5, "0")}`;
}

export async function generateTrainerCode(tx) {
  const count = await tx.trainer.count();
  return `TR-${String(count + 1).padStart(5, "0")}`;
}

export async function generateEmployeeCode(tx) {
  const count = await tx.employee.count();
  return `EMP-${String(count + 1).padStart(5, "0")}`;
}

export async function generateBranchCode(tx) {
  const count = await tx.branch.count();
  return `BR-${String(count + 1).padStart(5, "0")}`;
}