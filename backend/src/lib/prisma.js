import "../config/load-env.js";
import * as PrismaNamespace from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

// Prisma CJS/ESM interop (VPS Node can expose default-only without generate quirks).
const PrismaClient =
  PrismaNamespace.PrismaClient ?? PrismaNamespace.default?.PrismaClient;
if (!PrismaClient) {
  throw new Error(
    "PrismaClient missing. Run: cd backend && npx prisma generate"
  );
}

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL is missing. Add it to backend/.env (or backend/.env.staging for GYM_ENV_PROFILE=staging)"
  );
}

function parsePoolConfig(connectionString) {
  const url = new URL(connectionString);
  const limit = Number(process.env.DATABASE_POOL_SIZE ?? 8);

  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    connectionLimit: limit,
    minimumIdle: 1,
    idleTimeout: 60_000,
    acquireTimeout: 20_000,
    connectTimeout: 15_000,
    prepareCacheLength: 0,
  };
}

const adapter = new PrismaMariaDb(parsePoolConfig(process.env.DATABASE_URL));

const globalForPrisma = globalThis;

/** One client per Node process so nodemon/dev reloads do not stack pools. */
export const prisma =
  globalForPrisma.__gymPrisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__gymPrisma = prisma;
}