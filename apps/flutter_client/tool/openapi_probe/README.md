# Dart OpenAPI generator probe

This isolated probe extracts `currentUser`, `listCaptures`, and `getAgentSnapshot` plus their transitive component references from the actual Java OpenAPI contract. It checks the full source contract separately, then generates a temporary `dart-dio` package from the unmodified subset and runs its `built_value` generation and analysis. It does not generate application source or use the existing authenticated transport. The Maven Central JAR is pinned to OpenAPI Generator 7.27.0 and verified by SHA-256; Java, Ruby, curl, shasum and network access are required. Dart package dependencies are resolved during the run and are not locked by this probe.

From the repository root:

```sh
DART_BIN="$HOME/Library/Caches/DontsKb/Flutter/3.50.1/flutter/bin/dart" apps/flutter_client/tool/openapi_probe/run.sh
```

On 2026-11-23 the complete contract failed default validation: `/api/v1/public/blog/{siteKey}/sitemap/{page}.xml` declares `page}.xml` rather than `page` as a path parameter. The extracted operations passed validation and generated Dart, but `build_runner` failed. Success response `desc` has the Chinese constant `成功`; generated response enums contain an empty Dart identifier. The error envelope's explicit `type: null` generates a `ModelNull` reference that is not generated, causing an invalid built_value field. Thus the probe currently exits nonzero and generated code must not replace the app's working API client. These findings apply to this generator version and contract, not to all OpenAPI generators or future versions.
