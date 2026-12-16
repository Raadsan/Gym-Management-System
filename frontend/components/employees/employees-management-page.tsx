"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { branchApi, employeeApi, shiftApi } from "@/api";
import type {
  Branch,
  Employee,
  EmployeePosition,
  EmployeeStats,
  Gender,
  RecordStatus,
  Shift,
} from "@/api/types";
import { BranchSelect } from "@/components/branches/branch-select";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { EmployeeSalaryDialog } from "@/components/employees/employee-salary-dialog";
import { EmployeeStatsCards } from "@/components/employees/employee-stats-cards";
import { RecordStatusBadge } from "@/components/gym-setup/record-status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  employeePositionLabel,
  employeePositionOptions,
} from "@/lib/employee-constants";
import { formatUsd, parseUsdInput } from "@/lib/format-currency";
import {
  formatDateOnly,
  todayDateInputValue,
  toDateInputValue,
} from "@/lib/format-date";
import { genderOptions, recordStatusOptions } from "@/lib/form-options";
import { formatTime12h } from "@/lib/gym-setup/format";

type FormMode = "create" | "edit" | "view";

export function EmployeesManagementPage() {
  const [rows, setRows] = React.useState<Employee[]>([]);
  const [stats, setStats] = React.useState<EmployeeStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [statsLoading, setStatsLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");

  const [positionFilter, setPositionFilter] = React.useState("ALL");
  const [genderFilter, setGenderFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [shiftFilter, setShiftFilter] = React.useState("ALL");
  const [branchFilter, setBranchFilter] = React.useState("ALL");

  const [allShifts, setAllShifts] = React.useState<Shift[]>([]);
  const [branchOptions, setBranchOptions] = React.useState<Branch[]>([]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [salaryOpen, setSalaryOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<FormMode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [detail, setDetail] = React.useState<Employee | null>(null);

  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [gender, setGender] = React.useState<Gender | "">("");
  const [address, setAddress] = React.useState("");
  const [position, setPosition] = React.useState<EmployeePosition | "">("");
  const [hireDate, setHireDate] = React.useState("");
  const [shiftIds, setShiftIds] = React.useState<string[]>([]);
  const [branchId, setBranchId] = React.useState("");
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");
  const [salary, setSalary] = React.useState("");
  const [salaryEffectiveDate, setSalaryEffectiveDate] = React.useState("");

  React.useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [
    searchDebounced,
    positionFilter,
    genderFilter,
    statusFilter,
    shiftFilter,
    branchFilter,
    pageSize,
  ]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setStatsLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (positionFilter !== "ALL") params.position = positionFilter;
      if (genderFilter !== "ALL") params.gender = genderFilter;
      if (statusFilter !== "ALL") params.status = statusFilter;
      if (shiftFilter !== "ALL") params.shiftId = shiftFilter;
      if (branchFilter !== "ALL") params.branchId = branchFilter;

      const [list, st] = await Promise.all([
        employeeApi.list(params),
        employeeApi.stats(),
      ]);
      setRows(list.items);
      setTotal(list.meta.total);
      setStats(st);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load employees");
    } finally {
      setLoading(false);
      setStatsLoading(false);
    }
  }, [
    pageIndex,
    pageSize,
    searchDebounced,
    positionFilter,
    genderFilter,
    statusFilter,
    shiftFilter,
    branchFilter,
  ]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    void shiftApi.list({ status: "ACTIVE" }).then(setAllShifts).catch(() => {});
    void branchApi
      .list({ pageSize: 100 })
      .then((res) => setBranchOptions(res.items))
      .catch(() => {});
  }, []);

  const filteredShifts = React.useMemo(
    () =>
      (gender ? allShifts.filter((s) => s.gender === gender) : []).sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      ),
    [allShifts, gender]
  );

  function toggleShift(id: string, on: boolean) {
    setShiftIds((prev) =>
      on ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)
    );
  }

  function resetForm() {
    setFullName("");
    setPhone("");
    setGender("");
    setAddress("");
    setPosition("");
    setHireDate(todayDateInputValue());
    setShiftIds([]);
    setBranchId("");
    setStatus("ACTIVE");
    setSalary("");
    setSalaryEffectiveDate(todayDateInputValue());
    setDetail(null);
    setActiveId(null);
  }

  function openCreate() {
    resetForm();
    setFormMode("create");
    setFormOpen(true);
  }

  function fillForm(e: Employee) {
    setFullName(e.fullName);
    setPhone(e.phone);
    setGender(e.gender);
    setAddress(e.address ?? "");
    setPosition(e.position);
    setHireDate(toDateInputValue(e.hireDate));
    setShiftIds(e.shiftIds?.length ? e.shiftIds : e.shifts?.map((s) => s.id) ?? []);
    setBranchId(e.branchId ?? "");
    setStatus(e.status);
    setSalary(String(e.salary));
    setSalaryEffectiveDate(toDateInputValue(e.salaryEffectiveDate));
  }

  async function openEmployee(id: string, mode: FormMode) {
    try {
      const e = await employeeApi.getById(id);
      setActiveId(id);
      setDetail(e);
      fillForm(e);
      setFormMode(mode);
      setFormOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load employee");
    }
  }

  async function saveForm() {
    if (formMode === "view") return;
    if (
      !fullName.trim() ||
      !phone.trim() ||
      !gender ||
      !position ||
      shiftIds.length === 0 ||
      !branchId ||
      !hireDate
    ) {
      toast.error("Complete all required fields");
      return;
    }

    setSaving(true);
    try {
      if (formMode === "create") {
        const parsed = parseUsdInput(salary);
        if (!parsed.ok) {
          toast.error(parsed.message);
          setSaving(false);
          return;
        }
        if (Number(parsed.value) <= 0) {
          toast.error("Monthly salary must be greater than zero");
          setSaving(false);
          return;
        }
        if (!salaryEffectiveDate) {
          toast.error("Salary effective date is required");
          setSaving(false);
          return;
        }
        await employeeApi.create({
          fullName: fullName.trim(),
          phone: phone.trim(),
          gender,
          address: address.trim() || null,
          position,
          hireDate,
          shiftIds,
          branchId,
          salary: parsed.value,
          salaryEffectiveDate,
          status,
        });
        toast.success("Employee registered");
      } else if (formMode === "edit" && activeId) {
        const updated = await employeeApi.update(activeId, {
          fullName: fullName.trim(),
          phone: phone.trim(),
          gender,
          address: address.trim() || null,
          position,
          hireDate,
          shiftIds,
          branchId,
          status,
        });
        setDetail(updated);
        toast.success("Employee updated");
      }
      setFormOpen(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: Employee) {
    const next: RecordStatus = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const msg =
      next === "INACTIVE"
        ? `Deactivate ${row.fullName}? They will remain in the employee records.`
        : `Activate ${row.fullName}?`;
    if (!window.confirm(msg)) return;
    try {
      await employeeApi.setStatus(row.id, next);
      toast.success("Status updated");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Status update failed");
    }
  }

  async function remove(row: Employee) {
    if (!window.confirm(`Delete employee ${row.fullName}? This cannot be undone.`)) return;
    try {
      await employeeApi.delete(row.id);
      toast.success("Employee deleted");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function openSalary(row: Employee) {
    try {
      const fresh = await employeeApi.getById(row.id);
      setDetail(fresh);
      setActiveId(row.id);
      setSalaryOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load employee");
    }
  }

  const columns = React.useMemo<GymDataTableColumn<Employee>[]>(
    () => [
      {
        id: "code",
        header: "CODE",
        accessor: (r) => r.employeeCode,
        headerClassName: "w-[8%]",
      },
      {
        id: "name",
        header: "NAME",
        accessor: (r) => r.fullName,
        headerClassName: "w-[11%]",
      },
      {
        id: "phone",
        header: "PHONE",
        accessor: (r) => r.phone,
        headerClassName: "w-[9%]",
      },
      {
        id: "gender",
        header: "GENDER",
        accessor: (r) => r.gender,
        cell: (r) => (r.gender === "MALE" ? "Male" : "Female"),
        headerClassName: "w-[7%]",
      },
      {
        id: "position",
        header: "POSITION",
        accessor: (r) => employeePositionLabel(r.position),
        headerClassName: "w-[8%]",
      },
      {
        id: "branch",
        header: "BRANCH",
        accessor: (r) => r.branch?.branchName ?? "",
        cell: (r) => r.branch?.branchName ?? "—",
        headerClassName: "w-[9%]",
      },
      {
        id: "salary",
        header: "MONTHLY SALARY",
        accessor: (r) => r.salary,
        cell: (r) => formatUsd(r.salary),
        headerClassName: "w-[8%]",
      },
      {
        id: "shift",
        header: "SHIFTS",
        accessor: (r) => (r.shifts ?? []).map((s) => s.name).join(", "),
        cell: (r) =>
          r.shifts?.length ? (
            <span className="block leading-5">
              {r.shifts.map((s) => s.name).join(", ")}
            </span>
          ) : (
            "—"
          ),
        headerClassName: "w-[12%]",
      },
      {
        id: "hireDate",
        header: "HIRE DATE",
        accessor: (r) => r.hireDate,
        cell: (r) => formatDateOnly(r.hireDate),
        headerClassName: "w-[11%]",
      },
      {
        id: "status",
        header: "STATUS",
        accessor: (r) => r.status,
        cell: (r) => <RecordStatusBadge status={r.status} />,
        headerClassName: "w-[8%]",
      },
    ],
    []
  );

  const readOnly = formMode === "view";

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <EmployeeStatsCards stats={stats} loading={statsLoading} />

      <GymDataTable
        title="Employees"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search code, name, or phone…"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        addLabel="Register employee"
        onAdd={openCreate}
        canView
        canEdit
        canSalary
        canToggleStatus
        canDelete
        onView={(r) => void openEmployee(r.id, "view")}
        onEdit={(r) => void openEmployee(r.id, "edit")}
        onSalary={openSalary}
        onToggleStatus={(r) => void toggleStatus(r)}
        onDelete={(r) => void remove(r)}
        serverPagination={{
          total,
          pageIndex,
          pageSize,
          onPageIndexChange: setPageIndex,
          onPageSizeChange: setPageSize,
        }}
        headerAction={
          <Button variant="outline" size="sm" className="h-10" onClick={() => void load()}>
            <RefreshCwIcon className="size-4" />
            Refresh
          </Button>
        }
        toolbar={
          <>
            <FilterSelect
              value={positionFilter}
              onChange={setPositionFilter}
              allLabel="All position"
              options={employeePositionOptions}
            />
            <FilterSelect
              value={genderFilter}
              onChange={setGenderFilter}
              allLabel="All gender"
              options={genderOptions}
            />
            <FilterSelect
              value={statusFilter}
              onChange={setStatusFilter}
              allLabel="All status"
              options={recordStatusOptions}
            />
            <FilterSelect
              value={branchFilter}
              onChange={setBranchFilter}
              allLabel="All branches"
              options={branchOptions.map((b) => ({ label: b.branchName, value: b.id }))}
            />
            <FilterSelect
              value={shiftFilter}
              onChange={setShiftFilter}
              allLabel="All shift"
              options={allShifts.map((s) => ({ label: s.name, value: s.id }))}
            />
          </>
        }
      />

      <GymFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        size="xl"
        dismissOnOutsideClick={false}
        title={
          formMode === "create"
            ? "Register employee"
            : formMode === "edit"
              ? "Edit employee"
              : "Employee details"
        }
        footer={
          readOnly ? (
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Close
              </Button>
              {activeId ? (
                <>
                  <Button variant="outline" onClick={() => void openEmployee(activeId, "edit")}>
                    Edit
                  </Button>
                  <Button variant="outline" onClick={() => detail && openSalary(detail)}>
                    Salary
                  </Button>
                  {detail ? (
                    <Button variant="outline" onClick={() => void toggleStatus(detail)}>
                      {detail.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : (
            <>
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button disabled={saving} onClick={() => void saveForm()}>
                {saving ? "Saving…" : formMode === "create" ? "Register" : "Save"}
              </Button>
            </>
          )
        }
      >
        <SectionTitle>Personal information</SectionTitle>
        <div className="grid gap-4">
          <Field label="Employee name" required>
            <Input readOnly={readOnly} value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone number" required>
              <Input readOnly={readOnly} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="Gender" required>
              <Select
                value={gender}
                onValueChange={(v) => {
                  if (readOnly) return;
                  setGender(v as Gender);
                  setShiftIds([]);
                }}
                disabled={readOnly}
              >
                <SelectTrigger className="h-10 w-full">
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  {genderOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="Address" hint="Optional">
            <Input readOnly={readOnly} value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
        </div>

        <SectionTitle className="mt-6">Employment information</SectionTitle>
        <div className="mt-4 grid gap-4">
          {readOnly && detail?.employeeCode ? (
            <Field label="Employee code">
              <Input readOnly className="bg-muted/50" value={detail.employeeCode} />
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Position" required>
            <Select
              value={position}
              onValueChange={(v) => !readOnly && setPosition(v as EmployeePosition)}
              disabled={readOnly}
            >
              <SelectTrigger className="h-10 w-full">
                <SelectValue placeholder="Select position" />
              </SelectTrigger>
              <SelectContent>
                {employeePositionOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Hire date" required>
            <Input
              readOnly={readOnly}
              type={readOnly ? "text" : "date"}
              value={readOnly ? formatDateOnly(hireDate) : hireDate}
              onChange={(e) => setHireDate(e.target.value)}
            />
          </Field>
          </div>
          <Field label="Shifts" required>
            {readOnly ? (
              <ul className="rounded-lg border bg-muted/40 p-3 text-sm">
                {(detail?.shifts ?? []).length ? (
                  (detail?.shifts ?? []).map((shift) => (
                    <li key={shift.id} className="py-1">
                      <span className="font-medium">{shift.name}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {formatTime12h(shift.startTime)} –{" "}
                        {formatTime12h(shift.endTime)}
                      </span>
                    </li>
                  ))
                ) : (
                  <li className="text-muted-foreground">No shifts assigned</li>
                )}
              </ul>
            ) : !gender ? (
              <p className="text-sm text-muted-foreground">Select gender first.</p>
            ) : filteredShifts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No active shifts for this gender.</p>
            ) : (
              <ul className="flex flex-row flex-nowrap items-center gap-6 overflow-x-auto rounded-lg border p-3">
                {filteredShifts.map((shift) => {
                  const checked = shiftIds.includes(shift.id);
                  return (
                    <li key={shift.id} className="flex shrink-0 items-center gap-2.5">
                      <Checkbox
                        id={`employee-shift-${shift.id}`}
                        checked={checked}
                        onCheckedChange={(value) =>
                          toggleShift(shift.id, value === true)
                        }
                      />
                      <Label
                        htmlFor={`employee-shift-${shift.id}`}
                        className="grid gap-0.5 font-normal"
                      >
                        <span className="font-medium">{shift.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatTime12h(shift.startTime)} –{" "}
                          {formatTime12h(shift.endTime)}
                        </span>
                      </Label>
                    </li>
                  );
                })}
              </ul>
            )}
            {!readOnly ? (
              <p className="text-xs text-muted-foreground">
                An employee can cover more than one shift.
              </p>
            ) : null}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Branch" required>
            {readOnly ? (
              <Input readOnly value={detail?.branch?.branchName ?? "—"} className="bg-muted/50" />
            ) : (
              <BranchSelect
                value={branchId}
                onValueChange={setBranchId}
                includeBranch={detail?.branch ?? null}
              />
            )}
          </Field>
          <Field label="Status">
            <Select
              value={status}
              onValueChange={(v) => !readOnly && setStatus(v as RecordStatus)}
              disabled={readOnly}
            >
              <SelectTrigger className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {recordStatusOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          </div>
        </div>

        <SectionTitle className="mt-6">Salary information</SectionTitle>
        <div className="mt-4 grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Monthly salary" required={formMode === "create"}>
              <Input
                readOnly={formMode !== "create"}
                type={formMode === "create" ? "number" : "text"}
                min={formMode === "create" ? "0.01" : undefined}
                step={formMode === "create" ? "0.01" : undefined}
                className={formMode === "create" ? undefined : "bg-muted/50"}
                value={formMode === "create" ? salary : formatUsd(salary)}
                onChange={(e) => setSalary(e.target.value)}
              />
            </Field>
            <Field label="Salary effective date" required={formMode === "create"}>
              <Input
                readOnly={formMode !== "create"}
                type={formMode === "create" ? "date" : "text"}
                className={formMode === "create" ? undefined : "bg-muted/50"}
                value={
                  formMode === "create"
                    ? salaryEffectiveDate
                    : formatDateOnly(salaryEffectiveDate)
                }
                onChange={(e) => setSalaryEffectiveDate(e.target.value)}
              />
            </Field>
          </div>
          {formMode !== "create" ? (
            <p className="text-xs text-muted-foreground">
              Use the Salary action to change pay and view history.
            </p>
          ) : null}
        </div>
      </GymFormDialog>

      <EmployeeSalaryDialog
        open={salaryOpen}
        onOpenChange={setSalaryOpen}
        employee={detail}
        onUpdated={(e) => {
          setDetail(e);
          void load();
        }}
      />
    </div>
  );
}

function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h3 className={`text-xs font-semibold uppercase tracking-wide text-muted-foreground ${className ?? ""}`}>
      {children}
    </h3>
  );
}

function FilterSelect({
  value,
  onChange,
  allLabel,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  allLabel: string;
  options: { label: string; value: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 min-w-[8.5rem] max-w-[11rem] rounded-lg bg-background text-xs">
        <SelectValue placeholder={allLabel}>
          {(selected) => {
            if (!selected || selected === "ALL") return allLabel;
            return options.find((o) => o.value === selected)?.label ?? allLabel;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="ALL">{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
        {hint ? <span className="font-normal text-muted-foreground"> ({hint})</span> : null}
      </Label>
      {children}
    </div>
  );
}