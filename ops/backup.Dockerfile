FROM node:22-alpine AS build

WORKDIR /app
ARG NPM_REGISTRY=https://mirrors.cloud.tencent.com/npm
ENV COREPACK_HOME=/opt/corepack
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY
ENV PNPM_CONFIG_REGISTRY=$NPM_REGISTRY
ENV PNPM_CONFIG_NETWORK_CONCURRENCY=8
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/blog/package.json apps/blog/package.json
COPY packages/blog-content/package.json packages/blog-content/package.json
COPY packages/editor/package.json packages/editor/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN corepack pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY packages/editor packages/editor
COPY packages/shared packages/shared
COPY packages/blog-content packages/blog-content
RUN corepack pnpm --filter @dontskb/api build:types \
  && corepack pnpm --filter @dontskb/api bundle:cleanup \
  && corepack pnpm --filter @dontskb/api bundle:cleanup-assets \
  && corepack pnpm --filter @dontskb/api deploy --prod --legacy /prod/api

FROM node:22-alpine
ARG POSTGRES_MAJOR_VERSION=17
RUN case "$POSTGRES_MAJOR_VERSION" in 16|17) ;; *) echo 'Supported PostgreSQL client majors: 16, 17' >&2; exit 1 ;; esac \
  && apk add --no-cache "postgresql${POSTGRES_MAJOR_VERSION}-client" \
  && mkdir -p /app/scripts /data/assets/files /backups \
  && chown -R node:node /app /data/assets /backups
WORKDIR /app
COPY --from=build /prod/api/node_modules node_modules
COPY --from=build /app/apps/api/dist/cleanup-uploads.mjs scripts/cleanup-uploads.mjs
COPY --from=build /app/apps/api/dist/cleanup-assets.mjs scripts/cleanup-assets.mjs
COPY --chown=node:node scripts/backup-format.mjs scripts/prune-backups.mjs scripts/backup.mjs scripts/restore.mjs scripts/s3-operations.mjs scripts/asset-storage-key.mjs ./scripts/
USER node
CMD ["node", "--version"]
