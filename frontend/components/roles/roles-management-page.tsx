"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { roleApi } from "@/api";
import type { RecordStatus, Role } from "@/api/types";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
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
import { formatDateOnly } from "@/lib/format-date";
import { recordStatusOptions } from "@/lib/form-options";

type FormMode = "create" | "edit" | "view";

export function RolesManagementPage() {
  const [rows, setRows] = React.useState<Role[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");

  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<FormMode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [detail, setDetail] = React.useState<Role | null>(null);

  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");

  React.useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, statusFilter, pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (statusFilter !== "ALL") params.status = statusFilter;

      const list = await roleApi.list(params);
      setRows(list.items);
      setTotal(list.meta.total);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load roles");
    } finally {
      setLoading(false);
    }
  }, [pageIndex, pageSize, searchDebounced, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  function resetForm() {
    setName("");
    setDescription("");
    setStatus("ACTIVE");
    setDetail(null);
    setActiveId(null);
  }

  function openCreate() {
    resetForm();
    setFormMode("create");
    setFormOpen(true);
  }

  async function openRole(id: string, mode: FormMode) {
    try {
      const role = await roleApi.getById(id);
      setActiveId(id);
      setDetail(role);
      setName(role.name);
      setDescription(role.description ?? "");
      setStatus(role.status);
      setFormMode(mode);
      setFormOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load role");
    }
  }

  async function saveForm() {
    if (formMode === "view" || saving) return;
    if (!name.trim()) {
      toast.error("Role name is required");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        description: description.trim() || null,
        status,
      };
      if (formMode === "create") {
        await roleApi.create(body);
        toast.success("Role registered");
      } else if (formMode === "edit" && activeId) {
        const updated = await roleApi.update(activeId, body);
        setDetail(updated);
        toast.success("Role updated");
      }
      setFormOpen(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: Role) {
    if (!window.confirm(`Delete role "${row.name}"?`)) return;
    try {
      await roleApi.delete(row.id);
      toast.success("Role deleted");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  const columns = React.useMemo<GymDataTableColumn<Role>[]>(
    () => [
      {
        id: "name",
        header: "Role name",
        accessor: (r) => r.name,
        headerClassName: "w-[22%]",
      },
      {
        id: "description",
        header: "Description",
        accessor: (r) => r.description ?? "",
        cell: (r) => r.description?.trim() || "—",
        headerClassName: "w-[32%]",
      },
      {
        id: "users",
        header: "Users",
        accessor: (r) => String(r._count?.users ?? 0),
        headerClassName: "w-[8%]",
      },
      {
        id: "status",
        header: "Status",
        accessor: (r) => r.status,
        cell: (r) => <RecordStatusBadge status={r.status} />,
        headerClassName: "w-[12%]",
      },
      {
        id: "created",
        header: "Created date",
        accessor: (r) => r.createdAt,
        cell: (r) => formatDateOnly(r.createdAt),
        headerClassName: "w-[16%]",
      },
    ],
    []
  );

  const readOnly = formMode === "view";

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <GymDataTable
        title="Roles"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search by role name…"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        addLabel="Register role"
        onAdd={openCreate}
        canView
        canEdit
        canDelete
        onView={(r) => void openRole(r.id, "view")}
        onEdit={(r) => void openRole(r.id, "edit")}
        onDelete={(r) => void remove(r)}
        emptyMessage="No roles found."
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
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 min-w-[8.5rem] rounded-lg bg-background text-xs">
              <SelectValue placeholder="All status">
                {(selected) => {
                  if (!selected || selected === "ALL") return "All status";
                  return (
                    recordStatusOptions.find((o) => o.value === selected)?.label ??
                    "All status"
                  );
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All status</SelectItem>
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
        open={formOpen}
        onOpenChange={setFormOpen}
        size="lg"
        dismissOnOutsideClick={false}
        title={
          formMode === "create"
            ? "Register role"
            : formMode === "edit"
              ? "Edit role"
              : "Role details"
        }
        footer={
          readOnly ? (
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Close
              </Button>
              {activeId ? (
                <Button variant="outline" onClick={() => void openRole(activeId, "edit")}>
                  Edit
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button disabled={saving} onClick={() => void saveForm()}>
                {saving ? "Saving…" : formMode === "create" ? "Register" : "Save"}
              </Button>
            </>
          )
        }
      >
        <div className="grid gap-4">
          <Field label="Role name" required>
            <Input
              readOnly={readOnly}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Description">
            <textarea
              readOnly={readOnly}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 read-only:bg-muted/50"
            />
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
          {readOnly && detail ? (
            <div className="grid gap-2 rounded-lg border bg-muted/30 p-4 text-sm">
              <p>
                <span className="text-muted-foreground">Status: </span>
                <RecordStatusBadge status={detail.status} />
              </p>
              <p>
                <span className="text-muted-foreground">Created: </span>
                {formatDateOnly(detail.createdAt)}
              </p>
              <p>
                <span className="text-muted-foreground">Updated: </span>
                {formatDateOnly(detail.updatedAt)}
              </p>
            </div>
          ) : null}
        </div>
      </GymFormDialog>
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
