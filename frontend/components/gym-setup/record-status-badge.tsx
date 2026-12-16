import { Badge } from "@/components/ui/badge";
import type { RecordStatus } from "@/api/types";

export function RecordStatusBadge({ status }: { status: RecordStatus }) {
  if (status === "ACTIVE") {
    return (
      <Badge variant="secondary" className="bg-primary/10 text-primary hover:bg-primary/10">
        Active
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-muted-foreground">
      Inactive
    </Badge>
  );
}