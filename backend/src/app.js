import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./lib/auth.js";
import { prisma } from "./lib/prisma.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";
import trainingTypeRoutes from "./modules/trainingType/trainingTypeRoutes.js";
import shiftRoutes from "./modules/shift/shiftRoutes.js";
import shiftDayRoutes from "./modules/shiftDay/shiftDayRoutes.js";
import membershipPlanRoutes from "./modules/membershipPlan/membershipPlanRoutes.js";
import membershipPlanPriceRoutes from "./modules/membershipPlanPrice/membershipPlanPriceRoutes.js";
import membershipPriceHistoryRoutes from "./modules/membershipPriceHistory/membershipPriceHistoryRoutes.js";
import memberRoutes from "./modules/member/memberRoutes.js";
import membershipRoutes from "./modules/membership/membershipRoutes.js";
import membershipRenewalRoutes from "./modules/membershipRenewal/membershipRenewalRoutes.js";
import trainerRoutes from "./modules/trainer/trainerRoutes.js";
import employeeRoutes from "./modules/employee/employeeRoutes.js";
import branchRoutes from "./modules/branch/branchRoutes.js";
import roleRoutes from "./modules/role/roleRoutes.js";
import userRoutes from "./modules/user/userRoutes.js";
import menuRoutes from "./modules/menu/menuRoutes.js";
import rolePermissionRoutes from "./modules/rolePermission/rolePermissionRoutes.js";
import signupRoutes from "./modules/auth/signupRoutes.js";
import dashboardRoutes from "./modules/dashboard/dashboardRoutes.js";
import biometricRoutes from "./modules/biometric/biometric.routes.js";
import admsRoutes from "./modules/biometric/adms/adms.routes.js";

const app = express();

const trustedOrigins = (process.env.TRUSTED_ORIGINS || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const betterAuthHandler = toNodeHandler(auth);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || trustedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  })
);

// Better Auth reads the raw request body, so it must run before express.json().
app.all("/api/auth/*splat", (req, res) => betterAuthHandler(req, res));

// ZKTeco ADMS/PUSH: plain-text bodies and responses (must not use express.json()).
app.use(
  "/iclock",
  express.text({ type: "*/*", limit: "2mb" }),
  admsRoutes
);

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "gym-management-api" });
});

app.get("/api/db-check", async (_req, res) => {
  try {
    const { getRuntimeDbIdentity } = await import("./config/env-profile.js");
    const rows = await prisma.$queryRaw`SELECT DATABASE() AS db`;
    const connectedDatabase = String(rows?.[0]?.db || "");
    const identity = getRuntimeDbIdentity();
    res.json({
      ok: true,
      message: "Database connected successfully",
      messageSo: "Xiriirka database-ka waa guulaysatay",
      profile: identity.profile,
      connectedDatabase,
      configuredDatabase: identity.databaseName,
      port: identity.port,
      lifecycleEnabled: identity.lifecycleEnabled,
      lifecycleApply: identity.lifecycleApply,
      // Never include credentials or connection strings.
    });
  } catch (error) {
    res.status(503).json({
      ok: false,
      message: "Database connection failed",
      messageSo: "Xiriirka database-ka wuu fashilmay",
      error: error.message,
    });
  }
});

app.use("/api/training-types", trainingTypeRoutes);
app.use("/api/shifts", shiftRoutes);
app.use("/api/shift-days", shiftDayRoutes);
app.use("/api/membership-plans", membershipPlanRoutes);
app.use("/api/membership-plan-prices", membershipPlanPriceRoutes);
app.use("/api/membership-price-history", membershipPriceHistoryRoutes);
app.use("/api/members", memberRoutes);
app.use("/api/memberships", membershipRoutes);
app.use("/api/membership-renewals", membershipRenewalRoutes);
app.use("/api/trainers", trainerRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/branches", branchRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/users", userRoutes);
app.use("/api/signup", signupRoutes);
app.use("/api/menus", menuRoutes);
app.use("/api/role-permissions", rolePermissionRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/biometric", biometricRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;