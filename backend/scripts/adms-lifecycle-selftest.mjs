/**
 * Offline self-test for ADMS command formatting + allowlist SN-only path.
 * Does not require a live K40. Run: node scripts/adms-lifecycle-selftest.mjs
 */
import assert from "node:assert/strict";
import {
  buildDeleteFingerCommand,
  buildEnrollFpCommand,
  buildUpdateFingerCommand,
  buildUpdateUserCommand,
  formatAdmsCommandLine,
  nextAdmsCmdId,
  parseAdmsDeviceCmdPayload,
} from "../src/modules/biometric/adms/adms.commands.js";
import { assertLifecycleHardwareTargetAllowed } from "../src/modules/biometric/lifecycle/lifecycle.hardware-allowlist.js";

function section(name) {
  console.log(`\n== ${name} ==`);
}

section("command format");
const cmdId = nextAdmsCmdId();
const delBody = buildDeleteFingerCommand({ pin: "3", fingerIndex: 0 });
const line = formatAdmsCommandLine(cmdId, delBody);
assert.match(line, /^C:\d+:DATA DELETE FINGERTMP PIN=3\tFID=0$/);
assert.match(buildUpdateUserCommand({ pin: "3", name: "MEM-1" }), /PIN=3/);
assert.match(
  buildUpdateFingerCommand({ pin: "3", fingerIndex: 5, template: "ABC" }),
  /FID=5.*TMP=ABC/
);
assert.match(
  buildEnrollFpCommand({ pin: "7", fingerIndex: 0 }),
  /^ENROLL_FP PIN=7\tFID=0\tRETRY=3\tOVERWRITE=1$/
);
const parsed = parseAdmsDeviceCmdPayload(
  {},
  "ID=12345678901234&Return=0&CMD=ENROLL_FP"
);
assert.equal(parsed.cmdId, "12345678901234");
assert.equal(parsed.returnCode, "0");
console.log("ok", line);

section("allowlist ADMS skips IP");
const allowlist = {
  mode: "entries",
  entries: [
    {
      deviceId: "dev1",
      ip: "192.168.8.230",
      serial: "GED7253701197",
      port: 4370,
      memberId: "m1",
      mappingId: "map1",
      memberCode: "MEM-00001",
      pin: "3",
      fingerIndexes: [0, 5],
    },
  ],
};
assert.doesNotThrow(() =>
  assertLifecycleHardwareTargetAllowed(
    {
      connectionMode: "ADMS",
      ip: "",
      serial: "GED7253701197",
      port: 0,
      deviceId: "dev1",
      memberId: "m1",
      mappingId: "map1",
      memberCode: "MEM-00001",
      deviceUserId: "3",
      fingerIndexes: [0],
    },
    allowlist
  )
);
assert.throws(
  () =>
    assertLifecycleHardwareTargetAllowed(
      {
        connectionMode: "TCP",
        ip: "",
        serial: "GED7253701197",
        port: 4370,
        deviceId: "dev1",
        memberId: "m1",
        mappingId: "map1",
        memberCode: "MEM-00001",
        deviceUserId: "3",
        fingerIndexes: [0],
      },
      allowlist
    ),
  /IP/
);
console.log("ok ADMS serial-only allowlist");

section("multiplex mode helper");
function connectionModeOf(args = {}) {
  return String(args.device?.connectionMode || args.connectionMode || "TCP")
    .trim()
    .toUpperCase();
}
assert.equal(connectionModeOf({ device: { connectionMode: "ADMS" } }), "ADMS");
assert.equal(connectionModeOf({}), "TCP");
console.log("ok");

console.log("\nAll ADMS self-tests passed.");
