FROM node:22-alpine

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/editor/package.json packages/editor/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/api-client/package.json packages/api-client/package.json
RUN corepack pnpm install --frozen-lockfile

COPY apps/api apps/api
COPY packages/editor packages/editor
COPY packages/shared packages/shared
RUN corepack pnpm --filter @dontskb/api build

USER node
EXPOSE 3000
CMD ["corepack", "pnpm", "--filter", "@dontskb/api", "start"]
