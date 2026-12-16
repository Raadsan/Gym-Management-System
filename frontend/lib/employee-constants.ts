import type { EmployeePosition } from "@/api/types";

export const employeePositionOptions: {
  value: EmployeePosition;
  label: string;
}[] = [
  { value: "RECEPTIONIST", label: "Receptionist" },
  { value: "CLEANER", label: "Cleaner" },
  { value: "SECURITY", label: "Security" },
  { value: "ACCOUNTANT", label: "Accountant" },
  { value: "MANAGER", label: "Manager" },
  { value: "OTHER", label: "Other" },
];

export function employeePositionLabel(position: EmployeePosition | string) {
  return (
    employeePositionOptions.find((o) => o.value === position)?.label ??
    String(position)
  );
}