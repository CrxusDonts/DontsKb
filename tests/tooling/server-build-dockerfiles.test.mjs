import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const backend = readFileSync('backend/deploy/Dockerfile', 'utf8');
const web = readFileSync('apps/web/Dockerfile', 'utf8');

test('backend image builds blog browser assets from the root workspace', () => {
  assert.match(backend, /FROM node:22\.23\.1-bookworm-slim AS blog-build/);
  assert.match(backend, /COPY backend\/blog\/frontend backend\/blog\/frontend/);
  assert.match(backend, /COPY packages\/editor\/src packages\/editor\/src/);
  assert.match(backend, /corepack pnpm --filter @dontskb\/blog build/);
  assert.match(
    backend,
    /COPY --from=blog-build \/app\/backend\/blog\/frontend\/dist-assets \/app\/backend\/blog\/frontend\/dist-assets/,
  );
});

test('backend compiles Java with the repository wrapper and packages assets inside Docker', () => {
  assert.match(backend, /FROM eclipse-temurin:25-jdk-noble AS java-build/);
  assert.match(backend, /WORKDIR \/app\/backend/);
  assert.match(backend, /COPY backend\/ \.\//);
  assert.match(backend, /RUN --mount=type=cache[^\n]*target=\/root\/\.m2[^\n]*\n?\s*\.\/mvnw/);
  for (const flag of ['-Dmaven.test.skip=true', '-Dspotless.skip=true', '-Dcheckstyle.skip=true'])
    assert.ok(backend.includes(flag), flag);
  assert.match(
    backend,
    /COPY --from=java-build --chown=10001:10001 \/app\/backend\/backend-app\/target\/donts-backend\.jar \/app\/server\.jar/,
  );
  assert.match(backend, /FROM eclipse-temurin:25-jre-noble AS runtime/);
  assert.match(backend, /apt-get install -y --no-install-recommends python3/);
  assert.match(backend, /USER 10001:10001/);
});

test('both Node build stages cache pnpm downloads without relying on host artifacts', () => {
  for (const dockerfile of [backend, web]) {
    assert.match(
      dockerfile,
      /RUN --mount=type=cache[^\n]*target=\/pnpm\/store[^\n]*corepack pnpm install --frozen-lockfile --store-dir=\/pnpm\/store/,
    );
    assert.doesNotMatch(dockerfile, /COPY (?:backend\/)?backend-app\/target/);
  }
});

test('Java build supplies unzip so wrapper validates the configured zip checksum', () => {
  const javaStage = backend.split('AS java-build')[1]?.split('FROM eclipse-temurin:25-jre')[0];
  assert.match(javaStage, /apt-get install -y --no-install-recommends unzip/);
});
