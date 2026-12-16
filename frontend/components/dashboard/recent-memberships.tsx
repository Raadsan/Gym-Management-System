"use client";

import Link from "next/link";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Row = {
  id: string;
  name: string;
  plan: string;
  startDate: string;
  expiryDate: string;
  status: string;
};

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusBadge(status: string) {
  const s = status.toUpperCase();
  if (s === "ACTIVE")
    return (
      <Badge className="rounded-full bg-[#DCFCE7] text-[#16A34A] hover:bg-[#DCFCE7]">
        Active
      </Badge>
    );
  if (s === "EXPIRED")
    return (
      <Badge className="rounded-full bg-[#FEE2E2] text-[#EF4444] hover:bg-[#FEE2E2]">
        Expired
      </Badge>
    );
  return (
    <Badge className="rounded-full bg-[#FEF3C7] text-[#D97706] hover:bg-[#FEF3C7]">
      {s.charAt(0) + s.slice(1).toLowerCase()}
    </Badge>
  );
}

function initials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function RecentMemberships({
  rows,
  loading,
}: {
  rows: Row[];
  loading?: boolean;
}) {
  return (
    <Card className="rounded-xl border-[#E5E7EB] bg-white shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-semibold text-[#111827]">
          Recent Memberships
        </CardTitle>
        <Button
          variant="link"
          className="h-auto p-0 text-[#062175]"
          render={<Link href="/dashboard/membership" />}
        >
          View All
        </Button>
      </CardHeader>
      <CardContent className="px-0 pb-2">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-6 text-[#6B7280]">Member</TableHead>
              <TableHead className="text-[#6B7280]">Plan</TableHead>
              <TableHead className="text-[#6B7280]">Start</TableHead>
              <TableHead className="text-[#6B7280]">End</TableHead>
              <TableHead className="pr-6 text-[#6B7280]">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={5} className="pl-6 text-[#6B7280]">
                  Loading…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="pl-6 text-[#6B7280]">
                  No memberships yet
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  className="border-[#F3F4F6] hover:bg-[#F9FAFB]"
                >
                  <TableCell className="pl-6">
                    <div className="flex items-center gap-2">
                      <Avatar className="size-8">
                        <AvatarFallback className="bg-[#E5E7EB] text-xs text-[#111827]">
                          {initials(row.name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="font-medium text-[#111827]">
                        {row.name}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-[#6B7280]">{row.plan}</TableCell>
                  <TableCell className="text-[#6B7280]">
                    {formatDate(row.startDate)}
                  </TableCell>
                  <TableCell className="text-[#6B7280]">
                    {formatDate(row.expiryDate)}
                  </TableCell>
                  <TableCell className="pr-6">{statusBadge(row.status)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
