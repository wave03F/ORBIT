# syntax=docker/dockerfile:1.7

# ORBIT backend image.
#
# Stage 1 installs the complete dependency tree with a frozen lockfile,
# generates the Prisma client, and compiles the application. Stage 2 installs
# only production dependencies. Stage 3 assembles a minimal runtime image that
# runs migrations to completion before replacing itself with the application
# process (Requirements 15.2.1-15.2.4, 15.2.12-15.2.14).

# The Node.js major version is pinned to the range declared by package.json
# `engines`, and pnpm is pinned to the exact `packageManager` version.
ARG NODE_IMAGE=node:22.12.0-bookworm-slim
ARG PNPM_VERSION=10.28.0
# The corepack bundled with Node 22.12 carries stale pnpm signing keys and
# fails with "Cannot find matching keyid". A pinned newer corepack verifies the
# pnpm signature correctly and keeps the build reproducible.
ARG COREPACK_VERSION=0.36.0

# ---------------------------------------------------------------- build stage
FROM ${NODE_IMAGE} AS build
ARG PNPM_VERSION
ARG COREPACK_VERSION
ENV PNPM_HOME=/pnpm
ENV PATH="${PNPM_HOME}:${PATH}"
ENV CI=true
# Prisma engines link against OpenSSL; installing it here makes prisma
# generate select the matching engine for the runtime base image.
RUN apt-get update && apt-get install --no-install-recommends --yes openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install --global --no-fund --no-audit "corepack@${COREPACK_VERSION}" \
  && corepack enable \
  && corepack prepare "pnpm@${PNPM_VERSION}" --activate

WORKDIR /app

# Dependency manifests first so the install layer caches independently.
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# Prisma schema and migrations are needed to generate the client.
COPY prisma ./prisma
RUN pnpm prisma:generate

# Application sources and build configuration.
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN pnpm build

# --------------------------------------------------- production dependencies
FROM ${NODE_IMAGE} AS deps
ARG PNPM_VERSION
ARG COREPACK_VERSION
ENV PNPM_HOME=/pnpm
ENV PATH="${PNPM_HOME}:${PATH}"
ENV CI=true
# Prisma engines link against OpenSSL; installing it here makes prisma
# generate select the matching engine for the runtime base image.
RUN apt-get update && apt-get install --no-install-recommends --yes openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install --global --no-fund --no-audit "corepack@${COREPACK_VERSION}" \
  && corepack enable \
  && corepack prepare "pnpm@${PNPM_VERSION}" --activate

WORKDIR /app
COPY package.json pnpm-lock.yaml .npmrc ./
# `prisma` stays available because the entry point runs `prisma migrate deploy`.
RUN pnpm install --frozen-lockfile --prod
COPY prisma ./prisma
RUN pnpm prisma:generate

# -------------------------------------------------------------- runtime stage
FROM ${NODE_IMAGE} AS runtime
ARG PNPM_VERSION
ENV NODE_ENV=production
# The Prisma schema and query engines link against OpenSSL, which the slim
# base image omits. Without it `prisma migrate deploy` fails at startup.
RUN apt-get update \
  && apt-get install --no-install-recommends --yes openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# The runtime deliberately installs pnpm directly rather than through corepack.
# The corepack shim resolves the package manager lazily on every invocation and
# writes to a cache under the working directory, which the non-root runtime user
# cannot create: the entrypoint's `pnpm prisma:migrate:deploy` would fail with
# EACCES. A direct global install needs no network access and no writable cache
# at start-up.
RUN npm install --global --no-fund --no-audit "pnpm@${PNPM_VERSION}"

# A named non-root account owns the application tree (Requirement 15.2.4).
RUN groupadd --system --gid 10001 orbit \
  && useradd --system --uid 10001 --gid orbit --home-dir /app --shell /usr/sbin/nologin orbit

WORKDIR /app

# Only the artefacts the runtime needs: compiled output, production
# dependencies with the generated Prisma client, the committed schema and
# migrations, and the package metadata that resolves the start scripts.
COPY --from=deps --chown=orbit:orbit /app/node_modules ./node_modules
COPY --from=build --chown=orbit:orbit /app/dist ./dist
COPY --chown=orbit:orbit prisma ./prisma
COPY --chown=orbit:orbit package.json pnpm-lock.yaml .npmrc ./
COPY --chown=orbit:orbit docker/entrypoint.sh /usr/local/bin/orbit-entrypoint

RUN chmod 0755 /usr/local/bin/orbit-entrypoint \
  # Writes are needed only for the Prisma engine cache directory.
  && mkdir -p /tmp/prisma && chown orbit:orbit /tmp/prisma

USER orbit

# Documented for operators; the published mapping is set by Compose.
EXPOSE 3000

# Readiness drives the container health classification (Requirement 15.2.15).
HEALTHCHECK --interval=10s --timeout=3s --retries=5 --start-period=30s \
  CMD node -e "const p=process.env.PORT||3000;require('http').get({host:'127.0.0.1',port:p,path:'/api/v1/health/ready',timeout:2500},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1)).on('timeout',()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/orbit-entrypoint"]
