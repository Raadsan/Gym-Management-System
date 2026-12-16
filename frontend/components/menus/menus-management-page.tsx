"use client";

import * as React from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";

import { menuApi } from "@/api";
import type { GymMenu } from "@/api/types";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

type FormMode = "create" | "edit" | "view";

type SubmenuDraft = {
  key: string;
  id?: string;
  title: string;
  url: string;
};

function emptySubmenu(): SubmenuDraft {
  return { key: crypto.randomUUID(), title: "", url: "" };
}

export function MenusManagementPage() {
  const [rows, setRows] = React.useState<GymMenu[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<FormMode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [title, setTitle] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [icon, setIcon] = React.useState("");
  const [order, setOrder] = React.useState(0);
  const [parentId, setParentId] = React.useState<string | null>(null);
  const [collapsible, setCollapsible] = React.useState(false);
  const [submenus, setSubmenus] = React.useState<SubmenuDraft[]>([]);
  const [query, setQuery] = React.useState("");
  const [pageSize, setPageSize] = React.useState(10);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      setRows(await menuApi.list());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load menus");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  function resetForm() {
    setTitle("");
    setUrl("");
    setIcon("");
    setOrder(0);
    setParentId(null);
    setCollapsible(false);
    setSubmenus([]);
    setActiveId(null);
  }

  function openCreate() {
    resetForm();
    const topLevel = rows.filter((row) => !row.parentId);
    const next = topLevel.reduce((max, row) => Math.max(max, row.order), 0) + 1;
    setOrder(next);
    setFormMode("create");
    setFormOpen(true);
  }

  async function openMenu(menu: GymMenu, mode: FormMode) {
    try {
      const detail = await menuApi.getById(menu.id);
      const children = [...(detail.children ?? [])].sort((a, b) => a.order - b.order);
      setActiveId(detail.id);
      setTitle(detail.title);
      setUrl(detail.url ?? "");
      setIcon(detail.icon ?? "");
      setOrder(detail.order ?? 0);
      setParentId(detail.parentId ?? null);
      setCollapsible(children.length > 0);
      setSubmenus(
        children.map((child) => ({
          key: child.id,
          id: child.id,
          title: child.title,
          url: child.url ?? "",
        }))
      );
      setFormMode(mode);
      setFormOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load menu");
    }
  }

  function toggleCollapsible(checked: boolean) {
    setCollapsible(checked);
    if (checked && submenus.length === 0) {
      setSubmenus([emptySubmenu()]);
    }
  }

  function updateSubmenu(key: string, patch: Partial<SubmenuDraft>) {
    setSubmenus((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item))
    );
  }

  async function saveForm() {
    if (!title.trim()) {
      toast.error("Menu title is required");
      return;
    }

    const drafts = collapsible
      ? submenus
          .map((item) => ({ ...item, title: item.title.trim(), url: item.url.trim() }))
          .filter((item) => item.title || item.url)
      : [];

    if (drafts.some((item) => !item.title)) {
      toast.error("Each submenu needs a title");
      return;
    }

    const removed = collapsible
      ? []
      : submenus.filter((item) => item.id);

    if (removed.length > 0) {
      const ok = window.confirm(
        "Turning off submenus will delete the existing submenu items. Continue?"
      );
      if (!ok) return;
    }

    setSaving(true);
    try {
      const parentBody = {
        title: title.trim(),
        url: url.trim() || null,
        icon: icon.trim() || null,
        order,
        parentId,
      };

      let savedId = activeId;
      if (formMode === "create") {
        const created = await menuApi.create(parentBody);
        savedId = created.id;
      } else if (activeId) {
        await menuApi.update(activeId, parentBody);
      }

      if (!savedId) return;

      for (const item of removed) {
        if (item.id) await menuApi.delete(item.id);
      }

      for (const [index, item] of drafts.entries()) {
        const body = {
          title: item.title,
          url: item.url || null,
          order: index + 1,
          parentId: savedId,
        };
        if (item.id) await menuApi.update(item.id, body);
        else await menuApi.create(body);
      }

      toast.success(formMode === "create" ? "Menu created" : "Menu updated");
      setFormOpen(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: GymMenu) {
    if (!window.confirm(`Delete menu "${row.title}" and its submenus?`)) return;
    try {
      await menuApi.delete(row.id);
      toast.success("Menu deleted");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  const childrenByParent = React.useMemo(() => {
    const map = new Map<string, GymMenu[]>();
    for (const row of rows) {
      if (!row.parentId) continue;
      const list = map.get(row.parentId) ?? [];
      list.push(row);
      map.set(row.parentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    }
    return map;
  }, [rows]);

  const topLevel = React.useMemo(
    () =>
      rows
        .filter((row) => !row.parentId)
        .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)),
    [rows]
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return topLevel;
    return topLevel.filter((menu) => {
      const kids = childrenByParent.get(menu.id) ?? [];
      const blob = [menu.title, menu.icon, menu.url, ...kids.flatMap((kid) => [kid.title, kid.icon, kid.url])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [topLevel, query, childrenByParent]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [query, pageSize]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(pageIndex, pageCount - 1);
  const pageRows = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const rangeFrom = filtered.length === 0 ? 0 : safePage * pageSize + 1;
  const rangeTo = Math.min(safePage * pageSize + pageSize, filtered.length);

  function toggleExpanded(id: string) {
    setExpanded((current) => ({ ...current, [id]: !current[id] }));
  }

  const readOnly = formMode === "view";
  const dialogTitle =
    formMode === "create" ? "Add New Menu" : formMode === "edit" ? "Edit Menu" : "Menu details";

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Menu Management</h2>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="h-10" onClick={() => void load()}>
            <RefreshCwIcon className="size-4" />
            Refresh
          </Button>
          <Button className="h-10 gap-2 px-4 shadow-sm" onClick={openCreate}>
            <PlusIcon className="size-4" />
            Add New
          </Button>
        </div>
      </div>

      <Card className="gap-0 overflow-hidden rounded-xl border py-0 shadow-sm">
        <div className="flex flex-col gap-3 border-b px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2 text-sm">
            <span>Show</span>
            <Select value={String(pageSize)} onValueChange={(value) => value && setPageSize(Number(value))}>
              <SelectTrigger className="h-9 w-[72px] rounded-lg bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[10, 25, 50, 100].map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span>entries</span>
          </div>
          <div className="relative w-full lg:max-w-xs">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search details..."
              className="h-10 rounded-full bg-muted/50 pl-9"
            />
          </div>
        </div>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow className="border-0 hover:bg-transparent">
                {["Title", "Icon", "URL", "Type", "Submenus", "Actions"].map((heading) => (
                  <TableHead
                    key={heading}
                    className={cn(
                      "h-11 bg-sidebar text-xs font-semibold tracking-wide text-sidebar-foreground uppercase",
                      heading === "Actions" && "text-right"
                    )}
                  >
                    {heading}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    Loading menus…
                  </TableCell>
                </TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No menus yet.
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((menu) => {
                  const kids = childrenByParent.get(menu.id) ?? [];
                  const open = Boolean(expanded[menu.id]);
                  return (
                    <React.Fragment key={menu.id}>
                      <MenuTableRow
                        menu={menu}
                        childCount={kids.length}
                        expanded={open}
                        onToggle={() => kids.length && toggleExpanded(menu.id)}
                        onView={() => void openMenu(menu, "view")}
                        onEdit={() => void openMenu(menu, "edit")}
                        onDelete={() => void remove(menu)}
                      />
                      {open
                        ? kids.map((child) => (
                            <MenuTableRow
                              key={child.id}
                              menu={child}
                              childCount={(childrenByParent.get(child.id) ?? []).length}
                              nested
                              onView={() => void openMenu(child, "view")}
                              onEdit={() => void openMenu(child, "edit")}
                              onDelete={() => void remove(child)}
                            />
                          ))
                        : null}
                    </React.Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
          <span>
            Showing {rangeFrom} to {rangeTo} of {filtered.length} entries
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={safePage === 0}
              onClick={() => setPageIndex(safePage - 1)}
            >
              <ChevronLeftIcon className="size-4" />
              Previous
            </Button>
            <span className="grid size-8 place-items-center rounded-md bg-primary text-sm text-primary-foreground">
              {safePage + 1}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPageIndex(safePage + 1)}
            >
              Next
              <ChevronRightIcon className="size-4" />
            </Button>
          </div>
        </div>
      </Card>

      <GymFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        size="xl"
        dismissOnOutsideClick={false}
        title={dialogTitle}
        footer={
          readOnly ? (
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Close
              </Button>
              {activeId ? (
                <Button variant="outline" onClick={() => void openMenu({ id: activeId } as GymMenu, "edit")}>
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
                {saving ? "Saving…" : formMode === "create" ? "Create" : "Save"}
              </Button>
            </>
          )
        }
      >
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Menu Title" required>
              <Input
                readOnly={readOnly}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field label="Icon Name">
              <Input
                readOnly={readOnly}
                value={icon}
                placeholder="e.g., settings, dashboard"
                onChange={(e) => setIcon(e.target.value)}
              />
            </Field>
          </div>

          <Field label="URL Path">
            <Input
              readOnly={readOnly}
              value={url}
              placeholder="/path/to/page"
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>

          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={collapsible}
              disabled={readOnly}
              onChange={(e) => toggleCollapsible(e.target.checked)}
            />
            Collapsible (has submenus)
          </label>

          {collapsible ? (
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-3">
                <Label>Submenus</Label>
                {readOnly ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-primary"
                    onClick={() => setSubmenus((current) => [...current, emptySubmenu()])}
                  >
                    <PlusIcon className="size-4" />
                    Add Submenu
                  </Button>
                )}
              </div>
              <div className="grid gap-2">
                {submenus.map((item) => (
                  <div key={item.key} className="flex items-center gap-2">
                    <Input
                      readOnly={readOnly}
                      value={item.title}
                      placeholder="Submenu title"
                      onChange={(e) => updateSubmenu(item.key, { title: e.target.value })}
                    />
                    <Input
                      readOnly={readOnly}
                      value={item.url}
                      placeholder="/submenu/path"
                      onChange={(e) => updateSubmenu(item.key, { url: e.target.value })}
                    />
                    {readOnly ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="shrink-0 text-destructive"
                        aria-label="Remove submenu"
                        onClick={() =>
                          setSubmenus((current) => current.filter((row) => row.key !== item.key))
                        }
                      >
                        <Trash2Icon className="size-4" />
                      </Button>
                    )}
                  </div>
                ))}
                {submenus.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No submenus yet.</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </GymFormDialog>
    </div>
  );
}

function MenuTableRow({
  menu,
  childCount,
  expanded = false,
  nested = false,
  onToggle,
  onView,
  onEdit,
  onDelete,
}: {
  menu: GymMenu;
  childCount: number;
  expanded?: boolean;
  nested?: boolean;
  onToggle?: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const collapsible = childCount > 0;
  return (
    <TableRow className={nested ? "bg-muted/40" : undefined}>
      <TableCell>
        <div className={cn("flex items-center gap-2", nested && "pl-6")}>
          <button
            type="button"
            className={cn(
              "grid size-6 place-items-center rounded text-muted-foreground",
              collapsible ? "hover:bg-muted" : "pointer-events-none opacity-40"
            )}
            aria-label={expanded ? "Collapse submenus" : "Expand submenus"}
            onClick={onToggle}
          >
            <ChevronRightIcon className={cn("size-4 transition-transform", expanded && "rotate-90")} />
          </button>
          <span className="font-medium">{menu.title}</span>
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground">{menu.icon?.trim() || "—"}</TableCell>
      <TableCell className="max-w-[240px] truncate text-muted-foreground">
        {menu.url?.trim() || "—"}
      </TableCell>
      <TableCell>
        <span
          className={cn(
            "inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium",
            collapsible ? "bg-violet-100 text-violet-700" : "bg-sky-100 text-sky-700"
          )}
        >
          {collapsible ? "Collapsible" : "Direct Link"}
        </span>
      </TableCell>
      <TableCell className="text-muted-foreground">
        {childCount} {childCount === 1 ? "item" : "items"}
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-[#062175] hover:text-[#04175a]"
            aria-label={`View ${menu.title}`}
            onClick={onView}
          >
            <EyeIcon className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-sky-600 hover:text-sky-700"
            aria-label={`Edit ${menu.title}`}
            onClick={onEdit}
          >
            <PencilIcon className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-red-500 hover:text-red-600"
            aria-label={`Delete ${menu.title}`}
            onClick={onDelete}
          >
            <Trash2Icon className="size-4" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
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
