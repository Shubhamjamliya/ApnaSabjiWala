import { Router } from "express";
import * as adminAuthController from "../modules/admin/controllers/adminAuthController";
import { loginRateLimiter } from "../middleware/rateLimiter";

const router = Router();

// Email + password login route
router.post("/login", loginRateLimiter, adminAuthController.login);

// No register route: admin accounts cannot be created through the API.
// The only admin login is seeded at startup (see utils/ensureDefaultAdmin.ts).

export default router;
