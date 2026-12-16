import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import * as controller from "./biometric.controller.js";
import { deviceConnection } from "./device.connection.js";
import deviceManagementRoutes from "./device-management/device-management.routes.js";
import memberBiometricRoutes from "./member-biometric/member-biometric.routes.js";
import attendanceRoutes from "./attendance/attendance.routes.js";
import enrollmentRoutes from "./enrollment/enrollment.routes.js";
import staffBiometricRoutes from "./staff-authorization/staff-biometric.routes.js";
import trainerBiometricRoutes from "./trainer-biometric/trainer-biometric.routes.js";
import lifecycleRoutes from "./lifecycle/lifecycle.routes.js";

const router = Router();

router.use("/devices", deviceManagementRoutes);
router.use(enrollmentRoutes);
router.use(attendanceRoutes);
router.use(memberBiometricRoutes);
router.use(staffBiometricRoutes);
router.use(trainerBiometricRoutes);
router.use(lifecycleRoutes);

router.post("/device/test", asyncHandler(controller.testDeviceConnection));
router.get("/device/info", asyncHandler(controller.getDeviceInformation));
router.get(
  "/device/attendance-logs",
  asyncHandler(controller.getDeviceAttendanceLogs)
);
router.get("/device/status", asyncHandler(controller.getDeviceConnectionStatus));
router.get("/status", asyncHandler(controller.getDeviceConnectionStatus));
router.post("/device/disconnect", asyncHandler(controller.disconnectDevice));

// Optional background probe when ZK_DEVICE_PROBE_INTERVAL_MS > 0.
deviceConnection.startBackgroundHealthProbe();

export default router;
