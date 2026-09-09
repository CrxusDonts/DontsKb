/** Safe, machine-readable recovery information. Raw exception messages never cross this boundary. */
export type AgentToolFailureCode = 'invalid_arguments' | 'not_found' | 'revision_conflict' | 'result_too_large' | 'access_denied' | 'cancelled' | 'tool_failed';
const recovery: Record<AgentToolFailureCode, { retryable: boolean; nextAction: string }> = {
 invalid_arguments: { retryable: true, nextAction: 'Correct the arguments using the tool schema. Do not repeat unchanged arguments.' },
 not_found: { retryable: true, nextAction: 'Locate an existing document or block. Never invent identifiers.' },
 revision_conflict: { retryable: true, nextAction: 'Discard the cursor and re-read the current revision before preparing a new proposal.' },
 result_too_large: { retryable: true, nextAction: 'Narrow the request or use a compact/paginated view when supported. For document content use markdown or outline and follow the cursor. Do not repeat unchanged arguments.' },
 access_denied: { retryable: false, nextAction: 'Stop this operation. The resource or session is not accessible.' },
 cancelled: { retryable: false, nextAction: 'Stop; the operation was cancelled.' },
 tool_failed: { retryable: false, nextAction: 'Report that this operation could not complete. Do not infer success or blindly repeat it.' },
};
export class AgentToolFailure extends Error {
 constructor(readonly code: AgentToolFailureCode) { super(code); }
}
export function describeToolFailure(error: unknown): { code: AgentToolFailureCode; retryable: boolean; nextAction: string } {
 let code: AgentToolFailureCode = 'tool_failed';
 if (error instanceof AgentToolFailure) code = error.code;
 else if (error instanceof Error) {
  const names: Record<string, AgentToolFailureCode> = { ZodError: 'invalid_arguments', SyntaxError: 'invalid_arguments', BadRequestException: 'invalid_arguments', DocumentNotFoundError: 'not_found', BlockNotFoundError: 'not_found', NotFoundException: 'not_found', RevisionConflictError: 'revision_conflict', ConflictException: 'revision_conflict', UnauthorizedException: 'access_denied', ForbiddenException: 'access_denied', AbortError: 'cancelled' };
  code = names[error.name] ?? 'tool_failed';
 }
 return { code, ...recovery[code] };
}
export function boundedToolResult(value: unknown): string {
 const text = JSON.stringify(value);
 if (text === undefined || text.length > 100_000) throw new AgentToolFailure('result_too_large');
 return text;
}
