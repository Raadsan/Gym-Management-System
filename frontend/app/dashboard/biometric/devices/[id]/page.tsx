import { Suspense } from "react";

import { DeviceDetailsPage } from "@/components/biometric/device-details-page";

async function DeviceDetails({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DeviceDetailsPage deviceId={id} />;
}

export default function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <DeviceDetails params={params} />
    </Suspense>
  );
}
