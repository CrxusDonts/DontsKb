# API clients

`createBackendClient` uses the vendored Java OpenAPI snapshot and generated `BackendPaths`/`BackendComponents`. Read business JSON with `backendData(await client.GET(...))`; it verifies the HTTP status and `{code,desc,data}` envelope and throws `BackendApiError` on failure. Binary downloads do not use this helper.

Regenerate explicitly from the Java backend's static contract:

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /absolute/path/to/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
```

Commit `backend-openapi.yaml` and `src/backend-schema.d.ts` together. Do not hand-edit generated types. Non-Agent client features now use this Java contract. The old `createApiClient` and `schema.d.ts` remain for deferred Agent sources and explicitly marked legacy fixtures; the Nest generator writes only the old contract and cannot overwrite the Java snapshot/types.
