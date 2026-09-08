# Content contracts implementation plan

> Use superpowers:subagent-driven-development for implementation and independent review.

Goal: reusable content definitions and layered validation, preserving existing persisted contracts.
Spec: ../specs/2026-09-08-content-contracts-design.md
Constraints: Node >=22.22, corepack pnpm, JSON authority, no DB migration, no main UI modifications.

- [x] Task 1: content-definitions.ts registry and projection reuse. Tests before implementation. Own asset-references.ts/projections.ts and extractPlainText implementation only. Registry exposes getContentTypeDefinition(type), definitions with validateAttributes(node), ownText(node), documentSeparator, searchable, linkSource, assetAttributes. Do not own index.ts or content-version.ts.
- [x] Task 2: root introduces content-validation.ts with reusable attribute/subtree/document validation and version schema capabilities. Refactor content-version to delegate; export through index. Tests cover image width field paths, diagram pair issues, duplicate IDs, version compatibility and malformed structures.
- [x] Task 3: integrate operations diagnostics with shared validation where compatible; resource ownership stays in transaction. Document responsibilities and limits.
- [x] Task 4: independent review, uncached tests/check/build and artifact/tooling as appropriate. Leave isolated branch for review, no automatic merge/push.


## Verification

Uncached Turbo test/check/build: 14 tasks passed. Dedicated PostgreSQL: 47 passed, 9 optional S3 cases skipped. Built API artifact: 4 passed. Editor and HTTP regressions include propagated field errors; deep/cyclic input and independent column ratios reproduced before fixes. Independent review found no remaining blockers. No UI behavior or database migration introduced, so no new browser interaction or production R2 run was performed.

Implementation stays uncommitted in codex/content-contracts for review; main UI modifications remain untouched.
