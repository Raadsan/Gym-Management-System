"use client";

import { CalendarIcon } from "lucide-react";

function formatRangeLabel(from: string, to: string) {
  const opts: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
  };
  const a = new Date(from).toLocaleDateString("en-US", opts);
  const b = new Date(to).toLocaleDateString("en-US", opts);
  return `${a} – ${b}`;
}

export function DashboardPageHeader({
  from,
  to,
  onFromChange,
  onToChange,
}: {
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#111827]">
          Dashboard
        </h2>
        <p className="mt-1 text-sm text-[#6B7280]">
          Overview of your gym performance
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827]">
        <CalendarIcon className="size-4 text-[#6B7280]" />
        <span className="hidden text-[#6B7280] sm:inline">
          {formatRangeLabel(from, to)}
        </span>
        <input
          type="date"
          value={from}
          max={to}
          onChange={(e) => onFromChange(e.target.value)}
          className="h-8 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 text-sm outline-none focus:border-[#062175]"
          aria-label="From date"
        />
        <span className="text-[#9CA3AF]">to</span>
        <input
          type="date"
          value={to}
          min={from}
          onChange={(e) => onToChange(e.target.value)}
          className="h-8 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 text-sm outline-none focus:border-[#062175]"
          aria-label="To date"
        />
      </div>
    </div>
  );
}
