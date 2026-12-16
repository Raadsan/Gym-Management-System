"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { shiftApi } from "@/api";
import type { Gender, RecordStatus, Shift } from "@/api/types";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { RecordStatusBadge } from "@/components/gym-setup/record-status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { genderOptions, recordStatusOptions } from "@/lib/form-options";
import { formatTime12h, isValidTimeRange } from "@/lib/gym-setup/format";

type Mode = "create" | "edit" | "view";

export function ShiftsPage() {
  const [allRows, setAllRows] = React.useState<Shift[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [genderFilter, setGenderFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [mode, setMode] = React.useState<Mode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [name, setName] = React.useState("");
  const [gender, setGender] = React.useState<Gender>("MALE");
  const [startTime, setStartTime] = React.useState("06:00");
  const [endTime, setEndTime] = React.useState("09:00");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await shiftApi.list();
      setAllRows(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const rows = React.useMemo(() => {
    return allRows.filter((r) => {
      if (genderFilter !== "ALL" && r.gender !== genderFilter) return false;
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      return true;
    });
  }, [allRows, genderFilter, statusFilter]);

  function openCreate() {
    setMode("create");
    setActiveId(null);
    setName("");
    setGender("MALE");
    setStartTime("06:00");
    setEndTime("09:00");
    setDescription("");
    setStatus("ACTIVE");
    setSheetOpen(true);
  }

  function openRow(row: Shift, nextMode: Mode) {
    setMode(nextMode);
    setActiveId(row.id);
    setName(row.name);
    setGender(row.gender);
    setStartTime(row.startTime);
    setEndTime(row.endTime);
    setDescription(row.description ?? "");
    setStatus(row.status);
    setSheetOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "view") return;
    if (!name.trim()) {
      toast.error("Shift name is required");
      return;
    }
    if (!isValidTimeRange(startTime, endTime)) {
      toast.error("Start time must be before end time");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        gender,
        startTime,
        endTime,
        description: description.trim() || undefined,
        status,
      };
      if (mode === "create") {
        await shiftApi.create(body);
        toast.success("Shift created");
      } else if (activeId) {
        await shiftApi.update(activeId, body);
        toast.success("Shift updated");
      }
      setSheetOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: Shift) {
    const next = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const label = next === "ACTIVE" ? "activate" : "deactivate";
    if (!window.confirm(`${label.charAt(0).toUpperCase() + label.slice(1)} “${row.name}”?`))
      return;
    try {
      await shiftApi.setStatus(row.id, next);
      toast.success("Status updated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status update failed");
    }
  }

  async function remove(row: Shift) {
    if (!window.confirm(`Delete shift “${row.name}”?`)) return;
    try {
      await shiftApi.delete(row.id);
      toast.success("Deleted");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }

  const columns = React.useMemo<GymDataTableColumn<Shift>[]>(
    () => [
      {
        id: "name",
        header: "Shift",
        headerClassName: "w-[26%]",
        accessor: (r) => r.name,
        cell: (r) => <span className="font-medium text-foreground">{r.name}</span>,
      },
      {
        id: "gender",
        header: "Gender",
        headerClassName: "w-[12%]",
        accessor: (r) => r.gender,
        cell: (r) => (r.gender === "MALE" ? "Male" : "Female"),
      },
      {
        id: "startTime",
        header: "Start",
        headerClassName: "w-[14%]",
        accessor: (r) => r.startTime,
        cell: (r) => formatTime12h(r.startTime),
      },
      {
        id: "endTime",
        header: "End",
        headerClassName: "w-[14%]",
        accessor: (r) => r.endTime,
        cell: (r) => formatTime12h(r.endTime),
      },
      {
        id: "status",
        header: "Status",
        headerClassName: "w-[14%]",
        accessor: (r) => r.status,
        cell: (r) => <RecordStatusBadge status={r.status} />,
      },
    ],
    []
  );

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <GymDataTable
        title="Shifts"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search shifts…"
        addLabel="Add Shift"
        onAdd={openCreate}
        onView={(r) => openRow(r, "view")}
        onEdit={(r) => openRow(r, "edit")}
        onDelete={(row) => void remove(row)}
        canView
        canEdit
        canDelete
        headerAction={
          <Button
            variant="outline"
            size="sm"
            className="h-10"
            onClick={() => void load()}
          >
            <RefreshCwIcon className="size-4" />
            Refresh
          </Button>
        }
        toolbar={
          <>
            <Select value={genderFilter} onValueChange={setGenderFilter}>
              <SelectTrigger className="h-9 w-[132px] rounded-lg bg-background">
                <SelectValue placeholder="Gender" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All genders</SelectItem>
                {genderOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-9 w-[140px] rounded-lg bg-background">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                {recordStatusOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />

      <GymFormDialog
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={
          mode === "create"
            ? "Add Shift"
            : mode === "edit"
              ? "Edit Shift"
              : "Shift Details"
        }
        footer={
          mode === "view" ? undefined : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSheetOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" form="shift-form" disabled={saving}>
                {saving ? "Saving…" : "Save"}
              </Button>
            </>
          )
        }
      >
        {mode === "view" ? (
            <dl className="flex flex-col gap-4 px-4 py-4 text-sm">
              <Detail label="Shift Name" value={name} />
              <Detail label="Gender" value={gender === "MALE" ? "Male" : "Female"} />
              <Detail label="Start" value={formatTime12h(startTime)} />
              <Detail label="End" value={formatTime12h(endTime)} />
              <Detail label="Description" value={description || "—"} />
              <div>
                <dt className="text-xs font-medium uppercase text-muted-foreground">Status</dt>
                <dd className="mt-1">
                  <RecordStatusBadge status={status} />
                </dd>
              </div>
              {activeId ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const row = allRows.find((r) => r.id === activeId);
                    if (row) void toggleStatus(row);
                  }}
                >
                  Toggle active / inactive
                </Button>
              ) : null}
            </dl>
          ) : (
            <form
              id="shift-form"
              className="flex flex-col gap-4 px-4 py-4"
              onSubmit={save}
            >
              <Field label="Shift Name" required>
                <Input value={name} required onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Gender" required>
                <Select value={gender} onValueChange={(v) => setGender(v as Gender)}>
                  <SelectTrigger>
                    <SelectValue />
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
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start Time" required>
                  <Input
                    type="time"
                    value={startTime}
                    required
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </Field>
                <Field label="End Time" required>
                  <Input
                    type="time"
                    value={endTime}
                    required
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Description">
                <textarea
                  className="min-h-20 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </Field>
              <Field label="Status">
                <Select value={status} onValueChange={(v) => setStatus(v as RecordStatus)}>
                  <SelectTrigger>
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
            </form>
          )}
      </GymFormDialog>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-foreground">{value}</dd>
    </div>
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