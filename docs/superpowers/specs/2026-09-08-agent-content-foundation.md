# Agent and CLI content foundation

The user approved an isolated worktree implementation of a browser-independent content engine and a safe second-client write boundary. Keep PostgreSQL JSON snapshots and the existing modular monolith.

## Scope
- Pure content operations addressed by stable block IDs: insertBlocks, replaceBlockContent, updateBlockAttributes, moveBlocks, deleteBlocks. Image attributes and the paired diagram source/preview references use the same typed node validation.
- A single-document changes endpoint and preview endpoint use one engine, whole-document revision preconditions, transactional asset validation, audit results and idempotency. Existing full-document Web saves remain supported.
- Block reads expose IDs, parent IDs and the document revision. Generated API contracts describe the operations.
- Web detects external revisions without overwriting dirty drafts, pending uploads, or undo state. Existing conflict handling remains authoritative.

## Contracts
`applyContentOperations(content: EditorDocument, operations: readonly ContentOperation[]): {content: EditorDocument; changedBlockIds: string[]}`; throws `ContentOperationError` carrying `code`, `operationIndex`, optional `blockId`. `contentOperationSchema` and `contentOperationsSchema` are exported Zod schemas. Maximum 100 operations.

Operations: insertBlocks `{type,parentBlockId:string|null,beforeBlockId:string|null,blocks:EditorBlock[]}`; replaceBlockContent `{type,blockId,content:EditorBlock[]}`; updateBlockAttributes `{type,blockId,attributes:Record<string,unknown>}`; moveBlocks `{type,blockIds:string[],parentBlockId:string|null,beforeBlockId:string|null}`; deleteBlocks `{type,blockIds:string[]}`. Caller supplies fresh IDs when inserting. Updating IDs is forbidden; replacement preserves target ID/type/attributes. Duplicate/overlapping move/delete selections, cycles, unknown targets and invalid final structures are rejected. All changes happen on a copy; no mutation of input or partial persistence. Validate final content with the existing schema.

`DocumentChangeRequest = {baseRevision:number; idempotencyKey:string; operations:ContentOperation[]; title?:string}`. Key is a UUID; source is server assigned `api`. `DocumentChangeResult = {document:DocumentSnapshot; changedBlockIds:string[]; replayed:boolean; preview:boolean}`.

`DocumentChangesPort.change({workspaceId,documentId,actorId,request,preview,now}): Promise<DocumentChangeResult>`. The adapter locks current state, checks current document exists/active, checks prior idempotent response (scoped to actor/workspace/document/key and canonical request hash), then baseRevision, produces final snapshot, validates referenced assets, persists through the existing private transaction writer, creates before-change and change history, and records result in the same transaction. Preview performs validation without any writes or consuming the key. Repeated successful commands return the original result; different payload with same key conflicts. Both metadata and content advance revision once per accepted changeset.

All public calls retain existing access-JWT/session/workspace authorization. No PAT or Agent credential implementation in this phase. No production migration, deployment, merging or automatic schema rollback. Main checkout has concurrent uncommitted changes and must remain untouched.

## Validation
Pure tests cover identity, nested structure, cycles, failed batches, diagram paired references and images. HTTP tests cover auth, schemas, conflicts, read/preview/apply mapping. Real PostgreSQL tests use a newly created isolated database and cover rollback, simultaneous retries, stale writes, resource ownership, previews and history. Web regression tests cover external revision arrival with clean/dirty/uploading state. Build, generated OpenAPI, artifact and tooling checks complete branch validation.
