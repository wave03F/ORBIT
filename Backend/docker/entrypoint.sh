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

echo "orbit: applying deployment migrations"
if ! pnpm prisma:migrate:deploy; then
  echo "orbit: migration failed; refusing to start the application" >&2
  exit 1
fi

echo "orbit: migrations applied; starting the application"
exec node dist/src/main.js
