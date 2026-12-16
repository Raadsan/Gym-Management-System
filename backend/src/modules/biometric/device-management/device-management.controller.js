import { serialize } from "../../../utils/serialize.js";
import * as service from "./device-management.service.js";

function accessOf(req) {
  return req.deviceAccess;
}

export async function listDevices(req, res) {
  const data = await service.listDevices(req.validated.query, accessOf(req));
  res.json({
    ok: true,
    data: serialize(data.items),
    meta: serialize(data.meta),
  });
}

export async function deviceStats(req, res) {
  const data = await service.deviceStats(accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function getDevice(req, res) {
  const data = await service.getDevice(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function createDevice(req, res) {
  const data = await service.createDevice(req.validated.body, accessOf(req));
  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateDevice(req, res) {
  const data = await service.updateDevice(
    req.validated.params.id,
    req.validated.body,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function changeDeviceStatus(req, res) {
  const data = await service.changeDeviceStatus(
    req.validated.params.id,
    req.validated.body.status,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function deleteDevice(req, res) {
  const data = await service.deleteDevice(req.validated.params.id, accessOf(req));
  res.json({ ok: true, ...data });
}

export async function testDeviceConnection(req, res) {
  const data = await service.testDeviceConnection(req.validated.params.id, accessOf(req));
  res.status(data.success ? 200 : 503).json({ ok: data.success, data: serialize(data) });
}

export async function getDeviceStatus(req, res) {
  const data = await service.getDeviceLiveStatus(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function getDeviceInfo(req, res) {
  const data = await service.getDeviceLiveInfo(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}
