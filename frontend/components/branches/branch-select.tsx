"use client";

import * as React from "react";

import { branchApi } from "@/api";
import type { Branch } from "@/api/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type BranchSelectProps = {
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  /** Keep an inactive/missing branch visible when editing existing records. */
  includeBranch?: Pick<Branch, "id" | "branchName" | "status"> | null;
};

export function BranchSelect({
  value,
  onValueChange,
  disabled,
  className,
  includeBranch,
}: BranchSelectProps) {
  const [branches, setBranches] = React.useState<Branch[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { items } = await branchApi.list({ status: "ACTIVE", pageSize: 100 });
        if (!cancelled) setBranches(items);
      } catch (e) {
        if (!cancelled) {
          setBranches([]);
          setError(e instanceof Error ? e.message : "Failed to load branches");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const options = React.useMemo(() => {
    const list = [...branches];
    if (
      includeBranch &&
      !list.some((b) => b.id === includeBranch.id)
    ) {
      list.unshift({
        id: includeBranch.id,
        branchCode: "",
        branchName: `${includeBranch.branchName}${
          includeBranch.status !== "ACTIVE" ? " (inactive)" : ""
        }`,
        phone: "",
        address: "",
        city: "",
        openingDate: "",
        status: includeBranch.status,
        createdAt: "",
        updatedAt: "",
      });
    }
    return list.sort((a, b) => a.branchName.localeCompare(b.branchName));
  }, [branches, includeBranch]);

  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading branches…</p>;
  }

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }

  if (options.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No active branches available. Create an active branch before registering.
      </p>
    );
  }

  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger className={className ?? "h-10 w-full"}>
        <SelectValue placeholder="Select branch">
          {(selected) => options.find((b) => b.id === selected)?.branchName ?? null}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {b.branchName}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function hasActiveBranches(branches: Branch[]) {
  return branches.some((b) => b.status === "ACTIVE");
}
