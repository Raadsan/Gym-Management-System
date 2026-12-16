"use client";

import * as React from "react";
import { toast } from "sonner";

import { employeeApi } from "@/api";
import type { Employee } from "@/api/types";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatUsd, parseUsdInput } from "@/lib/format-currency";
import { formatDateOnly, todayDateInputValue } from "@/lib/format-date";

export function EmployeeSalaryDialog({
  open,
  onOpenChange,
  employee,
  onUpdated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee | null;
  onUpdated: (employee: Employee) => void;
}) {
  const [newSalary, setNewSalary] = React.useState("");
  const [effectiveDate, setEffectiveDate] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [history, setHistory] = React.useState(employee?.salaryHistory ?? []);

  React.useEffect(() => {
    if (!open || !employee) return;
    setNewSalary("");
    setEffectiveDate(todayDateInputValue());
    setHistory(employee.salaryHistory ?? []);
    void employeeApi.getById(employee.id).then((fresh) => {
      setHistory(fresh.salaryHistory ?? []);
    });
  }, [open, employee]);

  if (!employee) return null;
  const currentEmployee = employee;

  async function save() {
    const parsed = parseUsdInput(newSalary);
    if (!parsed.ok) {
      toast.error(parsed.message);
      return;
    }
    if (Number(parsed.value) <= 0) {
      toast.error("Monthly salary must be greater than zero");
      return;
    }
    if (!effectiveDate) {
      toast.error("Effective date is required");
      return;
    }
    setSaving(true);
    try {
      const updated = await employeeApi.updateSalary(currentEmployee.id, {
        salary: parsed.value,
        salaryEffectiveDate: effectiveDate,
      });
      setHistory(updated.salaryHistory ?? []);
      toast.success("Salary updated");
      onUpdated(updated);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Salary update failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <GymFormDialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      dismissOnOutsideClick={false}
      title="Salary & history"
      description={`${employee.fullName} (${employee.employeeCode}) · Current ${formatUsd(employee.salary)}`}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Update salary"}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <section className="grid gap-3 rounded-lg border bg-muted/30 p-4">
          <h3 className="text-sm font-semibold">Update monthly salary</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New monthly salary" required>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                  $
                </span>
                <Input
                  type="number"
                  min={0.01}
                  step="0.01"
                  className="pl-7"
                  value={newSalary}
                  onChange={(e) => setNewSalary(e.target.value)}
                  placeholder="0.00"
                />
              </div>
            </Field>
            <Field label="Effective date" required>
              <Input
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
              />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Salary history</h3>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No salary changes recorded yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Previous</TableHead>
                    <TableHead>New</TableHead>
                    <TableHead>Effective</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell>{formatUsd(h.previousSalary)}</TableCell>
                      <TableCell>{formatUsd(h.newSalary)}</TableCell>
                      <TableCell>{formatDateOnly(h.effectiveDate)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </div>
    </GymFormDialog>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}
