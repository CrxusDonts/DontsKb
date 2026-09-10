import { ContentOperationError, ContentValidationError, type ContentValidationIssue } from '@dontskb/editor';
import { z } from 'zod';

/** Safe, machine-readable recovery information. Raw exception messages never cross this boundary. */
export type AgentToolFailureCode = 'invalid_arguments' | 'not_found' | 'revision_conflict' | 'result_too_large' | 'access_denied' | 'cancelled' | 'tool_failed'
 | 'content_invalid' | 'ambiguous_target' | 'proposal_state_conflict';
/** Locating facts the model can act on: block IDs, revisions, projected validation issues. */
export type AgentToolFailureDetail = Record<string, unknown>;
export type AgentToolFailureDescription = { code: AgentToolFailureCode; retryable: boolean; nextAction: string; detail?: AgentToolFailureDetail };
const recovery: Record<AgentToolFailureCode, { retryable: boolean; nextAction: string }> = {
 invalid_arguments: { retryable: true, nextAction: 'Correct the arguments using the tool schema. Do not repeat unchanged arguments.' },
 not_found: { retryable: true, nextAction: 'Locate an existing document or block. Never invent identifiers.' },
 revision_conflict: { retryable: true, nextAction: 'Discard the cursor and re-read the current revision before preparing a new proposal.' },
 result_too_large: { retryable: true, nextAction: 'Narrow the request or use a compact/paginated view when supported. For document content use markdown or outline and follow the cursor. Do not repeat unchanged arguments.' },
 access_denied: { retryable: false, nextAction: 'Stop this operation. The resource or session is not accessible.' },
 cancelled: { retryable: false, nextAction: 'Stop; the operation was cancelled.' },
 tool_failed: { retryable: false, nextAction: 'Report that this operation could not complete. Do not infer success or blindly repeat it.' },
 content_invalid: { retryable: true, nextAction: 'Repair what the returned issues name and send the corrected edit. Each issue carries a code, a path and the owning blockId. Never invent block IDs; new node identities are assigned for you.' },
 ambiguous_target: { retryable: true, nextAction: 'Narrow the target using the returned candidates or excerpt, or confirm the intended scope explicitly. Do not repeat the same arguments.' },
 proposal_state_conflict: { retryable: false, nextAction: 'Stop refining this proposal. The returned proposal state and document revision are authoritative; prepare a fresh proposal only if the user still wants the change.' },
};
export class AgentToolFailure extends Error {
 constructor(readonly code: AgentToolFailureCode, readonly detail?: AgentToolFailureDetail) { super(code); }
}
const MAX_ISSUES = 10;
/** Only whitelisted structured fields leave the boundary; message text from unknown errors does not. */
export function projectContentIssues(issues: readonly ContentValidationIssue[]): { code: string; path: (string | number)[]; message: string; blockId?: string }[] {
 return issues.slice(0, MAX_ISSUES).map(issue => ({ code: issue.code, path: issue.path, message: issue.message, ...(issue.blockId === undefined ? {} : { blockId: issue.blockId }) }));
}
function describe(code: AgentToolFailureCode, detail?: AgentToolFailureDetail): AgentToolFailureDescription {
 return { code, ...recovery[code], ...(detail === undefined || Object.keys(detail).length === 0 ? {} : { detail }) };
}
export function describeToolFailure(error: unknown): AgentToolFailureDescription {
 if (error instanceof AgentToolFailure) return describe(error.code, error.detail);
 if (error instanceof ContentOperationError) {
  const detail: AgentToolFailureDetail = { operationCode: error.code, operationIndex: error.operationIndex, ...(error.blockId === undefined ? {} : { blockId: error.blockId }) };
  if (error.issues?.length) Object.assign(detail, { issueCount: error.issues.length, issues: projectContentIssues(error.issues) });
  return describe(error.code === 'block_not_found' ? 'not_found' : 'content_invalid', detail);
 }
 if (error instanceof ContentValidationError) return describe('content_invalid', { issueCount: error.issues.length, issues: projectContentIssues(error.issues) });
 if (error instanceof Error) {
  const names: Record<string, AgentToolFailureCode> = { ZodError: 'invalid_arguments', SyntaxError: 'invalid_arguments', BadRequestException: 'invalid_arguments', DocumentNotFoundError: 'not_found', BlockNotFoundError: 'not_found', NotFoundException: 'not_found', RevisionConflictError: 'revision_conflict', ConflictException: 'revision_conflict', UnauthorizedException: 'access_denied', ForbiddenException: 'access_denied', AbortError: 'cancelled' };
  return describe(names[error.name] ?? 'tool_failed');
 }
 return describe('tool_failed');
}
export function boundedToolResult(value: unknown): string {
 const text = JSON.stringify(value);
 if (text === undefined || text.length > 100_000) throw new AgentToolFailure('result_too_large');
 return text;
}

export type ProjectedArgumentIssues = { issueCount: number; issues: { path: (string | number)[]; message: string }[] };
const pathOf = (path: readonly PropertyKey[]): (string | number)[] => path.map(part => typeof part === 'number' ? part : String(part));
export function projectZodIssues(error: z.ZodError): ProjectedArgumentIssues {
 const entries: ProjectedArgumentIssues['issues'] = [];
 for (const issue of error.issues) {
  const keys = Array.isArray((issue as { keys?: unknown }).keys) ? (issue as { keys: unknown[] }).keys : undefined;
  // Zod collapses every unknown argument into one path-less issue; name each key so the model can drop it.
  if (issue.code === 'unrecognized_keys' && keys !== undefined) {
   for (const key of keys) entries.push({ path: [...pathOf(issue.path), String(key)], message: `Unknown argument; remove "${String(key)}".` });
   continue;
  }
  entries.push({ path: pathOf(issue.path), message: issue.message });
 }
 return { issueCount: entries.length, issues: entries.slice(0, MAX_ISSUES) };
}

/** One argument-parsing boundary for every tool: schema violations always leave as invalid_arguments details. */
export function parseToolArguments<Schema extends z.ZodType>(schema: Schema, args: unknown): z.output<Schema> {
 const parsed = schema.safeParse(args);
 if (parsed.success) return parsed.data;
 throw new AgentToolFailure('invalid_arguments', projectZodIssues(parsed.error));
}

function canonical(value: unknown): string {
 if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
 if (typeof value === 'object' && value !== null) return `{${Object.keys(value as Record<string, unknown>).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
 return JSON.stringify(value) ?? 'null';
}

const REPEATED_NEXT_ACTION = 'Stop retrying this call: the same arguments already failed with the same error, so repeating them cannot produce a different result. Tell the user plainly what could not be completed and what is needed instead. Never ask the user to debug tool arguments.';

/** Repeating an identical failing call yields no new information, so the second occurrence ends the attempt. */
export function createRepeatedFailureGuard(): { record(toolName: string, args: unknown, failure: AgentToolFailureDescription): AgentToolFailureDescription } {
 const signatures = new Map<string, number>();
 return {
  record(toolName, args, failure) {
   const signature = `${toolName}\u0000${canonical(args)}\u0000${failure.code}`;
   const attempts = (signatures.get(signature) ?? 0) + 1;
   signatures.set(signature, attempts);
   if (attempts < 2) return failure;
   return { ...failure, retryable: false, nextAction: REPEATED_NEXT_ACTION, detail: { ...failure.detail, repeatedFailures: attempts } };
  },
 };
}

export type AgentToolFailureFacts = { issueCount?: number; issueCodes?: string[]; expected?: number; provided?: number; repeatedFailures?: number };
const numberFact = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
/** Facts small enough to stay on a span when content capture is off; issue bodies remain in the bounded detail. */
export function failureFacts(failure: AgentToolFailureDescription): AgentToolFailureFacts {
 const detail = failure.detail ?? {};
 const issues = Array.isArray(detail.issues) ? detail.issues : [];
 const codes = [...new Set(issues.map(issue => typeof issue === 'object' && issue !== null && typeof (issue as { code?: unknown }).code === 'string' ? (issue as { code: string }).code : undefined)
  .filter((code): code is string => code !== undefined))].slice(0, 10);
 const issueCount = numberFact(detail.issueCount); const expected = numberFact(detail.expected); const provided = numberFact(detail.provided); const repeated = numberFact(detail.repeatedFailures);
 return { ...(issueCount === undefined ? {} : { issueCount }), ...(codes.length === 0 ? {} : { issueCodes: codes }),
  ...(expected === undefined ? {} : { expected }), ...(provided === undefined ? {} : { provided }), ...(repeated === undefined ? {} : { repeatedFailures: repeated }) };
}
