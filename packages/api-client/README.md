# API clients

`createBackendClient` uses the vendored Java OpenAPI snapshot and generated `BackendPaths`/`BackendComponents`. Read business JSON with `backendData(await client.GET(...))`; it verifies the HTTP status and `{code,desc,data}` envelope and throws `BackendApiError` on failure. Binary downloads do not use this helper.

Regenerate explicitly from the Java backend's static contract:

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /absolute/path/to/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
```

Commit `backend-openapi.yaml` and `src/backend-schema.d.ts` together. Do not hand-edit generated types. All clients and personal Agent use this Java contract. The old createApiClient, schema.d.ts, openapi.json and Nest generator have been retired. Do not restore a second transport or hand-edit generated declarations.
