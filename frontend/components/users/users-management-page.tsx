"use client";

import * as React from "react";
import { FingerprintIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { roleApi, userApi } from "@/api";
import type { GymUser, RecordStatus, Role } from "@/api/types";
import { StaffFingerprintEnrollPanel } from "@/components/biometric/staff-fingerprint-enroll-panel";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { GymConfirmDialog } from "@/components/gym/gym-confirm-dialog";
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

type RegisteredUser = {
  id: string;
  fullName: string;
  username: string | null;
};

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone: "default" | "danger";
  run: () => Promise<void>;
};

function biometricLabel(row: GymUser) {
  if (row.biometricStatus === "ENROLLED") return "Enabled";
  if (row.biometricStatus === "DISABLED") return "Disabled";
  return "Not enrolled";
}

export function UsersManagementPage() {
  const [rows, setRows] = React.useState<GymUser[]>([]);
  const [roles, setRoles] = React.useState<Role[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [roleFilter, setRoleFilter] = React.useState("ALL");

  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<FormMode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [registeredUser, setRegisteredUser] = React.useState<RegisteredUser | null>(null);
  const [fingerprintDone, setFingerprintDone] = React.useState(false);
  const [confirmState, setConfirmState] = React.useState<ConfirmState | null>(null);
  const [confirming, setConfirming] = React.useState(false);

  const [fullName, setFullName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [roleId, setRoleId] = React.useState("");
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");

  function askConfirm(next: ConfirmState) {
    setConfirmState(next);
  }

  async function runConfirm() {
    if (!confirmState) return;
    setConfirming(true);
    try {
      await confirmState.run();
      setConfirmState(null);
    } finally {
      setConfirming(false);
    }
  }

  React.useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, statusFilter, roleFilter, pageSize]);

  React.useEffect(() => {
    roleApi
      .list({ page: 1, pageSize: 100 })
      .then((list) => setRoles(list.items))
      .catch(() => setRoles([]));
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (statusFilter !== "ALL") params.status = statusFilter;
      if (roleFilter !== "ALL") params.roleId = roleFilter;
      const list = await userApi.list(params);
      setRows(list.items);
      setTotal(list.meta.total);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [pageIndex, pageSize, searchDebounced, statusFilter, roleFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  function resetForm() {
    setFullName("");
    setUsername("");
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setRoleId(roles[0]?.id ?? "");
    setStatus("ACTIVE");
    setActiveId(null);
  }

  function closeDialog() {
    setFormOpen(false);
    setRegisteredUser(null);
    setFingerprintDone(false);
  }

  function openCreate() {
    resetForm();
    setRegisteredUser(null);
    setFingerprintDone(false);
    setFormMode("create");
    setFormOpen(true);
  }

  async function openUser(id: string, mode: FormMode) {
    try {
      const user = await userApi.getById(id);
      setRegisteredUser(null);
      setFingerprintDone(false);
      setActiveId(id);
      setFullName(user.fullName);
      setUsername(user.username ?? "");
      setEmail(user.email);
      setRoleId(user.roleId);
      setStatus(user.status);
      setPassword("");
      setConfirmPassword("");
      setFormMode(mode);
      setFormOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load user");
    }
  }

  async function finishEnrollmentDialog() {
    closeDialog();
    await load();
  }

  async function saveForm() {
    if (!fullName.trim() || !username.trim() || !email.trim() || !roleId) {
      toast.error("Name, username, email, and role are required");
      return;
    }
    if (formMode === "create" && password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (password && password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    setSaving(true);
    try {
      if (formMode === "create") {
        const created = await userApi.create({
          fullName: fullName.trim(),
          username: username.trim(),
          email: email.trim(),
          password,
          confirmPassword,
          roleId,
          status,
        });
        toast.success("User registered");
        await load();
        // Fingerprint modal only after create, and only for ACTIVE users.
        if (created.status === "ACTIVE") {
          setRegisteredUser({
            id: created.id,
            fullName: created.fullName,
            username: created.username ?? username.trim(),
          });
          setFingerprintDone(false);
          return;
        }
        setFormOpen(false);
        return;
      }
      if (activeId) {
        const previous = rows.find((r) => r.id === activeId);
        const hasFingerprint =
          previous?.biometricStatus === "ENROLLED" ||
          previous?.biometricStatus === "DISABLED";
        const statusChanged = previous && previous.status !== status;
        const payload = {
          fullName: fullName.trim(),
          username: username.trim(),
          email: email.trim(),
          roleId,
          status,
          ...(password ? { password, confirmPassword } : {}),
        };

        const applyUpdate = async () => {
          await userApi.update(activeId, payload);
          toast.success(
            statusChanged && hasFingerprint && status === "INACTIVE"
              ? "User updated — fingerprint remove queued"
              : statusChanged && hasFingerprint && status === "ACTIVE"
                ? "User updated — fingerprint restore queued"
                : "User updated"
          );
          setFormOpen(false);
          await load();
          if (statusChanged && hasFingerprint) {
            window.setTimeout(() => void load(), 4000);
          }
        };

        if (statusChanged && hasFingerprint && status === "INACTIVE") {
          setSaving(false);
          askConfirm({
            title: "Deactivate user",
            description: `Deactivate ${fullName.trim()}? Their fingerprint will be removed from the device (backup kept for restore).`,
            confirmLabel: "Deactivate",
            tone: "danger",
            run: applyUpdate,
          });
          return;
        }
        if (
          statusChanged &&
          hasFingerprint &&
          status === "ACTIVE" &&
          previous?.status === "INACTIVE"
        ) {
          setSaving(false);
          askConfirm({
            title: "Activate user",
            description: `Activate ${fullName.trim()}? Their fingerprint will be restored to the device.`,
            confirmLabel: "Activate",
            tone: "default",
            run: applyUpdate,
          });
          return;
        }

        await applyUpdate();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function toggleStatus(row: GymUser) {
    const next: RecordStatus = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const hasFingerprint =
      row.biometricStatus === "ENROLLED" || row.biometricStatus === "DISABLED";
    const deactivating = next === "INACTIVE";
    askConfirm({
      title: deactivating ? "Deactivate user" : "Activate user",
      description: deactivating
        ? hasFingerprint
          ? `Deactivate ${row.fullName}? Their fingerprint will be removed from the device (backup kept for restore).`
          : `Deactivate ${row.fullName}?`
        : hasFingerprint
          ? `Activate ${row.fullName}? Their fingerprint will be restored to the device.`
          : `Activate ${row.fullName}?`,
      confirmLabel: deactivating ? "Deactivate" : "Activate",
      tone: deactivating ? "danger" : "default",
      run: async () => {
        try {
          await userApi.update(row.id, { status: next });
          toast.success(
            deactivating && hasFingerprint
              ? "Status updated — fingerprint remove queued"
              : !deactivating && hasFingerprint
                ? "Status updated — fingerprint restore queued"
                : "Status updated"
          );
          await load();
          if (hasFingerprint) {
            window.setTimeout(() => void load(), 4000);
          }
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Status update failed");
        }
      },
    });
  }

  function remove(row: GymUser) {
    askConfirm({
      title: "Delete user",
      description: `Delete user ${row.fullName}? This cannot be undone.`,
      confirmLabel: "Delete",
      tone: "danger",
      run: async () => {
        try {
          await userApi.delete(row.id);
          toast.success("User deleted");
          await load();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Delete failed");
        }
      },
    });
  }

  function openEnroll(row: GymUser) {
    if (row.status !== "ACTIVE") {
      toast.error("Activate the user before enrolling a fingerprint");
      return;
    }
    setFingerprintDone(false);
    setRegisteredUser({
      id: row.id,
      fullName: row.fullName,
      username: row.username ?? null,
    });
    setFormMode("create");
    setFormOpen(true);
  }

  const columns = React.useMemo<GymDataTableColumn<GymUser>[]>(
    () => [
      {
        id: "name",
        header: "Full name",
        accessor: (r) => r.fullName,
        headerClassName: "w-[12%]",
        cellClassName: "max-w-[10rem]",
        cell: (r) => (
          <span className="block truncate" title={r.fullName}>
            {r.fullName}
          </span>
        ),
      },
      {
        id: "username",
        header: "Username",
        accessor: (r) => r.username || "—",
        headerClassName: "w-[9%]",
        cellClassName: "max-w-[7rem]",
        cell: (r) => (
          <span className="block truncate" title={r.username ?? undefined}>
            {r.username || "—"}
          </span>
        ),
      },
      {
        id: "email",
        header: "Email",
        accessor: (r) => r.email,
        headerClassName: "w-[16%]",
        cellClassName: "max-w-[14rem] pr-4",
        cell: (r) => (
          <span className="block truncate" title={r.email}>
            {r.email}
          </span>
        ),
      },
      {
        id: "role",
        header: "Role",
        accessor: (r) => r.role?.name ?? "",
        headerClassName: "w-[10%] pl-2",
        cellClassName: "pl-2 whitespace-nowrap",
        cell: (r) => r.role?.name ?? "—",
      },
      {
        id: "status",
        header: "Status",
        accessor: (r) => r.status,
        headerClassName: "w-[8%]",
        cell: (r) => <RecordStatusBadge status={r.status} />,
      },
      {
        id: "biometricStatus",
        header: "Biometric",
        accessor: (r) => biometricLabel(r),
        headerClassName: "w-[9%]",
        cell: (r) => {
          const label = biometricLabel(r);
          const tone =
            label === "Enabled"
              ? "bg-[#062175]/10 text-[#062175]"
              : label === "Disabled"
                ? "bg-amber-100 text-amber-800"
                : "bg-muted text-muted-foreground";
          return (
            <span
              className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}
            >
              {label}
            </span>
          );
        },
      },
      {
        id: "created",
        header: "Created date",
        accessor: (r) => r.createdAt,
        headerClassName: "w-[9%]",
        cellClassName: "whitespace-nowrap",
        cell: (r) => formatDateOnly(r.createdAt),
      },
    ],
    []
  );

  const readOnly = formMode === "view";
  const showEnrollment = Boolean(registeredUser);

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <GymDataTable
        title="Users"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        tableMinWidth="1100px"
        searchPlaceholder="Search by name, username, or email…"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        addLabel="Register user"
        onAdd={openCreate}
        canView
        canEdit
        canToggleStatus
        canDelete
        onView={(r) => void openUser(r.id, "view")}
        onEdit={(r) => void openUser(r.id, "edit")}
        onToggleStatus={(r) => void toggleStatus(r)}
        onDelete={(r) => void remove(r)}
        extraActions={(r) => {
          const enrolled = r.biometricStatus === "ENROLLED";
          const canEnroll =
            r.status === "ACTIVE" &&
            (r.canEnrollFingerprint === true ||
              r.biometricStatus === "NOT_ENROLLED" ||
              !r.biometricStatus);
          if (enrolled) {
            return (
              <button
                type="button"
                className="inline-flex size-8 items-center justify-center rounded-md border border-[#062175]/30 bg-[#062175]/10 text-[#062175]"
                aria-label="Fingerprint enrolled and enabled"
                title="Fingerprint enabled"
                disabled
              >
                <FingerprintIcon className="size-4" />
              </button>
            );
          }
          if (canEnroll) {
            return (
              <button
                type="button"
                onClick={() => openEnroll(r)}
                className="inline-flex size-8 items-center justify-center rounded-md border border-violet-200 bg-violet-50 text-violet-700 transition-colors hover:bg-violet-100"
                aria-label="Enroll fingerprint"
                title="Enroll fingerprint"
              >
                <FingerprintIcon className="size-4" />
              </button>
            );
          }
          return (
            <button
              type="button"
              className="inline-flex size-8 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-700"
              aria-label="Fingerprint disabled"
              title={
                r.biometricStatus === "DISABLED"
                  ? "Fingerprint disabled — activate user to restore"
                  : "Fingerprint enrollment unavailable"
              }
              disabled
            >
              <FingerprintIcon className="size-4" />
            </button>
          );
        }}
        emptyMessage="No users found."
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
          <div className="flex flex-wrap gap-2">
            <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v ?? "ALL")}>
              <SelectTrigger className="h-9 min-w-[9rem] rounded-lg bg-background text-xs">
                <SelectValue placeholder="All roles">
                  {(selected) => {
                    if (!selected || selected === "ALL") return "All roles";
                    return roles.find((role) => role.id === selected)?.name ?? "All roles";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All roles</SelectItem>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "ALL")}>
              <SelectTrigger className="h-9 min-w-[8.5rem] rounded-lg bg-background text-xs">
                <SelectValue placeholder="All status" />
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
          </div>
        }
      />

      {showEnrollment && registeredUser ? (
        <GymFormDialog
          open={formOpen}
          onOpenChange={(open) => {
            if (!open) void finishEnrollmentDialog();
          }}
          size="xl"
          dismissOnOutsideClick={false}
          title="Fingerprint enrollment"
          description="Registration is saved. Place the staff member's thumb on the ZKTeco scanner."
          footer={
            <Button type="button" variant="outline" onClick={() => void finishEnrollmentDialog()}>
              {fingerprintDone ? "Done" : "Skip for now"}
            </Button>
          }
        >
          <StaffFingerprintEnrollPanel
            userId={registeredUser.id}
            userName={registeredUser.fullName}
            username={registeredUser.username}
            onStateChange={(state) => {
              if (state === "completed") {
                setFingerprintDone(true);
                void load();
              }
            }}
          />
        </GymFormDialog>
      ) : (
        <GymFormDialog
          open={formOpen}
          onOpenChange={(open) => {
            if (!open) closeDialog();
            else setFormOpen(true);
          }}
          size="lg"
          dismissOnOutsideClick={false}
          title={
            formMode === "create"
              ? "Register user"
              : formMode === "edit"
                ? "Edit user"
                : "User details"
          }
          footer={
            readOnly ? (
              <div className="flex justify-end gap-3">
                <Button variant="outline" onClick={closeDialog}>
                  Close
                </Button>
                {activeId ? (
                  <Button variant="outline" onClick={() => void openUser(activeId, "edit")}>
                    Edit
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <Button variant="outline" onClick={closeDialog} disabled={saving}>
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
            <Field label="Full name" required>
              <Input readOnly={readOnly} value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <Field label="Username" required>
              <Input
                readOnly={readOnly}
                autoComplete="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </Field>
            <Field label="Email" required>
              <Input readOnly={readOnly} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Role" required>
              <Select
                value={roleId}
                onValueChange={(v) => v && setRoleId(v)}
                disabled={readOnly}
              >
                <SelectTrigger className="h-10 w-full">
                  <SelectValue placeholder="Select role">
                    {(selected) =>
                      selected
                        ? (roles.find((role) => role.id === selected)?.name ?? null)
                        : null
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Status">
              <Select
                value={status}
                onValueChange={(v) => v && setStatus(v as RecordStatus)}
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
            {readOnly ? null : (
              <>
                <Field label={formMode === "create" ? "Password" : "New password"} required={formMode === "create"}>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={formMode === "edit" ? "Leave blank to keep the current password" : ""}
                  />
                </Field>
                <Field label="Confirm password" required={formMode === "create" || password.length > 0}>
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </Field>
              </>
            )}
          </div>
        </GymFormDialog>
      )}

      <GymConfirmDialog
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open && !confirming) setConfirmState(null);
        }}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        confirming={confirming}
        onConfirm={() => void runConfirm()}
      />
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
