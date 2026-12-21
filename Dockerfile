# Whissel Hub for Dokploy (or any Docker host). One image runs the hub, and its command line tools
# (pnpm db:migrate, pnpm users, pnpm jobs:nightly), so the dev dependencies they need (tsx, drizzle-kit) stay in.
#
# Settings come from the environment at run time (the same names as .env.example); nothing secret is built in.
# Uploaded files live in /data/storage: mount a volume there, or set STORAGE_DRIVER=s3.

FROM node:24-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12
WORKDIR /app

# ── packages (cached until package.json or the lockfile change) ──
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ── build ──
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Sentry in the browser is written into the code at build time. Optional: set these as build arguments in Dokploy.
ARG NEXT_PUBLIC_SENTRY_DSN=""
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=""
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_PUBLIC_SENTRY_ENVIRONMENT=$NEXT_PUBLIC_SENTRY_ENVIRONMENT
# Types and lint are checked before every commit; checking them again here needs more memory than a small server has.
# Set the build argument BUILD_SKIP_CHECKS=0 to check them in the image build too.
ARG BUILD_SKIP_CHECKS=1
ENV BUILD_SKIP_CHECKS=$BUILD_SKIP_CHECKS
RUN pnpm build && rm -rf .next/cache

# ── the image that runs ──
FROM base AS run
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    STORAGE_DRIVER=local \
    UPLOADS_DIR=/data/storage
COPY --from=build --chown=node:node /app ./
RUN mkdir -p /data/storage && chown -R node:node /data && chmod +x deploy/docker-start.sh
USER node
VOLUME /data/storage
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["deploy/docker-start.sh"]
