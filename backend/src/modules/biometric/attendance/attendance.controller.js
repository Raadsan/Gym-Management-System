import { serialize } from "../../../utils/serialize.js";
import * as service from "./attendance.service.js";
import * as reports from "./attendance.reports.js";
import { syncAuthorizedDevices, syncDevice } from "./attendance.sync.js";
import { processDeviceEvent } from "./attendance.processor.js";
import { prisma } from "../../../lib/prisma.js";

function accessOf(req) {
  return req.deviceAccess;
}

export async function listScans(req, res) {
  const data = await service.listScans(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data.items), meta: serialize(data.meta) });
}

export async function daily(req, res) {
  const data = await service.listDaily(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data.items), meta: serialize(data.meta) });
}

export async function statistics(req, res) {
  const data = await service.statistics(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function scan(req, res) {
  const data = await service.getScan(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function dailyReport(req, res) {
  const data = await reports.dailyReport(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function weeklyReport(req, res) {
  const data = await reports.weeklyReport(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function monthlyReport(req, res) {
  const data = await reports.monthlyReport(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function exportReport(req, res) {
  const file = await reports.exportReport(req.validated.query, accessOf(req));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.send(file.body);
}

export async function syncStatus(req, res) {
  const data = await service.syncStatus(accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function sync(req, res) {
  const { deviceId, all } = req.validated.body;
  const data = all
    ? await syncAuthorizedDevices(accessOf(req))
    : await syncDevice(deviceId, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function reprocess(req, res) {
  const access = accessOf(req);
  const existing = await service.getScan(req.validated.params.id, access);
  const device = await prisma.biometricDevice.findUnique({ where: { id: existing.deviceId } });
  const source = existing.rawPayload ? JSON.parse(existing.rawPayload).source : null;
  if (!source?.recordTime) {
    const err = new Error("This scan has no stored source event to reprocess");
    err.statusCode = 400;
    throw err;
  }
  const data = await processDeviceEvent(
    device,
    {
      deviceUserId: existing.deviceUserId,
      recordTime: source.recordTime,
      userSn: source.userSn,
      ip: source.ip,
    },
    { reprocess: true, userId: access.userId }
  );
  res.json({ ok: true, data: serialize(data) });
}
