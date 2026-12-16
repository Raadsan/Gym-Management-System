import { serialize } from "../../../utils/serialize.js";
import * as service from "./enrollment.service.js";

function accessOf(req) {
  return req.deviceAccess;
}

export function start(req, res) {
  const data = service.startEnrollment(req.validated.body, accessOf(req));
  res.status(202).json({ ok: true, data: serialize(data) });
}

export function status(req, res) {
  const data = service.getEnrollmentSession(req.validated.params.sessionId, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export function cancel(req, res) {
  const data = service.cancelEnrollment(req.validated.params.sessionId, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}

export async function memberStatus(req, res) {
  const data = await service.getMemberEnrollment(req.validated.params.memberId, accessOf(req));
  res.json({ ok: true, data: serialize(data) });
}
