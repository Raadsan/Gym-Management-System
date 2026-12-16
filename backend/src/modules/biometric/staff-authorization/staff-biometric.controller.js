import { serialize } from "../../../utils/serialize.js";
import * as service from "./staff-biometric.service.js";

function accessOf(req) {
  return req.deviceAccess;
}

export async function stats(req, res) {
  const data = await service.registrationStats(accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function listRegistrations(req, res) {
  const result = await service.listRegistrations(req.validated.query, accessOf(req));
  res.json({
    ok: true,
    data: serialize(result.items),
    meta: serialize(result.meta),
  });
}

export async function getRegistration(req, res) {
  const data = await service.getRegistration(req.validated.params.id, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function availableStaff(req, res) {
  const result = await service.listAvailableStaff(req.validated.query, accessOf(req));
  res.json({
    ok: true,
    data: serialize(result.items),
    meta: serialize(result.meta),
  });
}

export async function availableDevices(req, res) {
  const data = await service.listAvailableDevices(req.validated.query, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export function startEnrollment(req, res) {
  const data = service.startEnrollment(req.validated.body, accessOf(req));
  res.status(202).json({ ok: true, data: serialize(data) });
}

export function enrollmentStatus(req, res) {
  const data = service.getEnrollmentSession(req.validated.params.sessionId, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export function cancelEnrollment(req, res) {
  const data = service.cancelEnrollment(req.validated.params.sessionId, accessOf(req));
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
