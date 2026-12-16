"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { shiftApi } from "@/api";
import type { Gender, Shift, WeekDay } from "@/api/types";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { genderOptions } from "@/lib/form-options";
import {
  formatTime12h,
  formatWeekDay,
  sortWeekDays,
} from "@/lib/gym-setup/format";

const WEEK_DAYS: WeekDay[] = [
  "SATURDAY",
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
];

type ShiftRow = Shift & { daysLabel: string };

export function ShiftDaysPage() {
  const [shifts, setShifts] = React.useState<Shift[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [genderFilter, setGenderFilter] = React.useState("ALL");
  const [dayFilter, setDayFilter] = React.useState("ALL");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [shiftId, setShiftId] = React.useState("");
  const [selectedDays, setSelectedDays] = React.useState<WeekDay[]>([]);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await shiftApi.list();
      setShifts(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load shifts");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const tableRows = React.useMemo<ShiftRow[]>(() => {
    return shifts
      .filter((s) => genderFilter === "ALL" || s.gender === genderFilter)
      .filter((s) => {
        if (dayFilter === "ALL") return true;
        const days = s.workingDays?.map((d) => d.day) ?? [];
        return days.includes(dayFilter as WeekDay);
      })
      .map((s) => ({
        ...s,
        daysLabel: sortWeekDays(s.workingDays?.map((d) => d.day) ?? [])
          .map(formatWeekDay)
          .join(", "),
      }));
  }, [shifts, genderFilter, dayFilter]);

  const selectableShifts = React.useMemo(
    () =>
      [...shifts]
        .filter((s) => s.status === "ACTIVE" || s.id === shiftId)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [shifts, shiftId]
  );

  const selectedShift = shifts.find((s) => s.id === shiftId);

  function shiftOptionLabel(s: Shift) {
    const gender = s.gender === "MALE" ? "Male" : "Female";
    return `${s.name} (${gender}) · ${formatTime12h(s.startTime)} – ${formatTime12h(s.endTime)}`;
  }

  function openAssign(prefill?: Shift) {
    const active = shifts
      .filter((s) => s.status === "ACTIVE")
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const id = prefill?.id ?? active[0]?.id ?? "";
    setShiftId(id);
    const days =
      prefill?.workingDays?.map((d) => d.day) ??
      shifts.find((s) => s.id === id)?.workingDays?.map((d) => d.day) ??
      [];
    setSelectedDays(sortWeekDays(days) as WeekDay[]);
    setSheetOpen(true);
  }

  function toggleDay(day: WeekDay, checked: boolean) {
    setSelectedDays((prev) => {
      if (checked) return sortWeekDays([...prev, day]) as WeekDay[];
      return prev.filter((d) => d !== day);
    });
  }

  async function saveDays(e: React.FormEvent) {
    e.preventDefault();
    if (!shiftId) {
      toast.error("Select a shift first");
      return;
    }
    if (selectedDays.length === 0) {
      toast.error("Select at least one working day");
      return;
    }
    setSaving(true);
    try {
      await shiftApi.replaceDays(shiftId, selectedDays);
      toast.success("Working days saved");
      setSheetOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  React.useEffect(() => {
    if (!shiftId) return;
    const shift = shifts.find((s) => s.id === shiftId);
    if (shift?.workingDays) {
      setSelectedDays(sortWeekDays(shift.workingDays.map((d) => d.day)) as WeekDay[]);
    }
  }, [shiftId, shifts]);

  const columns = React.useMemo<GymDataTableColumn<ShiftRow>[]>(
    () => [
      {
        id: "name",
        header: "Shift",
        headerClassName: "w-[22%]",
        accessor: (r) => r.name,
        cell: (r) => <span className="font-medium text-foreground">{r.name}</span>,
      },
      {
        id: "gender",
        header: "Gender",
        headerClassName: "w-[11%]",
        accessor: (r) => r.gender,
        cell: (r) => (r.gender === "MALE" ? "Male" : "Female"),
      },
      {
        id: "time",
        header: "Hours",
        headerClassName: "w-[18%]",
        accessor: (r) => `${r.startTime}-${r.endTime}`,
        cell: (r) => (
          <span className="text-muted-foreground">
            {formatTime12h(r.startTime)} – {formatTime12h(r.endTime)}
          </span>
        ),
      },
      {
        id: "days",
        header: "Working days",
        headerClassName: "w-[42%]",
        accessor: (r) => r.daysLabel,
        cell: (r) =>
          r.daysLabel ? (
            <p className="line-clamp-2 text-sm text-foreground" title={r.daysLabel}>
              {r.daysLabel}
            </p>
          ) : (
            <Badge variant="secondary" className="text-amber-700">
              No days assigned
            </Badge>
          ),
      },
    ],
    []
  );

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <GymDataTable
        title="Shift Days"
        data={tableRows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search shifts…"
        addLabel="Assign Days"
        onAdd={() => openAssign()}
        onEdit={(r) => openAssign(r)}
        canEdit
        canView={false}
        canDelete={false}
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
            <Select value={dayFilter} onValueChange={setDayFilter}>
              <SelectTrigger className="h-9 w-[140px] rounded-lg bg-background">
                <SelectValue placeholder="Working day" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All days</SelectItem>
                {WEEK_DAYS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {formatWeekDay(d)}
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
        title="Assign Working Days"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSheetOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" form="shift-days-form" disabled={saving}>
              {saving ? "Saving…" : "Save days"}
            </Button>
          </>
        }
      >
          <form
            id="shift-days-form"
            className="flex flex-col gap-4 px-4 py-4"
            onSubmit={saveDays}
          >
            <div className="grid gap-2">
              <Label>
                Shift <span className="text-destructive">*</span>
              </Label>
              <Select value={shiftId || undefined} onValueChange={setShiftId} required>
                <SelectTrigger className="h-10 w-full">
                  <SelectValue placeholder="Select shift">
                    {(value) => {
                      if (!value) return null;
                      const shift = shifts.find((s) => s.id === value);
                      return shift ? shiftOptionLabel(shift) : null;
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {selectableShifts.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {shiftOptionLabel(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedShift ? (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                <p className="font-medium text-foreground">{selectedShift.name}</p>
                <p className="text-muted-foreground">
                  {selectedShift.gender === "MALE" ? "Male" : "Female"} ·{" "}
                  {formatTime12h(selectedShift.startTime)} –{" "}
                  {formatTime12h(selectedShift.endTime)}
                </p>
              </div>
            ) : null}

            <div className="grid gap-2">
              <Label>Working days</Label>
              <ul className="grid gap-2">
                {WEEK_DAYS.map((day) => {
                  const checked = selectedDays.includes(day);
                  return (
                    <li key={day} className="flex items-center gap-2">
                      <Checkbox
                        id={`day-${day}`}
                        checked={checked}
                        onCheckedChange={(v) => toggleDay(day, v === true)}
                      />
                      <Label htmlFor={`day-${day}`} className="font-normal">
                        {formatWeekDay(day)}
                      </Label>
                    </li>
                  );
                })}
              </ul>
            </div>
          </form>
      </GymFormDialog>
    </div>
  );
}