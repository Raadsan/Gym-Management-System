import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import * as controller from "./adms.controller.js";

const router = Router();

// Some firmwares append .aspx — accept both.
router.get(["/cdata", "/cdata.aspx"], asyncHandler(controller.getCdata));
router.post(["/cdata", "/cdata.aspx"], asyncHandler(controller.postCdata));
router.get(
  ["/getrequest", "/getrequest.aspx"],
  asyncHandler(controller.getRequest)
);
router.post(
  ["/devicecmd", "/devicecmd.aspx"],
  asyncHandler(controller.postDeviceCmd)
);
router.get(
  ["/devicecmd", "/devicecmd.aspx"],
  asyncHandler(controller.postDeviceCmd)
);

export default router;
