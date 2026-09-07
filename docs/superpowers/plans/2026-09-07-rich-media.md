# Rich media editing implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development for independent implementations, with primary-agent integration and review.

**Goal:** Implement the four approved editing capabilities and coherent contextual controls.
**Architecture:** Tiptap JSON v6, existing authenticated asset/API paths, official Draw.io iframe protocol, focused React node views.
**Tech Stack:** React, Tiptap 3, TypeScript, NestJS, S3/local assets.
**Spec:** ../specs/2026-09-07-rich-media-design.md

## Global constraints
- Preserve block IDs, immutable assets/history, draft-first saving, authorization and composition handling.
- Columns use existing Tiptap/ProseMirror only; no additional columns dependency.
- No template blocks, no daily database resets, no secrets in diagnostics.
- Primary agent owns version registry, shared projections/Markdown, document-editor integration, toolbar and API contracts.

## Tasks
- [x] Image presentation: asset-node-view.tsx and focused image controls; width/align extension and validation; tests for serialization, pointer/keyboard and undo.
- [x] Page preview: independent React component and tests using API injection, delayed hover/focus/touch, cancellation/logout and safe plain text.
- [x] Columns: shared columns.ts commands/node definitions, React view/CSS and tests; provide exports for primary integration.
- [x] Draw.io: diagram schema, source/preview asset handling, strict embed messaging, modal loading/save/retry/leave protection and tests.
- [x] Integrate v6 schemas/projections/clipboard/Markdown/API contracts, header/context menus and fixtures.
- [x] Review each implementation and whole diff; forced tests/check/build, artifact/tooling checks and real browsers; update docs and commit/push per existing authorization.
