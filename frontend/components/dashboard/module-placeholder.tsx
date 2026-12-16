import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function ModulePlaceholder({
  title,
  description,
  href,
  actionLabel,
}: {
  title: string;
  description: string;
  href?: string;
  actionLabel?: string;
}) {
  return (
    <div className="p-4 pb-8 lg:p-6">
      <Card className="mx-auto max-w-2xl rounded-xl border-[#E5E7EB] bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="text-xl text-[#111827]">{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-[#6B7280]">{description}</p>
          {href ? (
            <Button
              className="bg-[#062175] text-white hover:bg-[#04175a]"
              render={<Link href={href} />}
            >
              {actionLabel ?? "Open module"}
              <ArrowRightIcon />
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}