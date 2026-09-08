# Media lifecycle implementation plan

Use superpowers:subagent-driven-development; scope approved in preceding conversation.
Spec: ../specs/2026-09-09-media-lifecycle-design.md

- [x] Shared semantic operations and net snapshot change summary; tests first. Root integrates API writer/DTO and Web.
- [x] Orphan resource dry-run/cleanup application, repository and executable; lock/retry/history/receipt tests. Dedicated implementer owns assets files and cleanup script only, no knowledge writer edits.
- [x] Web media publication reuse, upload failure retry and draft/undo preservation; browser evidence.
- [x] Independent review, OpenAPI regeneration, uncached full validation, isolated integration tests and public docs.


## Verification and review

- Uncached Turbo test/check/build: 14 tasks passed. API370, editor224, Web509, client5 tests passed.
- Dedicated PostgreSQL: 56 passed; 9 optional S3 cases skipped. Includes authoritative semantic media metadata, matching preview/commit summary, orphan reference retention and delete retry/concurrency.
- Chromium/WebKit: 16 passed. Corrected fixture's asynchronous undo-focus race by waiting for actual editor focus before keyboard resize checks.
- API artifact: 4 passed; backup21 and tooling35 passed. Built cleanup-assets CLI started against isolated test data and failed closed on intentionally unknown snapshots. Backup image packaging updated; actual image build/run not performed.
- Review fixed missing formatting-span changes in summary, repeated orphan snapshot scans, canceled replacement busy state and publication callback failure protection.
- No production deletion, automatic cleanup schedule, merge or push. Work remains in codex/media-lifecycle for review.
