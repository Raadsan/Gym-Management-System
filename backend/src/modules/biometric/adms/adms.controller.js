import {
  assertAdmsDeviceAcceptable,
  buildCdataOptionsReply,
  findAdmsDeviceBySerial,
  markAdmsDeviceSeen,
  processAttlogUpload,
} from "./adms.service.js";

function sendText(res, status, body) {
  res.status(status);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.send(body.endsWith("\n") ? body : `${body}\n`);
}

function readSerial(req) {
  return String(req.query.SN ?? req.query.sn ?? "").trim();
}

function logAdms(event, fields) {
  console.info("[adms]", JSON.stringify({ event, ...fields }));
}

/**
 * GET /iclock/cdata — device options / handshake
 */
export async function getCdata(req, res) {
  const sn = readSerial(req);
  logAdms("cdata_get", {
    method: "GET",
    path: req.path,
    sn: sn || null,
    query: { table: req.query.table ?? null, Stamp: req.query.Stamp ?? null },
  });

  if (!sn) {
    logAdms("cdata_get_rejected", { reason: "MISSING_SN" });
    return sendText(res, 400, "ERROR: Missing SN");
  }

  const device = await findAdmsDeviceBySerial(sn);
  const gate = assertAdmsDeviceAcceptable(device);
  if (!gate.ok) {
    logAdms("cdata_get_rejected", {
      sn,
      code: gate.code,
      deviceId: device?.id ?? null,
    });
    return sendText(res, 403, `ERROR: ${gate.code}`);
  }

  await markAdmsDeviceSeen(device.id);
  return sendText(res, 200, buildCdataOptionsReply(sn));
}

/**
 * POST /iclock/cdata — ATTLOG / OPERLOG / other tables
 */
export async function postCdata(req, res) {
  const sn = readSerial(req);
  const table = String(req.query.table ?? "").trim().toUpperCase();
  const body =
    typeof req.body === "string"
      ? req.body
      : Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : req.body == null
          ? ""
          : String(req.body);

  logAdms("cdata_post", {
    method: "POST",
    path: req.path,
    sn: sn || null,
    table: table || null,
    bodyBytes: Buffer.byteLength(body, "utf8"),
  });

  if (!sn) {
    logAdms("cdata_post_rejected", { reason: "MISSING_SN" });
    return sendText(res, 400, "ERROR: Missing SN");
  }

  const device = await findAdmsDeviceBySerial(sn);
  const gate = assertAdmsDeviceAcceptable(device);
  if (!gate.ok) {
    logAdms("cdata_post_rejected", {
      sn,
      code: gate.code,
      deviceId: device?.id ?? null,
    });
    return sendText(res, 403, `ERROR: ${gate.code}`);
  }

  await markAdmsDeviceSeen(device.id);

  if (!table || table === "ATTLOG") {
    const { summary, ackBody } = await processAttlogUpload(device, body);
    logAdms("attlog_processed", {
      sn,
      deviceId: device.id,
      connectionMode: device.connectionMode,
      ...summary,
      invalidDetails: undefined,
      invalidSample: summary.invalidDetails,
    });
    return sendText(res, 200, ackBody);
  }

  // OPERLOG / photos / unknown tables: acknowledge without mutating Gym data
  logAdms("cdata_post_ignored_table", {
    sn,
    deviceId: device.id,
    table,
  });
  return sendText(res, 200, "OK");
}

/**
 * GET /iclock/getrequest — command poll (no-op for now)
 */
export async function getRequest(req, res) {
  const sn = readSerial(req);
  logAdms("getrequest", {
    method: "GET",
    path: req.path,
    sn: sn || null,
  });

  if (!sn) {
    return sendText(res, 400, "ERROR: Missing SN");
  }

  const device = await findAdmsDeviceBySerial(sn);
  const gate = assertAdmsDeviceAcceptable(device);
  if (!gate.ok) {
    logAdms("getrequest_rejected", { sn, code: gate.code });
    return sendText(res, 403, `ERROR: ${gate.code}`);
  }

  await markAdmsDeviceSeen(device.id);
  // Empty command queue — do not send unlock/enroll/voice/display commands
  return sendText(res, 200, "OK");
}

/**
 * POST /iclock/devicecmd — command result callback (ack only)
 */
export async function postDeviceCmd(req, res) {
  const sn = readSerial(req);
  logAdms("devicecmd", {
    method: "POST",
    path: req.path,
    sn: sn || null,
    query: {
      CmdID: req.query.CmdID ?? req.query.ID ?? null,
      Return: req.query.Return ?? null,
    },
  });
  return sendText(res, 200, "OK");
}
