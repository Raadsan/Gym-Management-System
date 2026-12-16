"use client";

import * as React from "react";
import {
  CornerDownRightIcon,
  EyeIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";

import { menuApi, rolePermissionApi } from "@/api";
import type { GymMenu, PermissionSummary } from "@/api/types";
import type { PermissionFlags } from "@/api/rolePermission/rolePermissionApi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Flags = PermissionFlags;

const EMPTY: Omit<Flags, "menuId"> = {
  canView: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
};

export function PermissionsManagementPage() {
  const [roles, setRoles] = React.useState<PermissionSummary[]>([]);
  const [menus, setMenus] = React.useState<GymMenu[]>([]);
  const [roleId, setRoleId] = React.useState("");
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [flags, setFlags] = React.useState<Record<string, Flags>>({});
  const [loading, setLoading] = React.useState(true);
  const [loadingFlags, setLoadingFlags] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const loadRoles = React.useCallback(async () => {
    const [summary, menuRows] = await Promise.all([
      rolePermissionApi.summary(),
      menuApi.list(),
    ]);
    setRoles(summary);
    setMenus(menuRows);
  }, []);

  React.useEffect(() => {
    setLoading(true);
    loadRoles()
      .catch((e) => toast.error(e instanceof Error ? e.message : "Failed to load permissions"))
      .finally(() => setLoading(false));
  }, [loadRoles]);

  React.useEffect(() => {
    if (!dialogOpen || !roleId || menus.length === 0) return;
    let cancelled = false;
    setLoadingFlags(true);
    rolePermissionApi
      .list(roleId)
      .then((rows) => {
        if (cancelled) return;
        const next: Record<string, Flags> = {};
        for (const menu of menus) {
          const found = rows.find((row) => row.menuId === menu.id);
          next[menu.id] = {
            menuId: menu.id,
            canView: found?.canView ?? false,
            canCreate: found?.canCreate ?? false,
            canEdit: found?.canEdit ?? false,
            canDelete: found?.canDelete ?? false,
          };
        }
        setFlags(next);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "Failed to load role permissions"))
      .finally(() => {
        if (!cancelled) setLoadingFlags(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dialogOpen, roleId, menus]);

  function openEditor(id: string) {
    setRoleId(id);
    setSearch("");
    setDialogOpen(true);
  }

  function toggle(menuId: string, key: keyof Omit<Flags, "menuId">, value: boolean) {
    setFlags((current) => {
      const row = current[menuId] ?? { menuId, ...EMPTY };
      const next = { ...row, [key]: value };
      if (key !== "canView" && value) next.canView = true;
      if (key === "canView" && !value) {
        next.canCreate = false;
        next.canEdit = false;
        next.canDelete = false;
      }
      return { ...current, [menuId]: next };
    });
  }

  function toggleRow(menuId: string) {
    setFlags((current) => {
      const row = current[menuId] ?? { menuId, ...EMPTY };
      const allOn = row.canView && row.canCreate && row.canEdit && row.canDelete;
      return {
        ...current,
        [menuId]: {
          menuId,
          canView: !allOn,
          canCreate: !allOn,
          canEdit: !allOn,
          canDelete: !allOn,
        },
      };
    });
  }

  function setAll(value: boolean) {
    setFlags((current) => {
      const next = { ...current };
      for (const menu of menus) {
        next[menu.id] = {
          menuId: menu.id,
          canView: value,
          canCreate: value,
          canEdit: value,
          canDelete: value,
        };
      }
      return next;
    });
  }

  async function save() {
    if (!roleId) return;
    setSaving(true);
    try {
      await rolePermissionApi.save(roleId, Object.values(flags));
      toast.success("Permissions saved");
      setRoles(await rolePermissionApi.summary());
      setDialogOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const orderedMenus = React.useMemo(() => {
    const byParent = new Map<string | null, GymMenu[]>();
    for (const menu of menus) {
      const key = menu.parentId ?? null;
      const list = byParent.get(key) ?? [];
      list.push(menu);
      byParent.set(key, list);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    }
    const result: { menu: GymMenu; depth: number }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const menu of byParent.get(parentId) ?? []) {
        result.push({ menu, depth });
        walk(menu.id, depth + 1);
      }
    };
    walk(null, 0);
    return result;
  }, [menus]);

  const visibleMenus = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orderedMenus;
    const byId = new Map(menus.map((menu) => [menu.id, menu]));
    const matched = new Set(
      menus
        .filter((menu) => `${menu.title} ${menu.url ?? ""}`.toLowerCase().includes(q))
        .map((menu) => menu.id)
    );
    for (const id of [...matched]) {
      let parentId = byId.get(id)?.parentId;
      while (parentId) {
        matched.add(parentId);
        parentId = byId.get(parentId)?.parentId;
      }
    }
    return orderedMenus.filter((item) => matched.has(item.menu.id));
  }, [orderedMenus, menus, search]);

  const selected = roles.find((role) => role.roleId === roleId);

  return (
    <div className="flex flex-col gap-6 p-4 pb-8 md:p-6">
      <div className="flex items-start gap-3.5">
        <div className="flex size-11 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
          <ShieldIcon className="size-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Role Permissions</h2>
          <p className="text-sm text-muted-foreground">
            Manage access privileges and module permissions for system roles.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {loading ? (
          <p className="col-span-full py-16 text-center text-muted-foreground">Loading role cards...</p>
        ) : roles.length === 0 ? (
          <p className="col-span-full py-16 text-center text-muted-foreground">No roles configured yet.</p>
        ) : (
          roles.map((role) => {
            const total = role.viewCount + role.createCount + role.editCount + role.deleteCount;
            return (
              <Card
                key={role.roleId}
                className="rounded-2xl border border-border/80 bg-card p-6 shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
              >
                <CardContent className="space-y-5 p-0">
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-12 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-primary">
                      <ShieldIcon className="size-6" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold">{role.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {role.description?.trim() || role.name.toLowerCase()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <CountBadge icon={PlusIcon} label={`Create permissions: ${role.createCount}`} />
                    <CountBadge icon={EyeIcon} label={`View permissions: ${role.viewCount}`} />
                    <CountBadge icon={PencilIcon} label={`Edit permissions: ${role.editCount}`} />
                    <CountBadge icon={Trash2Icon} label={`Delete permissions: ${role.deleteCount}`} />
                    <span className="ml-1.5 text-sm font-semibold text-muted-foreground">{total} total</span>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full gap-2 rounded-xl border-primary/25 text-sm font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                    onClick={() => openEditor(role.roleId)}
                  >
                    <PencilIcon className="size-4" />
                    Edit Permissions
                  </Button>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="gap-3 border-b px-6 py-5">
            <div className="flex items-center gap-3 pr-8">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ShieldIcon className="size-5" />
              </div>
              <div>
                <DialogTitle className="flex items-center gap-2 text-xl">
                  Edit Permissions
                  {selected ? <Badge variant="secondary">{selected.name}</Badge> : null}
                </DialogTitle>
                <DialogDescription className="mt-1">
                  Choose what the {selected?.name ?? "selected"} role can view, create, edit, and delete.
                </DialogDescription>
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setAll(true)}>
                  Allow all
                </Button>
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setAll(false)}>
                  Clear
                </Button>
              </div>
              <div className="relative sm:w-64">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter menus..."
                  className="h-9 rounded-lg pl-8"
                />
              </div>
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-4">
            {loadingFlags ? (
              <p className="py-16 text-center text-sm text-muted-foreground">Loading permissions...</p>
            ) : visibleMenus.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">No menus match that filter.</p>
            ) : (
              <table className="w-full min-w-[680px] text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b text-xs tracking-wide text-muted-foreground uppercase">
                    <th className="bg-popover px-3 py-3 text-left font-semibold">Menu</th>
                    <th className="w-20 bg-popover px-2 py-3 text-center font-semibold">View</th>
                    <th className="w-20 bg-popover px-2 py-3 text-center font-semibold">Create</th>
                    <th className="w-20 bg-popover px-2 py-3 text-center font-semibold">Edit</th>
                    <th className="w-20 bg-popover px-2 py-3 text-center font-semibold">Delete</th>
                    <th className="w-16 bg-popover px-2 py-3 text-right font-semibold">Row</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMenus.map(({ menu, depth }) => {
                    const row = flags[menu.id];
                    const allOn = Boolean(
                      row?.canView && row.canCreate && row.canEdit && row.canDelete
                    );
                    return (
                      <tr
                        key={menu.id}
                        className={depth === 0 ? "border-b bg-muted/50" : "border-b last:border-0"}
                      >
                        <td className="px-3 py-2.5">
                          <div
                            className="flex min-w-0 items-center gap-2"
                            style={{ paddingLeft: depth * 18 }}
                          >
                            {depth > 0 ? (
                              <CornerDownRightIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
                            ) : null}
                            <span className={depth === 0 ? "font-semibold" : "text-foreground/90"}>
                              {menu.title}
                            </span>
                          </div>
                        </td>
                        {(["canView", "canCreate", "canEdit", "canDelete"] as const).map((key) => (
                          <td key={key} className="px-2 py-2.5 text-center">
                            <input
                              type="checkbox"
                              className="size-4 accent-primary"
                              checked={row?.[key] ?? false}
                              onChange={(e) => toggle(menu.id, key, e.target.checked)}
                            />
                          </td>
                        ))}
                        <td className="px-2 py-2.5 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-muted-foreground"
                            onClick={() => toggleRow(menu.id)}
                          >
                            {allOn ? "Clear" : "All"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <DialogFooter className="mx-0 mt-0 mb-0 shrink-0 border-t bg-muted/30 px-6 pt-4 pb-6">
            <Button variant="outline" className="rounded-xl" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button className="rounded-xl px-5" disabled={!roleId || saving || loadingFlags} onClick={() => void save()}>
              {saving ? "Saving…" : "Save permissions"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CountBadge({
  icon: Icon,
  label,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <div
      title={label}
      className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs"
    >
      <Icon className="size-3.5" />
    </div>
  );
}
