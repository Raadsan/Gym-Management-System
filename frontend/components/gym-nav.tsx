"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDownIcon, type LucideIcon } from "lucide-react";
import * as Lucide from "lucide-react";

import { menuApi } from "@/api";
import type { GymMenu } from "@/api/types";
import { cn } from "@/lib/utils";
import { getSessionUser } from "@/lib/auth-session";
import type { DashboardMenuItem, DashboardNavEntry } from "@/config/dashboard-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";

function isActive(pathname: string, url: string) {
  if (url === "/dashboard") return pathname === "/dashboard";
  return pathname === url || pathname.startsWith(`${url}/`);
}

function resolveIcon(name?: string | null): LucideIcon {
  if (!name) return Lucide.CircleIcon;
  const key = name.endsWith("Icon") ? name : `${name}Icon`;
  const icon = (Lucide as unknown as Record<string, LucideIcon>)[key];
  return icon ?? Lucide.CircleIcon;
}

/** Only absolute dashboard paths are sidebar routes. */
function isNavigableMenuUrl(url?: string | null) {
  return Boolean(url && url.startsWith("/"));
}

function entriesFromTree(nodes: GymMenu[]): DashboardNavEntry[] {
  const entries: DashboardNavEntry[] = [];
  for (const node of nodes) {
    const children = (node.children ?? []).filter((child) =>
      isNavigableMenuUrl(child.url)
    );
    if (children.length) {
      entries.push({
        type: "group",
        title: node.title,
        icon: resolveIcon(node.icon),
        items: children.map((child) => ({
          title: child.title,
          url: child.url as string,
          icon: resolveIcon(child.icon),
        })),
      });
      continue;
    }
    if (isNavigableMenuUrl(node.url)) {
      entries.push({
        type: "link",
        title: node.title,
        url: node.url as string,
        icon: resolveIcon(node.icon),
      });
    }
  }
  return entries;
}

function NavGroup({
  title,
  icon: Icon,
  items,
  pathname,
  open,
  onToggle,
}: {
  title: string;
  icon: LucideIcon;
  items: DashboardMenuItem[];
  pathname: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={title}
        className={cn(
          "h-12 w-full gap-3 rounded-lg px-3 text-[15px] font-medium",
          open && "bg-white/8"
        )}
        onClick={onToggle}
      >
        <Icon className="size-[18px]! shrink-0 text-sidebar-foreground/85" />
        <span className="min-w-0 flex-1 truncate whitespace-nowrap">{title}</span>
        <ChevronDownIcon
          className={cn(
            "size-4! shrink-0 text-sidebar-foreground/55 transition-transform",
            open && "rotate-180"
          )}
        />
      </SidebarMenuButton>
      {open ? (
        <SidebarMenuSub className="mx-0 mt-1 mb-1 ml-5 gap-1 border-l border-white/10 px-2 py-1">
          {items.map((item) => {
            const active = isActive(pathname, item.url);
            return (
              <SidebarMenuSubItem key={item.url}>
                <SidebarMenuSubButton
                  isActive={active}
                  render={<Link href={item.url} />}
                  className={cn(
                    "h-11 gap-3 rounded-lg px-3 text-[15px]! text-white hover:text-white",
                    active &&
                      "bg-[#f93245]/15 font-medium text-white hover:bg-[#f93245]/15 hover:text-white data-active:bg-[#f93245]/15 data-active:text-white"
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      active ? "bg-[#f93245]" : "bg-sidebar-foreground/40"
                    )}
                  />
                  <span className="truncate">{item.title}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            );
          })}
        </SidebarMenuSub>
      ) : null}
    </SidebarMenuItem>
  );
}

export function GymNav() {
  const pathname = usePathname();
  const [entries, setEntries] = React.useState<DashboardNavEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  /** Accordion: at most one group menu open. */
  const [openGroup, setOpenGroup] = React.useState<string | null>(null);

  React.useEffect(() => {
    const user = getSessionUser();
    if (!user?.roleId) {
      setEntries([]);
      setLoading(false);
      return;
    }

    menuApi
      .list({ tree: "true", roleId: user.roleId })
      .then((tree) => {
        // Only menus with canView for this role — never the full static nav.
        setEntries(entriesFromTree(tree));
      })
      .catch(() => setEntries([]))
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    const activeGroup = entries.find(
      (entry) =>
        entry.type === "group" &&
        entry.items.some((item) => isActive(pathname, item.url))
    );
    if (activeGroup?.type === "group") {
      setOpenGroup(activeGroup.title);
    }
  }, [pathname, entries]);

  if (loading) {
    return (
      <SidebarMenu className="gap-1.5">
        <SidebarMenuItem>
          <SidebarMenuButton className="h-12 gap-3 rounded-lg px-3 text-[15px] font-medium text-sidebar-foreground/55">
            <span className="truncate">Loading menus…</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  if (!entries.length) {
    return (
      <SidebarMenu className="gap-1.5">
        <SidebarMenuItem>
          <SidebarMenuButton className="h-12 gap-3 rounded-lg px-3 text-[15px] font-medium text-sidebar-foreground/55">
            <span className="truncate">No menu access</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  return (
    <SidebarMenu className="gap-1.5">
      {entries.map((entry) => {
        if (entry.type === "link") {
          const Icon = entry.icon;
          const active = isActive(pathname, entry.url);
          return (
            <SidebarMenuItem key={entry.url}>
              <SidebarMenuButton
                tooltip={entry.title}
                isActive={active}
                className={cn(
                  "h-12 gap-3 rounded-lg px-3 text-[15px] font-medium",
                  active &&
                    "data-active:bg-sidebar-primary data-active:text-sidebar-primary-foreground data-active:hover:bg-sidebar-primary"
                )}
                render={<Link href={entry.url} />}
              >
                <Icon className="size-[18px]! shrink-0" />
                <span className="truncate">{entry.title}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        }

        return (
          <NavGroup
            key={entry.title}
            title={entry.title}
            icon={entry.icon}
            items={entry.items}
            pathname={pathname}
            open={openGroup === entry.title}
            onToggle={() =>
              setOpenGroup((current) =>
                current === entry.title ? null : entry.title
              )
            }
          />
        );
      })}
    </SidebarMenu>
  );
}
