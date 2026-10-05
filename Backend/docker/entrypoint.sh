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

# Report a malformed connection URL by shape rather than by content, so a
# diagnostic never echoes any part of a credential. Prisma's own message for
# this case names only the schema line, which does not say which variable is
# wrong or why.
describe_url_problem() {
  case "$1" in
    [A-Za-z_]*=*://*)
      echo 'the value still includes the variable name; paste only what follows the "=" sign' ;;
    '"'*|"'"*)
      echo 'the value is wrapped in quotes; remove them' ;;
    *://*)
      echo 'the scheme is not postgresql:// or postgres://' ;;
    '')
      echo 'the value is empty' ;;
    *)
      echo 'the value does not look like a connection URL' ;;
  esac
}

# Trim surrounding whitespace and any carriage return, which a value pasted
# from a Windows editor can carry invisibly.
clean_url() {
  printf '%s' "$1" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

require_pg_url() {
  name="$1"
  cleaned=$(clean_url "$2")
  case "${cleaned}" in
    postgresql://*|postgres://*)
      printf '%s' "${cleaned}"
      return 0
      ;;
  esac
  echo "orbit: ${name} is not a PostgreSQL connection URL." >&2
  echo "orbit: $(describe_url_problem "${cleaned}")." >&2
  echo "orbit: expected it to start with postgresql:// or postgres://" >&2
  return 1
}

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
  migration_url=$(require_pg_url DIRECT_URL "${DIRECT_URL}") || exit 1
  echo 'orbit: applying deployment migrations over DIRECT_URL'
else
  migration_url=$(require_pg_url DATABASE_URL "${DATABASE_URL:-}") || exit 1
  echo 'orbit: applying deployment migrations'
fi

migrate_status=0
DATABASE_URL="${migration_url}" pnpm prisma:migrate:deploy || migrate_status=$?

if [ "${migrate_status}" -ne 0 ]; then
  echo 'orbit: migration failed; refusing to start the application' >&2
  exit 1
fi

echo 'orbit: migrations applied; starting the application'
exec node dist/src/main.js
