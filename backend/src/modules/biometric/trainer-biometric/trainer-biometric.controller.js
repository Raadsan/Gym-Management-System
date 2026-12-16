import { serialize } from "../../../utils/serialize.js";
import * as service from "./trainer-biometric.service.js";

function accessOf(req) {
  return req.deviceAccess;
}

export async function trainerStatus(req, res) {
  const data = await service.getTrainerEnrollmentStatus(
    req.validated.params.trainerId,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function availableDevices(req, res) {
  const data = await service.listAvailableDevices(
    req.validated.query,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export function startEnrollment(req, res) {
  const data = service.startEnrollment(req.validated.body, accessOf(req));
  res.status(202).json({ ok: true, data: serialize(data) });
}

export function enrollmentStatus(req, res) {
  const data = service.getEnrollmentSession(
    req.validated.params.sessionId,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export function cancelEnrollment(req, res) {
  const data = service.cancelEnrollment(
    req.validated.params.sessionId,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}
