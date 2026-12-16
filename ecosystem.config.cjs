const path = require("node:path");

const root = __dirname;
const backend = path.join(root, "backend");

/**
 * One PM2 app named "gym" — starts API (:8008) + Web (:3008) via concurrently.
 * Usage (from repo root or backend):
 *   pm2 start ecosystem.config.cjs
 *   pm2 restart gym
 */
module.exports = {
  apps: [
    {
      name: "gym",
      cwd: backend,
      script: "npm",
      args: "run start",
      interpreter: "none",
      instances: 1,
      autorestart: true,
      max_restarts: 30,
      min_uptime: "5s",
      restart_delay: 3000,
      env: {
        NODE_ENV: "production",
        PORT: "8008",
        API_PROXY_URL: "http://127.0.0.1:8008",
        NEXT_PUBLIC_API_URL: "/api",
      },
    },
  ],
};
