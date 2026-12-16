const path = require("node:path");

const root = __dirname;
const backend = path.join(root, "backend");
const frontend = path.join(root, "frontend");

module.exports = {
  apps: [
    {
      name: "gym-api",
      cwd: backend,
      script: "src/server.js",
      interpreter: "node",
      env: {
        NODE_ENV: "production",
      },
      max_restarts: 20,
      restart_delay: 2000,
    },
    {
      name: "gym-web",
      cwd: frontend,
      script: "node_modules/next/dist/bin/next",
      args: "start -H 0.0.0.0 -p 3008",
      interpreter: "node",
      env: {
        NODE_ENV: "production",
        PORT: "3008",
        API_PROXY_URL: "http://127.0.0.1:8008",
      },
      max_restarts: 20,
      restart_delay: 2000,
    },
  ],
};
