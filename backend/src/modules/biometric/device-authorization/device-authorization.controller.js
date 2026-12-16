import { serialize } from "../../../utils/serialize.js";
import * as service from "./device-authorization.service.js";

function accessOf(req) {
  return req.deviceAccess;
}

export async function getStatus(req, res) {
  const data = await service.getDeviceAuthorizationStatus(
    req.validated.params.id,
    accessOf(req)
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function reconcile(req, res) {
  const data = await service.reconcileDeviceAuthorization(
    req.validated.params.id,
    accessOf(req),
    { apply: req.validated.body?.apply === true }
  );
  res.json({ ok: true, data: serialize(data) });
}

export async function listAudits(req, res) {
  const data = await service.listAuthorizationAudits(
    req.validated.params.id,
    accessOf(req),
    req.validated.query
  );
  res.json({
    ok: true,
    data: serialize(data.items),
    meta: serialize(data.meta),
  });
}
