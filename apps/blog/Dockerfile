FROM node:22-alpine AS build
WORKDIR /app
ARG NPM_REGISTRY=https://mirrors.cloud.tencent.com/npm
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY PNPM_CONFIG_REGISTRY=$NPM_REGISTRY PNPM_CONFIG_NETWORK_CONCURRENCY=8 ASTRO_TELEMETRY_DISABLED=1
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
COPY apps/blog apps/blog
COPY packages/blog-content packages/blog-content
COPY packages/editor packages/editor
COPY packages/shared packages/shared
COPY packages/api-client packages/api-client
RUN corepack pnpm --filter @dontskb/blog build
RUN corepack pnpm --filter @dontskb/blog deploy --prod --legacy /prod/blog
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build /prod/blog/node_modules node_modules
COPY --from=build /app/apps/blog/dist dist
RUN chmod -R a+rX dist node_modules && mkdir -p /app/.astro && chown node:node /app/.astro
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
