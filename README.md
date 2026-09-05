# DontsKb

DontsKb is a self-hosted, single-user knowledge workspace. This phase ships a real editor path from the browser through the NestJS API to PostgreSQL.

## Requirements

- Node.js 22.22 or newer
- Corepack
- Docker with Compose

## Install

```bash
corepack pnpm install
```

## Local development

The development override is intentional: it is the only Compose configuration that publishes PostgreSQL on host port `54329`.

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api db:migrate
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb APP_ORIGIN=http://localhost:5173 BETTER_AUTH_SECRET=dontskb-local-development-only-secret-2026 corepack pnpm dev
```

The normal bootstrap command prompts for the password interactively and does not echo it. Open `http://localhost:5173` after both development servers start.

## Checks and tests

```bash
corepack pnpm check
corepack pnpm test
corepack pnpm build
```

Run the PostgreSQL integration test against the explicit development override:

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api db:migrate
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api test:integration
```

## Production-shaped local stack

The default stack publishes only Caddy on `http://localhost:8080`; PostgreSQL, migrations, API, and Web stay on the internal Compose network.

```bash
docker compose up -d --build
bash scripts/smoke.sh
docker compose run --rm migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

The Compose secret is deliberately local-only. Replace it before adapting this configuration for a shared or internet-facing environment.

## Real-stack browser acceptance

The environment-backed password path is restricted to automated tests. It requires `NODE_ENV=test`; normal setup should use the interactive command above.

```bash
docker compose up -d --build
docker compose run --rm -e NODE_ENV=test -e E2E_PASSWORD=dontskb-local-test migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
```
