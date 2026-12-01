# syntax=docker/dockerfile:1
FROM node:22.23.1-bookworm-slim AS blog-build
WORKDIR /app
ARG NPM_REGISTRY=https://mirrors.cloud.tencent.com/npm
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY
ENV PNPM_CONFIG_REGISTRY=$NPM_REGISTRY
ENV PNPM_CONFIG_NETWORK_CONCURRENCY=8
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/blog/frontend/package.json backend/blog/frontend/package.json
COPY packages/editor/package.json packages/editor/package.json
COPY packages/api-client/package.json packages/api-client/package.json
RUN --mount=type=cache,id=dontskb-pnpm,target=/pnpm/store corepack pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY backend/blog/frontend backend/blog/frontend
COPY packages/editor/src/rich-blocks.ts packages/editor/src/rich-blocks.ts
COPY packages/editor/src/browser/rich-block-renderer.ts packages/editor/src/browser/rich-block-renderer.ts
COPY packages/api-client packages/api-client
RUN corepack pnpm --filter @dontskb/blog build \
    && test -s backend/blog/frontend/dist-assets/.vite/manifest.json

FROM eclipse-temurin:25-jdk-noble AS java-build
RUN apt-get update && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/ ./
COPY --from=blog-build /app/backend/blog/frontend/dist-assets /app/backend/blog/frontend/dist-assets
RUN --mount=type=cache,id=dontskb-maven,target=/root/.m2 \
    ./mvnw --batch-mode package -Dmaven.test.skip=true -Dspotless.skip=true -Dcheckstyle.skip=true \
    && jar tf backend-app/target/donts-backend.jar | grep -Fx BOOT-INF/classes/static/blog-assets/.vite/manifest.json

FROM eclipse-temurin:25-jre-noble AS runtime
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=java-build --chown=10001:10001 /app/backend/backend-app/target/donts-backend.jar /app/server.jar
USER 10001:10001
ENV SERVER_ADDRESS=0.0.0.0
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/server.jar"]
