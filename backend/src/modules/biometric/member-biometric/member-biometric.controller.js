import { serialize } from "../../../utils/serialize.js";
import * as service from "./member-biometric.service.js";

function accessOf(req) {
  return req.deviceAccess;
}

export async function availableMembers(req, res) {
  const data = await service.listAvailableMembers(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data.items), meta: serialize(data.meta) });
}

export async function availableDevices(req, res) {
  const data = await service.listAvailableDevices(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function deviceUsers(req, res) {
  const data = await service.listDeviceUsers(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function stats(req, res) {
  const data = await service.registrationStats(accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function listRegistrations(req, res) {
  const data = await service.listRegistrations(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data.items), meta: serialize(data.meta) });
}

export async function getRegistration(req, res) {
  const data = await service.getRegistration(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function createRegistration(req, res) {
  const data = await service.createRegistration(req.validated.body, accessOf(req));
  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateRegistration(req, res) {
  const data = await service.updateRegistration(
    req.validated.params.id,
    req.validated.body,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function changeStatus(req, res) {
  const data = await service.changeRegistrationStatus(
    req.validated.params.id,
    req.validated.body.status,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function deleteRegistration(req, res) {
  const data = await service.deleteRegistration(req.validated.params.id, accessOf(req));
  res.json({ ok: true, ...data });
}
