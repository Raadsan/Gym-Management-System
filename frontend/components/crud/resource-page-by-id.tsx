"use client";

import { ResourceCrudPage } from "@/components/crud/resource-crud-page";
import {
  resourceRegistry,
  type ResourceId,
} from "@/lib/resources/configs";

export function ResourcePageById({
  resourceId,
}: {
  resourceId: ResourceId;
}) {
  const config = resourceRegistry[resourceId];

  if (!config) {
    return (
      <p className="p-6 text-sm text-muted-foreground">Unknown resource.</p>
    );
  }

  return <ResourceCrudPage config={config} />;
}