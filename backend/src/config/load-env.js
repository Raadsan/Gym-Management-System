/**
 * Side-effect import: must be the first import in server.js / prisma.js.
 * Selects staging vs default env file via GYM_ENV_PROFILE.
 */
import { loadEnvProfile } from "./env-profile.js";

loadEnvProfile();
