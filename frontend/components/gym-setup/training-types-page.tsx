"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { trainingTypeApi } from "@/api";
import type { RecordStatus, TrainingType } from "@/api/types";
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
import { recordStatusOptions } from "@/lib/form-options";

type Mode = "create" | "edit" | "view";

export function TrainingTypesPage() {
  const [allRows, setAllRows] = React.useState<TrainingType[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [mode, setMode] = React.useState<Mode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await trainingTypeApi.list();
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
    if (statusFilter === "ALL") return allRows;
    return allRows.filter((r) => r.status === statusFilter);
  }, [allRows, statusFilter]);

  function openCreate() {
    setMode("create");
    setActiveId(null);
    setName("");
    setDescription("");
    setStatus("ACTIVE");
    setSheetOpen(true);
  }

  function openRow(row: TrainingType, nextMode: Mode) {
    setMode(nextMode);
    setActiveId(row.id);
    setName(row.name);
    setDescription(row.description ?? "");
    setStatus(row.status);
    setSheetOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "view") return;
    if (!name.trim()) {
      toast.error("Training type name is required");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        description: description.trim() || undefined,
        status,
      };
      if (mode === "create") {
        await trainingTypeApi.create(body);
        toast.success("Created successfully");
      } else if (activeId) {
        await trainingTypeApi.update(activeId, body);
        toast.success("Updated successfully");
      }
      setSheetOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: TrainingType) {
    const next = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const label = next === "ACTIVE" ? "activate" : "deactivate";
    if (!window.confirm(`${label.charAt(0).toUpperCase() + label.slice(1)} “${row.name}”?`))
      return;
    try {
      await trainingTypeApi.setStatus(row.id, next);
      toast.success("Status updated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status update failed");
    }
  }

  async function remove(row: TrainingType) {
    if (!window.confirm("Delete this record?")) return;
    try {
      await trainingTypeApi.delete(row.id);
      toast.success("Deleted");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }

  const columns = React.useMemo<GymDataTableColumn<TrainingType>[]>(
    () => [
      {
        id: "name",
        header: "Name",
        headerClassName: "w-[22%]",
        accessor: (r) => r.name,
        cell: (r) => <span className="font-medium text-foreground">{r.name}</span>,
      },
      {
        id: "description",
        header: "Description",
        headerClassName: "w-[48%]",
        accessor: (r) => r.description ?? "",
        cell: (r) => (
          <p
            className="line-clamp-2 text-sm text-muted-foreground"
            title={r.description ?? undefined}
          >
            {r.description || "—"}
          </p>
        ),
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
        title="Training Types"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search training types…"
        addLabel="Add Training Type"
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
        }
      />

      <GymFormDialog
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={
          mode === "create"
            ? "Add Training Type"
            : mode === "edit"
              ? "Edit Training Type"
              : "View Training Type"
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
              <Button
                type="submit"
                form="training-type-form"
                disabled={saving}
              >
                {saving ? "Saving…" : "Save"}
              </Button>
            </>
          )
        }
      >
        {mode === "view" ? (
            <dl className="flex flex-col gap-4 px-4 py-4">
              <DetailField label="Name" value={name} />
              <DetailField label="Description" value={description || "—"} />
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Status
                </dt>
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
                  Activate / Deactivate
                </Button>
              ) : null}
            </dl>
          ) : (
            <form
              id="training-type-form"
              className="flex flex-col gap-4 px-4 py-4"
              onSubmit={save}
            >
              <div className="grid gap-2">
                <Label htmlFor="tt-name">
                  Training Type Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="tt-name"
                  value={name}
                  required
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Self Training"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="tt-desc">Description</Label>
                <textarea
                  id="tt-desc"
                  className="min-h-24 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label>Status</Label>
                <Select
                  value={status}
                  onValueChange={(v) => setStatus(v as RecordStatus)}
                >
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
              </div>
            </form>
          )}
      </GymFormDialog>
    </div>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}