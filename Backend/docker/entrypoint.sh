#!/bin/sh
# ORBIT container entry point.
#
# Deployment migrations run to completion first. A non-zero migration status
# terminates the container with a non-zero status and starts no listener, so no
# ready state is ever exposed (Requirement 15.2.14).
#
# On success the startup shell is REPLACED by the Node process with `exec`.
# Node must be PID 1 directly: running it through `pnpm start:prod` leaves pnpm
# as PID 1, and pnpm does not forward SIGTERM, so the application never runs
# its graceful-shutdown handler and the container exits non-zero. Exec'ing node
# keeps SIGTERM and SIGINT delivery intact and preserves the 30-second
# in-flight request bound (Requirements 15.2.13, 15.2.21).
set -eu

# `DIRECT_URL` is optional and exists for managed providers that put a
# transaction-mode connection pooler in front of PostgreSQL. A transaction-mode
# pooler cannot hold the session-level advisory lock that `prisma migrate
# deploy` takes, so migrations hang or fail against it. When set, migrations run
# against DIRECT_URL (a direct or session-mode endpoint) while the application
# keeps using DATABASE_URL for its own pooled runtime traffic.
#
# The override is scoped to the migration command only; the exported
# DATABASE_URL the application reads is never modified.
if [ -n "${DIRECT_URL:-}" ]; then
  echo "orbit: applying deployment migrations over DIRECT_URL"
  migrate_status=0
  DATABASE_URL="${DIRECT_URL}" pnpm prisma:migrate:deploy || migrate_status=$?
else
  echo "orbit: applying deployment migrations"
  migrate_status=0
  pnpm prisma:migrate:deploy || migrate_status=$?
fi

if [ "${migrate_status}" -ne 0 ]; then
  echo "orbit: migration failed; refusing to start the application" >&2
  exit 1
fi

echo "orbit: migrations applied; starting the application"
exec node dist/src/main.js
