import { DeviceDetailsPage } from "@/components/biometric/device-details-page";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DeviceDetailsPage deviceId={id} />;
}
