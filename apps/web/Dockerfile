FROM node:22-alpine AS build

WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmmirror.com
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/editor/package.json packages/editor/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/api-client/package.json packages/api-client/package.json
RUN corepack pnpm install --frozen-lockfile --registry=$NPM_REGISTRY --network-concurrency=8 --config.fetch-timeout=180000

COPY apps/web apps/web
COPY packages/editor packages/editor
COPY packages/shared packages/shared
COPY packages/api-client packages/api-client
RUN corepack pnpm --filter @dontskb/web build

FROM caddy:2.10.2-alpine
RUN addgroup -S caddy && adduser -S -D -H -G caddy caddy \
  && chown -R caddy:caddy /config /data
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
USER caddy
EXPOSE 80
