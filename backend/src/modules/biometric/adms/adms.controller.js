import {
  acknowledgeAdmsCommand,
  dequeueNextAdmsCommand,
  parseAdmsDeviceCmdPayload,
} from "./adms.commands.js";
import { processOperlogFpUpload } from "./adms.operlog-fp.js";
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

  if (table === "OPERLOG") {
    const { summary, ackBody } = await processOperlogFpUpload(device, body);
    logAdms("operlog_fp_processed", {
      sn,
      deviceId: device.id,
      ...summary,
    });
    // Always ACK so device does not retransmit forever (even if no FP lines).
    return sendText(res, 200, ackBody || "OK");
  }

  logAdms("cdata_post_ignored_table", {
    sn,
    deviceId: device.id,
    table,
  });
  return sendText(res, 200, "OK");
}

/**
 * GET /iclock/getrequest — dequeue next PUSH command for this SN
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

  const next = await dequeueNextAdmsCommand(sn);
  if (!next) {
    return sendText(res, 200, "OK");
  }

  logAdms("getrequest_cmd", {
    sn,
    deviceId: device.id,
    cmdId: next.cmdId,
    purpose: next.purpose || null,
    batchId: next.batchId || null,
  });
  // Device expects plain command line(s); trailing newline required by many firmwares.
  return sendText(res, 200, next.fullLine);
}

/**
 * POST /iclock/devicecmd — command result callback
 * Device often posts body: ID=<cmdId>&Return=0&CMD=ENROLL_FP (not only query).
 */
export async function postDeviceCmd(req, res) {
  const sn = readSerial(req);
  const body =
    typeof req.body === "string"
      ? req.body
      : Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : req.body == null
          ? ""
          : String(req.body);
  const parsed = parseAdmsDeviceCmdPayload(req.query, body);
  logAdms("devicecmd", {
    method: req.method,
    path: req.path,
    sn: sn || null,
    query: {
      CmdID: req.query.CmdID ?? req.query.ID ?? null,
      Return: req.query.Return ?? null,
    },
    bodyPreview: body.slice(0, 200),
    parsed,
  });

  const result = await acknowledgeAdmsCommand({
    cmdId: parsed.cmdId,
    returnCode: parsed.returnCode,
    sn: sn || null,
  });
  logAdms("devicecmd_acked", {
    sn: sn || null,
    cmdId: result.cmdId || parsed.cmdId || null,
    ok: result.ok,
    code: result.code || null,
  });
  return sendText(res, 200, "OK");
}
