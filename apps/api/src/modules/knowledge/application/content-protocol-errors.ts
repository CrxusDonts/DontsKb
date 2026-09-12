import type { ContentValidationIssue } from '@dontskb/editor';
import { z } from 'zod';

/**
 * Shared failure contract for the content reading and edit-compilation protocol.
 * HTTP layers and the Agent adapter each map these codes to their own surfaces;
 * this module owns no transport or presenter concerns.
 */
export type ContentProtocolFailureCode =
  | 'invalid_arguments'
  | 'not_found'
  | 'revision_conflict'
  | 'result_too_large'
  | 'content_invalid'
  | 'ambiguous_target';

export type ContentProtocolDetail = Record<string, unknown>;

export class ContentProtocolError extends Error {
  constructor(
    readonly code: ContentProtocolFailureCode,
    readonly detail?: ContentProtocolDetail,
  ) {
    super(code);
    this.name = 'ContentProtocolError';
  }
}

const MAX_ISSUES = 10;

export type ProjectedArgumentIssues = { issueCount: number; issues: { path: (string | number)[]; message: string }[] };
const pathOf = (path: readonly PropertyKey[]): (string | number)[] =>
  path.map(part => (typeof part === 'number' ? part : String(part)));
export function projectZodIssues(error: z.ZodError): ProjectedArgumentIssues {
  const entries: ProjectedArgumentIssues['issues'] = [];
  for (const issue of error.issues) {
    const keys = Array.isArray((issue as { keys?: unknown }).keys) ? (issue as { keys: unknown[] }).keys : undefined;
    // Zod collapses every unknown argument into one path-less issue; name each key so the caller can drop it.
    if (issue.code === 'unrecognized_keys' && keys !== undefined) {
      for (const key of keys)
        entries.push({
          path: [...pathOf(issue.path), String(key)],
          message: `Unknown argument; remove "${String(key)}".`,
        });
      continue;
    }
    entries.push({ path: pathOf(issue.path), message: issue.message });
  }
  return { issueCount: entries.length, issues: entries.slice(0, MAX_ISSUES) };
}

/** Only whitelisted structured fields leave the boundary; message text from unknown errors does not. */
export function projectContentIssues(
  issues: readonly ContentValidationIssue[],
): { code: string; path: (string | number)[]; message: string; blockId?: string }[] {
  return issues.slice(0, MAX_ISSUES).map(issue => ({
    code: issue.code,
    path: issue.path,
    message: issue.message,
    ...(issue.blockId === undefined ? {} : { blockId: issue.blockId }),
  }));
}

/** One argument-parsing boundary for every content protocol entry point. */
export function parseContentInput<Schema extends z.ZodType>(schema: Schema, value: unknown): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ContentProtocolError('invalid_arguments', projectZodIssues(parsed.error));
}
