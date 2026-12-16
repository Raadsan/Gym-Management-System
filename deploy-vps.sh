#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

echo "==> Backend deps"
cd "$ROOT/backend"
npm install --omit=dev

echo "==> Frontend deps + build"
cd "$ROOT/frontend"
# Same-origin API (browser → :3008/api → backend :8008)
cat > .env.local <<'EOF'
PORT=3008
NEXT_PUBLIC_API_URL=/api
API_PROXY_URL=http://127.0.0.1:8008
EOF
npm install
npm run build

echo "==> PM2 restart (API + Web)"
cd "$ROOT"
pm2 delete gym gym-api gym-web 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save

sleep 3
echo "==> Health checks"
curl -sf http://127.0.0.1:8008/health && echo
curl -sf http://127.0.0.1:3008/api/backend-health && echo

echo "==> Done. Open http://$(hostname -I | awk '{print $1}'):3008"
pm2 status
