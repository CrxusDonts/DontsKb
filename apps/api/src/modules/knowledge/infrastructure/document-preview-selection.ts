import { sql } from 'drizzle-orm';

// Explicit identifiers retain correlation in Drizzle single-table SELECT projections.
// Navigation reads only a bounded persisted text projection, never JSON content.
export const documentPreviewSelection = sql<string>`case
  when btrim("documents"."title") in ('', '未命名页面') then coalesce((
    select left("document_search"."body_text", 512) from "document_search"
    where "document_search"."document_id" = "documents"."id"
      and "document_search"."workspace_id" = "documents"."workspace_id"
  ), '') else '' end`.as('preview_text');
