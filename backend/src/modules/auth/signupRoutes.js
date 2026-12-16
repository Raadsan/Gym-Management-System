import { Router } from "express";

import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import { signup } from "./signupControllers.js";
import { signupSchema } from "./signupValidation.js";

const router = Router();

router.post("/", validate(signupSchema), asyncHandler(signup));

export default router;
