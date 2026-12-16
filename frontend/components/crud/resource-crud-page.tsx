"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { Button } from "@/components/ui/button";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import {
  ResourceFormFields,
  ResourceViewFields,
} from "@/components/gym/resource-form-field";
import type { FieldConfig, ResourceConfig } from "@/lib/resources/types";

function formatCell(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  const text = String(value);
  return text.length > 48 ? `${text.slice(0, 48)}…` : text;
}

function buildPayload(
  fields: FieldConfig[],
  values: Record<string, string>,
  mode: "create" | "edit"
) {
  const payload: Record<string, unknown> = {};

  for (const field of fields) {
    if (mode === "create" && field.hideOnCreate) continue;
    if (field.readOnly) continue;
    const raw = values[field.key]?.trim() ?? "";
    if (!raw) {
      if (field.required) payload[field.key] = raw;
      continue;
    }
    if (field.type === "number") payload[field.key] = Number(raw);
    else if (field.type === "date") payload[field.key] = new Date(raw).toISOString();
    else payload[field.key] = raw;
  }

  return payload;
}

export function ResourceCrudPage({ config }: { config: ResourceConfig }) {
  const [rows, setRows] = React.useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"create" | "edit" | "view">("create");
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [formValues, setFormValues] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [dynamicOptions, setDynamicOptions] = React.useState<
    Record<string, FieldConfig["options"]>
  >({});

  const tableFields = config.fields.filter((f) => f.showInTable);

  const columns = React.useMemo<GymDataTableColumn<Record<string, unknown>>[]>(
    () =>
      tableFields.map((field) => ({
        id: field.key,
        header: field.label,
        accessor: (row) => formatCell(row[field.key]),
        cell: (row) => (
          <span className="text-foreground">{formatCell(row[field.key])}</span>
        ),
      })),
    [tableFields]
  );

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await config.list();
      setRows(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [config]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    let cancelled = false;
    async function loadFieldOptions() {
      const loaders = config.fields.filter((f) => f.loadOptions);
      if (loaders.length === 0) return;
      const entries = await Promise.all(
        loaders.map(async (field) => {
          try {
            const options = await field.loadOptions!();
            return [field.key, options] as const;
          } catch {
            return [field.key, []] as const;
          }
        })
      );
      if (!cancelled) {
        setDynamicOptions(Object.fromEntries(entries));
      }
    }
    void loadFieldOptions();
    return () => {
      cancelled = true;
    };
  }, [config.fields]);

  function setRowFormValues(row: Record<string, unknown>) {
    const values: Record<string, string> = {};
    for (const field of config.fields) {
      const v = row[field.key];
      if (v == null) values[field.key] = "";
      else if (field.type === "date" && typeof v === "string")
        values[field.key] = v.slice(0, 10);
      else values[field.key] = String(v);
    }
    setFormValues(values);
  }

  function openCreate() {
    setMode("create");
    setEditingId(null);
    const initial: Record<string, string> = {};
    for (const field of config.fields) {
      if (field.hideOnCreate) continue;
      if (field.type === "select") initial[field.key] = "";
    }
    setFormValues(initial);
    setSheetOpen(true);
  }

  function openView(row: Record<string, unknown>) {
    setMode("view");
    setEditingId(String(row.id));
    setRowFormValues(row);
    setSheetOpen(true);
  }

  function openEdit(row: Record<string, unknown>) {
    const id = String(row.id);
    setMode("edit");
    setEditingId(id);
    setRowFormValues(row);
    setSheetOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "view") return;
    setSaving(true);
    try {
      const activeFields = config.fields.filter((field) => {
        if (mode === "create") return !field.hideOnCreate;
        return !field.hideOnEdit;
      });
      const payload = buildPayload(activeFields, formValues, mode);
      if (mode === "create") {
        if (!config.create) return;
        await config.create(payload);
        toast.success("Created successfully");
      } else if (editingId && config.update) {
        await config.update(editingId, payload);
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

  async function handleDelete(row: Record<string, unknown>) {
    const id = String(row.id);
    if (!config.remove) return;
    if (!window.confirm("Delete this record?")) return;
    try {
      await config.remove(id);
      toast.success("Deleted");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }

  const formFields = config.fields.filter((field) => {
    if (mode === "create") return !field.hideOnCreate;
    if (mode === "edit") return !field.hideOnEdit || Boolean(field.readOnly);
    if (field.type === "select" && field.hideOnEdit) return false;
    return (
      field.showInTable === true ||
      Boolean(field.readOnly) ||
      !field.hideOnCreate
    );
  });

  const addLabel = `Add ${config.title.replace(/s$/i, "")}`;

  const searchPlaceholder = `Search ${config.title.toLowerCase()}…`;

  const dialogDescription =
    mode === "edit" && config.id === "membership-plan-prices"
      ? "Update the monthly rate. Changes are logged in Price History."
      : mode === "create" && config.id === "membership-plan-prices"
        ? "Link a membership plan with a training type and set the monthly price."
        : config.description;

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <GymDataTable
        title={config.title}
        description={config.description}
        data={rows}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={loading}
        searchPlaceholder={searchPlaceholder}
        addLabel={addLabel}
        onAdd={
          config.canCreate && config.create ? () => openCreate() : undefined
        }
        canView
        canEdit={Boolean(config.canEdit && config.update)}
        canDelete={Boolean(config.canDelete && config.remove)}
        onView={openView}
        onEdit={openEdit}
        onDelete={(row) => void handleDelete(row)}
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
      />

      <GymFormDialog
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        size={config.id === "membership-plan-prices" ? "lg" : "md"}
        title={
          mode === "create"
            ? `Add ${config.title.replace(/s$/i, "")}`
            : mode === "edit"
              ? `Edit ${config.title.replace(/s$/i, "")}`
              : `View ${config.title.replace(/s$/i, "")}`
        }
        description={dialogDescription}
        footer={
          mode === "view" ? (
            <Button type="button" variant="outline" onClick={() => setSheetOpen(false)}>
              Close
            </Button>
          ) : (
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
                form="resource-crud-form"
                disabled={saving}
              >
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </>
          )
        }
      >
        {mode === "view" ? (
          <ResourceViewFields fields={formFields} values={formValues} />
        ) : (
          <form id="resource-crud-form" onSubmit={handleSave}>
            <ResourceFormFields
              fields={formFields}
              values={formValues}
              dynamicOptions={dynamicOptions}
              onChange={(key, value) =>
                setFormValues((prev) => ({ ...prev, [key]: value }))
              }
            />
          </form>
        )}
      </GymFormDialog>
    </div>
  );
}