FROM node:22-alpine AS dependencies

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

FROM dependencies AS build

COPY apps/api apps/api
COPY packages/editor packages/editor
COPY packages/shared packages/shared
COPY packages/blog-content packages/blog-content
RUN corepack pnpm --filter @dontskb/api build
RUN corepack pnpm --filter @dontskb/api deploy --prod --legacy /prod/api

FROM dependencies AS migrate

COPY apps/api apps/api
COPY packages/editor packages/editor
COPY packages/shared packages/shared
COPY packages/blog-content packages/blog-content

# Git checkouts created with a private umask may contain root-only files.
# Keep ownership intact while allowing the non-root migration user to read them.
RUN find /app -type d ! -perm -005 -exec chmod a+rx {} + \
  && find /app -type f ! -perm -004 -exec chmod a+r {} +

USER node
CMD ["corepack", "pnpm", "--filter", "@dontskb/api", "db:migrate"]

FROM node:22-alpine AS api

WORKDIR /app
RUN mkdir -p /data/assets/files && chown -R node:node /data/assets
COPY --from=build /prod/api/node_modules node_modules
COPY --from=build /app/apps/api/dist/server.mjs dist/server.mjs
COPY --from=build /app/apps/api/dist/modules/agent/resources dist/modules/agent/resources
# Deployment checkouts use umask 077; versioned skills must be readable by node.
RUN chmod -R a+rX dist/modules/agent/resources

USER node
EXPOSE 3000
CMD ["node", "dist/server.mjs"]
