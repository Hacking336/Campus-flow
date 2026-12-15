#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ -x "$PWD/.tools/node/bin/node" ]; then
  export PATH="$PWD/.tools/node/bin:$PATH"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "CampusFlow needs Node.js 22.5 or newer."
  echo "Install Node, or place a portable runtime in .tools/node."
  exit 1
fi

if ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 5) ? 0 : 1)'; then
  echo "Node.js 22.5+ is required; found $(node -v)."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm install --no-audit --no-fund
fi

if [ "${1:-}" = "--prod" ] || [ "${1:-}" = "--build" ]; then
  npm run build
  if [ -z "${DATABASE_URL:-}" ]; then
    echo "Starting the local PostgreSQL database…"
    node scripts/start-local-pg.mjs > local-db.log 2>&1 &
    LOCAL_PG_PID=$!
    trap 'kill "$LOCAL_PG_PID" 2>/dev/null || true' EXIT
    export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:${PG_LOCAL_PORT:-55432}/campusflow"
    node scripts/wait-for-pg.mjs "$DATABASE_URL"
  fi
  exec node server/main.js
fi

# Dev mode starts the local database by itself when DATABASE_URL is not set.
exec npm run dev
