"use client";

import Link from "next/link";
import { ClockIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTime12h } from "@/lib/gym-setup/format";

type TodayShift = {
  id: string;
  name: string;
  gender: "MALE" | "FEMALE";
  startTime: string;
  endTime: string;
  trainerLabel: string;
};

export function UpcomingClasses({
  shifts,
  loading,
}: {
  shifts: TodayShift[];
  loading?: boolean;
}) {
  return (
    <Card className="rounded-xl border-[#E5E7EB] bg-white shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-semibold text-[#111827]">
          Today&apos;s Shifts
        </CardTitle>
        <Button
          variant="link"
          className="h-auto p-0 text-[#062175]"
          render={<Link href="/dashboard/shifts" />}
        >
          View Schedule
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-sm text-[#6B7280]">Loading…</p>
        ) : shifts.length === 0 ? (
          <p className="text-sm text-[#6B7280]">No shifts scheduled for today</p>
        ) : (
          shifts.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-3 rounded-lg border border-[#F3F4F6] bg-[#FAFAFA] p-3 transition-colors hover:bg-[#F9FAFB]"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#062175]/10 text-[#062175]">
                <ClockIcon className="size-4" />
              </div>
              <div className="min-w-0">
                <p className="font-medium text-[#111827]">
                  {item.name}{" "}
                  <span className="text-xs font-normal text-[#6B7280]">
                    ({item.gender === "MALE" ? "Male" : "Female"})
                  </span>
                </p>
                <p className="text-xs text-[#6B7280]">
                  Today · {formatTime12h(item.startTime)} –{" "}
                  {formatTime12h(item.endTime)}
                </p>
                <p className="text-xs text-[#6B7280]">
                  Trainer: {item.trainerLabel}
                </p>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
