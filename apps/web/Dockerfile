# syntax=docker/dockerfile:1
FROM node:22.23.1-bookworm-slim AS build

WORKDIR /app
ARG NPM_REGISTRY=https://mirrors.cloud.tencent.com/npm
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY
ENV PNPM_CONFIG_REGISTRY=$NPM_REGISTRY
ENV PNPM_CONFIG_NETWORK_CONCURRENCY=8
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY backend/blog/frontend/package.json backend/blog/frontend/package.json
COPY packages/editor/package.json packages/editor/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN --mount=type=cache,id=dontskb-pnpm,target=/pnpm/store corepack pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY apps/web apps/web
COPY backend/blog/frontend backend/blog/frontend
COPY packages/editor packages/editor
COPY packages/shared packages/shared
COPY packages/api-client packages/api-client
COPY packages/ui packages/ui
RUN corepack pnpm --filter @dontskb/web build
FROM caddy:2.10.2-alpine
RUN addgroup -S caddy && adduser -S -D -H -G caddy caddy \
  && chown -R caddy:caddy /config /data
COPY --chmod=644 apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
RUN chmod -R a+rX /srv
USER caddy
EXPOSE 80
