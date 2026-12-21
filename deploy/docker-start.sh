#!/bin/sh
# Started by the Dockerfile: bring the database's tables up to date, then run the hub.
# Set MIGRATE_ON_START=false to skip the migrations (then run `pnpm db:migrate` yourself in the container).
set -e

if [ "$MIGRATE_ON_START" != "false" ]; then
  echo "Applying database migrations…"
  pnpm db:migrate
fi

exec node_modules/.bin/next start -H "${HOSTNAME:-0.0.0.0}" -p "${PORT:-3000}"
