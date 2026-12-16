import bcrypt from "bcrypt";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { username } from "better-auth/plugins";

import { prisma } from "./prisma.js";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret || secret.length < 32) {
  throw new Error(
    "BETTER_AUTH_SECRET is missing or shorter than 32 characters. Add it to backend/.env (or backend/.env.staging for GYM_ENV_PROFILE=staging)"
  );
}

const trustedOrigins = (process.env.TRUSTED_ORIGINS || "http://localhost:3008")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Public app URL where the browser calls /api/auth (Next proxy → backend).
const authBaseURL = (
  process.env.BETTER_AUTH_URL ||
  "http://localhost:3008"
).replace(/\/$/, "");
// Secure cookies only work over HTTPS. HTTP VPS + PM2 NODE_ENV=production
// must not force Secure or the browser drops the session cookie.
const useSecureCookies = authBaseURL.startsWith("https://");

export const auth = betterAuth({
  appName: "Gym Management",
  baseURL: authBaseURL,
  basePath: "/api/auth",
  secret,
  trustedOrigins,
  database: prismaAdapter(prisma, {
    provider: "mysql",
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
    password: {
      hash: (password) => bcrypt.hash(password, 10),
      verify: ({ hash, password }) => bcrypt.compare(password, hash),
    },
  },
  user: {
    modelName: "user",
    fields: {
      name: "fullName",
    },
    additionalFields: {
      roleId: {
        type: "string",
        required: true,
        input: false,
      },
      status: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { status: true },
          });
          if (!user || user.status !== "ACTIVE") return false;
        },
      },
    },
  },
  session: {
    modelName: "session",
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  account: {
    modelName: "account",
  },
  verification: {
    modelName: "verification",
  },
  advanced: {
    database: {
      joins: true,
    },
    useSecureCookies,
    trustedProxyHeaders: true,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: useSecureCookies,
    },
  },
  plugins: [username()],
});
